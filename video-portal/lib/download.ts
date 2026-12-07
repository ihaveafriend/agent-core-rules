import { spawn } from "node:child_process";
import { createReadStream, promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import type { DetectedPlatform } from "./platforms";
import {
  assertXMediaUrl,
  extractXVideo,
  XExtractError,
  xFilename,
} from "./x-extract";

export const MAX_BYTES = 48 * 1024 * 1024;
export const DOWNLOAD_TIMEOUT_MS = 95_000;

export type DownloadResult = {
  stream: ReadableStream<Uint8Array>;
  filename: string;
  contentType: string;
  sample?: boolean;
  source?: string;
};

function ytDlpBin(): string {
  return process.env.YT_DLP_PATH || "yt-dlp";
}

function cobaltBase(): string | null {
  const raw = process.env.COBALT_API_URL?.trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.origin;
  } catch {
    return null;
  }
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await fs.access(path);
    return true;
  } catch {
    return false;
  }
}

async function whichYtDlp(): Promise<string | null> {
  const preferred = ytDlpBin();
  if (preferred !== "yt-dlp") {
    return (await pathExists(preferred)) ? preferred : null;
  }
  const candidates = [
    "yt-dlp",
    join(process.env.HOME || "", ".local/bin/yt-dlp"),
    "/usr/local/bin/yt-dlp",
    "/usr/bin/yt-dlp",
  ];
  for (const c of candidates) {
    if (c === "yt-dlp") {
      // resolve via `command -v` later by trying spawn; keep as last resort
      continue;
    }
    if (await pathExists(c)) return c;
  }
  return "yt-dlp";
}

export async function downloadVideo(
  url: URL,
  platform: DetectedPlatform,
  signal: AbortSignal,
): Promise<DownloadResult> {
  // X first: open-source lanes (syndication + FxTwitter), proven without Cobalt/yt-dlp.
  if (platform === "x") {
    return downloadViaX(url, signal);
  }

  const cobalt = cobaltBase();
  if (cobalt) {
    return downloadViaCobalt(url, platform, cobalt, signal);
  }

  try {
    return await downloadViaYtDlp(url, platform, signal);
  } catch (err) {
    if (signal.aborted) throw err;
    const missing =
      err instanceof Error &&
      (err.message === "yt_dlp_missing" ||
        ("code" in err && (err as NodeJS.ErrnoException).code === "ENOENT"));
    // Only demo with a sample when the engine itself is missing — not when a real download fails.
    if (missing) {
      const sample = await sampleFallback(platform);
      if (sample) return sample;
      throw new Error("yt_dlp_missing");
    }
    throw err;
  }
}

async function downloadViaX(url: URL, signal: AbortSignal): Promise<DownloadResult> {
  const extracted = await extractXVideo(url.toString(), signal);
  if (!extracted.videos.length) throw new XExtractError("这条推文里没有视频。", 404);

  // Prefer highest quality that fits under the 48 MB cap.
  let lastTooLarge = false;
  for (const candidate of extracted.videos) {
    const mediaUrl = assertXMediaUrl(candidate.url);
    const media = await fetch(mediaUrl, {
      signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36",
        Accept: "video/mp4,video/*,*/*",
        Referer: "https://x.com/",
      },
      redirect: "follow",
    });

    if (!media.ok || !media.body) {
      continue;
    }

    const lengthHeader = media.headers.get("content-length");
    if (lengthHeader && Number(lengthHeader) > MAX_BYTES) {
      lastTooLarge = true;
      // Cancel unused body so we can try the next smaller variant.
      await media.body.cancel().catch(() => undefined);
      continue;
    }

    let seen = 0;
    const capped = media.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          seen += chunk.byteLength;
          if (seen > MAX_BYTES) {
            controller.error(new Error("too_large"));
            return;
          }
          controller.enqueue(chunk);
        },
      }),
    );

    return {
      stream: capped,
      filename: xFilename(
        extracted.username || extracted.author,
        extracted.tweetId,
        candidate.quality,
      ),
      contentType: "video/mp4",
      source: extracted.source,
    };
  }

  if (lastTooLarge) throw new Error("too_large");
  throw new Error("x_cdn_http_failed");
}

async function sampleFallback(platform: DetectedPlatform): Promise<DownloadResult | null> {
  const file = join(process.cwd(), "public", "sample.mp4");
  if (!(await pathExists(file))) return null;
  const nodeStream = createReadStream(file);
  const webStream = Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>;
  return {
    stream: webStream,
    filename: `sample-${platform}.mp4`,
    contentType: "video/mp4",
    sample: true,
  };
}

async function downloadViaCobalt(
  url: URL,
  platform: DetectedPlatform,
  origin: string,
  signal: AbortSignal,
): Promise<DownloadResult> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  const key = process.env.COBALT_API_KEY?.trim();
  if (key) headers.Authorization = `Api-Key ${key}`;

  const res = await fetch(`${origin}/`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      url: url.toString(),
      downloadMode: "auto",
      videoQuality: "1080",
      youtubeVideoContainer: "mp4",
      youtubeVideoCodec: "h264",
      filenameStyle: "basic",
      alwaysProxy: true,
    }),
    signal,
  });

  const data = (await res.json().catch(() => ({}))) as {
    status?: string;
    url?: string;
    filename?: string;
    error?: { code?: string };
    picker?: Array<{ type?: string; url?: string }>;
  };

  if (!res.ok || data.status === "error") {
    throw new Error(data.error?.code || "cobalt_failed");
  }

  let fileUrl = data.url;
  let filename = data.filename || `${platform}-${Date.now()}.mp4`;

  if (data.status === "picker" && Array.isArray(data.picker)) {
    const video = data.picker.find((p) => p.type === "video") || data.picker[0];
    fileUrl = video?.url;
  }

  if (!fileUrl) throw new Error("cobalt_no_url");

  const tunnelHost = new URL(origin).host;
  let target: URL;
  try {
    target = new URL(fileUrl);
  } catch {
    throw new Error("cobalt_bad_url");
  }
  // Only follow tunnels on the configured Cobalt host (blocks open SSRF).
  if (target.host !== tunnelHost && !target.host.endsWith(`.${tunnelHost}`)) {
    throw new Error("cobalt_host_mismatch");
  }

  const media = await fetch(target, { signal, redirect: "manual" });
  if (!(media.ok || media.status === 302 || media.status === 301)) {
    throw new Error("cobalt_tunnel_failed");
  }
  // If Cobalt returns a redirect off-host, refuse it — do not chase arbitrary hosts.
  if (media.status === 301 || media.status === 302) {
    throw new Error("cobalt_redirect_blocked");
  }
  if (!media.body) throw new Error("cobalt_empty");

  return {
    stream: media.body,
    filename: sanitizeFilename(filename, platform),
    contentType: media.headers.get("content-type") || "video/mp4",
  };
}

async function downloadViaYtDlp(
  url: URL,
  platform: DetectedPlatform,
  signal: AbortSignal,
): Promise<DownloadResult> {
  const bin = await whichYtDlp();
  if (!bin) throw new Error("yt_dlp_missing");

  const outDir = await fs.mkdtemp(join(tmpdir(), "vp-"));
  const outTemplate = join(outDir, "video.%(ext)s");

  const args = [
    "--no-playlist",
    "--newline",
    "--js-runtimes",
    "node",
    "-f",
    "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b",
    "--merge-output-format",
    "mp4",
    "--max-filesize",
    String(MAX_BYTES),
    "-o",
    outTemplate,
    "--",
    url.toString(),
  ];

  await runProcess(bin, args, signal);

  const files = await fs.readdir(outDir);
  const video = files.find((f) => f.endsWith(".mp4") || f.endsWith(".webm") || f.endsWith(".mkv"));
  if (!video) throw new Error("yt_dlp_no_file");

  const full = join(outDir, video);
  const stat = await fs.stat(full);
  if (stat.size <= 0) throw new Error("empty");
  if (stat.size > MAX_BYTES) {
    await fs.rm(outDir, { recursive: true, force: true });
    throw new Error("too_large");
  }

  const nodeStream = createReadStream(full);
  nodeStream.on("close", () => {
    void fs.rm(outDir, { recursive: true, force: true });
  });

  return {
    stream: Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>,
    filename: sanitizeFilename(`${platform}-${Date.now()}.mp4`, platform),
    contentType: video.endsWith(".webm") ? "video/webm" : "video/mp4",
  };
}

function runProcess(bin: string, args: string[], signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      stdio: ["ignore", "pipe", "pipe"],
      shell: false,
      env: { ...process.env, PYTHONUNBUFFERED: "1" },
    });

    let stderr = "";
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
      if (stderr.length > 8000) stderr = stderr.slice(-4000);
    });

    const onAbort = () => {
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 2000).unref();
    };
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });

    child.on("error", (err) => {
      signal.removeEventListener("abort", onAbort);
      reject(err);
    });
    child.on("close", (code) => {
      signal.removeEventListener("abort", onAbort);
      if (signal.aborted) {
        reject(new Error("aborted"));
        return;
      }
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `yt_dlp_exit_${code}`));
    });
  });
}

function sanitizeFilename(name: string, platform: DetectedPlatform): string {
  const base = name.replace(/[^\w.\-]+/g, "_").replace(/_+/g, "_");
  if (base.toLowerCase().endsWith(".mp4") || base.toLowerCase().endsWith(".webm")) return base;
  return `${platform}-${Date.now()}.mp4`;
}

export function publicErrorMessage(code: string): string {
  const lower = code.toLowerCase();
  if (code === "too_large") return "文件超过 48 MB，换一条更短的视频试试。";
  if (code === "yt_dlp_missing") return "下载引擎未就绪。请配置 COBALT_API_URL，或在本机安装 yt-dlp。";
  if (code === "cobalt_failed" || code === "cobalt_no_url") return "暂时无法下载这条视频，请稍后重试。";
  if (code === "cobalt_host_mismatch" || code === "cobalt_redirect_blocked") {
    return "下载源校验失败，请稍后重试。";
  }
  if (lower.startsWith("x_cdn_http_")) return "X 视频文件拉取失败，请稍后重试。";
  if (lower.includes("没有视频") || lower.includes("不存在") || lower.includes("不可用") || lower.includes("推文")) {
    return code;
  }
  if (lower.includes("sign in") || lower.includes("not a bot") || lower.includes("cookies")) {
    return "平台要求验证，暂时无法直接拉取。请配置自建 Cobalt（COBALT_API_URL）后重试。";
  }
  if (lower.includes("ip address is blocked") || lower.includes("blocked from accessing")) {
    return "当前服务器 IP 被平台限制。请配置自建 Cobalt（COBALT_API_URL）后重试。";
  }
  if (lower.includes("private") || lower.includes("login")) return "这条视频可能需要登录或为私密内容。";
  return "暂时无法下载这条视频，请稍后重试。";
}
