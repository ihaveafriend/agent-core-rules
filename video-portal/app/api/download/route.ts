import { downloadVideo, DOWNLOAD_TIMEOUT_MS, publicErrorMessage } from "../../../lib/download";
import { parseAllowedUrl } from "../../../lib/platforms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 100;

export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") || "";
  let raw = "";
  if (contentType.includes("application/json")) {
    const body = (await request.json().catch(() => null)) as { url?: string } | null;
    raw = body?.url || "";
  } else {
    raw = await request.text();
  }

  const parsed = parseAllowedUrl(raw);
  if (!parsed) {
    return Response.json(
      { error: "请粘贴 TikTok、YouTube 或 X 的单条视频链接。" },
      { status: 400 },
    );
  }

  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort("timeout"), DOWNLOAD_TIMEOUT_MS);
  const onAbort = () => ctrl.abort("client");
  request.signal.addEventListener("abort", onAbort);

  try {
    const result = await downloadVideo(parsed.url, parsed.platform, ctrl.signal);
    const headers = new Headers({
      "Content-Type": result.contentType.startsWith("video/")
        ? "video/mp4"
        : result.contentType,
      "Content-Disposition": `attachment; filename="${result.filename}"`,
      "Cache-Control": "no-store",
      "X-Platform": parsed.platform,
    });
    if (result.sample) headers.set("X-Sample", "1");

    return new Response(result.stream, { status: 200, headers });
  } catch (err) {
    const message = err instanceof Error ? err.message : "failed";
    if (ctrl.signal.aborted && ctrl.signal.reason === "client") {
      return Response.json({ error: "已取消。" }, { status: 499 });
    }
    return Response.json(
      { error: publicErrorMessage(message) },
      { status: 502 },
    );
  } finally {
    clearTimeout(timeout);
    request.signal.removeEventListener("abort", onAbort);
  }
}
