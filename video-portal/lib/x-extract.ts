/**
 * X/Twitter video extraction.
 *
 * Lane order adapted from the open-source edge extractor in
 * https://github.com/nirholas/download-x-twitter-videos (Apache-2.0):
 *   1. X public syndication endpoint (no auth)
 *   2. FxEmbed / FxTwitter API — https://github.com/FxEmbed/FxEmbed (MIT)
 *
 * Only MP4 variants are kept. Media proxy hosts are restricted to video.twimg.com.
 */

export const X_MEDIA_HOSTS = ["video.twimg.com", "pbs.twimg.com"] as const;

export type XVariant = {
  url: string;
  quality: string;
  width: number;
  height: number;
  bitrate: number;
};

export type XExtractResult = {
  videos: XVariant[];
  thumbnail: string | null;
  durationMs: number | null;
  author: string;
  username: string;
  tweetId: string;
  text: string | null;
  source: "syndication" | "fxtwitter";
};

const TWEET_URL_RE =
  /^https?:\/\/(?:www\.|mobile\.)?(?:twitter\.com|x\.com)\/(?:i\/web\/)?(?:\w+)\/status\/(\d+)/i;
const TWEET_URL_WITH_USER_RE =
  /^https?:\/\/(?:www\.|mobile\.)?(?:twitter\.com|x\.com)\/(\w+)\/status\/(\d+)/i;
const BROWSER_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36",
  Accept: "application/json,*/*",
  "Accept-Language": "en-US,en;q=0.9",
};

export class XExtractError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = "XExtractError";
    this.status = status;
  }
}

export function parseXStatusUrl(raw: string): { username: string; tweetId: string } | null {
  const trimmed = raw.trim();
  const withUser = trimmed.match(TWEET_URL_WITH_USER_RE);
  if (withUser) {
    return { username: withUser[1], tweetId: withUser[2] };
  }
  const idOnly = trimmed.match(TWEET_URL_RE);
  if (idOnly) return { username: "i", tweetId: idOnly[1] };
  // bare status id
  if (/^\d{5,25}$/.test(trimmed)) return { username: "i", tweetId: trimmed };
  return null;
}

export function syndicationToken(tweetId: string): string {
  return ((Number(tweetId) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, "");
}

function isMp4Url(url: string): boolean {
  try {
    return new URL(url).pathname.toLowerCase().endsWith(".mp4");
  } catch {
    return false;
  }
}

function qualityLabel(width: number, height: number): string {
  const maxDim = Math.max(width || 0, height || 0);
  if (maxDim >= 3840) return "4K";
  if (maxDim >= 2560) return "1440p";
  if (maxDim >= 1920) return "1080p";
  if (maxDim >= 1280) return "720p";
  if (maxDim >= 640) return "480p";
  if (maxDim >= 480) return "360p";
  if (maxDim > 0) return `${maxDim}p`;
  return "unknown";
}

function dimensionsFromUrl(url: string): { width: number; height: number } {
  const match = url.match(/\/(?:avc1\/)?(\d+)x(\d+)\//);
  return match
    ? { width: parseInt(match[1], 10), height: parseInt(match[2], 10) }
    : { width: 0, height: 0 };
}

function toVariant(
  url: string,
  opts: { width?: number; height?: number; bitrate?: number } = {},
): XVariant {
  const derived = dimensionsFromUrl(url);
  const width = opts.width || derived.width;
  const height = opts.height || derived.height;
  return {
    url,
    quality: qualityLabel(width, height),
    width,
    height,
    bitrate: opts.bitrate || 0,
  };
}

function rankVariants(videos: XVariant[]): XVariant[] {
  const seen = new Set<string>();
  const unique: XVariant[] = [];
  for (const video of videos) {
    const base = video.url.split("?")[0];
    if (seen.has(base)) continue;
    seen.add(base);
    unique.push(video);
  }
  unique.sort(
    (a, b) => (b.width * b.height || b.bitrate) - (a.width * a.height || a.bitrate),
  );
  return unique;
}

async function fetchJson(url: string, headers: Record<string, string>, signal: AbortSignal) {
  const res = await fetch(url, {
    headers: { ...BROWSER_HEADERS, ...headers },
    signal,
    redirect: "follow",
  });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`) as Error & { upstreamStatus?: number };
    err.upstreamStatus = res.status;
    throw err;
  }
  return res.json() as Promise<unknown>;
}

export async function extractViaSyndication(
  tweetId: string,
  username: string,
  signal: AbortSignal,
): Promise<XExtractResult> {
  const url = `https://cdn.syndication.twimg.com/tweet-result?id=${tweetId}&token=${syndicationToken(tweetId)}&lang=en`;
  let data: Record<string, unknown>;
  try {
    data = (await fetchJson(
      url,
      { Accept: "application/json", Referer: "https://platform.twitter.com/" },
      signal,
    )) as Record<string, unknown>;
  } catch (error) {
    const status = (error as { upstreamStatus?: number }).upstreamStatus;
    if (status === 404) throw new XExtractError("这条推文不存在或已删除。", 404);
    throw error;
  }

  if (data.__typename === "TweetTombstone") {
    throw new XExtractError("这条推文不可用（已删除、私密或受限）。", 404);
  }

  const media = (data.mediaDetails as Array<Record<string, unknown>>) || [];
  const videos: XVariant[] = [];
  let thumbnail: string | null = null;
  let durationMs: number | null = null;

  for (const item of media) {
    if (item.type !== "video" && item.type !== "animated_gif") continue;
    if (!thumbnail && typeof item.media_url_https === "string") thumbnail = item.media_url_https;
    const info = item.video_info as
      | { duration_millis?: number; variants?: Array<{ content_type?: string; url?: string; bitrate?: number }> }
      | undefined;
    if (!durationMs && info?.duration_millis) durationMs = info.duration_millis;
    for (const variant of info?.variants || []) {
      if (variant.content_type !== "video/mp4" || !variant.url || !isMp4Url(variant.url)) continue;
      videos.push(toVariant(variant.url, { bitrate: variant.bitrate }));
    }
  }

  if (videos.length === 0) throw new XExtractError("这条推文里没有视频。", 404);

  const user = (data.user as { name?: string; screen_name?: string }) || {};
  return {
    videos: rankVariants(videos),
    thumbnail,
    durationMs,
    author: user.name || username,
    username: user.screen_name || username,
    tweetId,
    text: typeof data.text === "string" ? data.text : null,
    source: "syndication",
  };
}

export async function extractViaFxTwitter(
  tweetId: string,
  username: string,
  signal: AbortSignal,
): Promise<XExtractResult> {
  const pathUser = username && username !== "i" ? username : "i";
  let data: Record<string, unknown>;
  try {
    data = (await fetchJson(
      `https://api.fxtwitter.com/${pathUser}/status/${tweetId}`,
      {
        Accept: "application/json",
        "User-Agent": "video-portal/1.0 (+https://github.com/ihaveafriend/agent-core-rules)",
      },
      signal,
    )) as Record<string, unknown>;
  } catch (error) {
    const status = (error as { upstreamStatus?: number }).upstreamStatus;
    if (status === 404) throw new XExtractError("这条推文不存在或已删除。", 404);
    throw error;
  }

  const tweet = data.tweet as Record<string, unknown> | undefined;
  if (!tweet) throw new XExtractError("这条推文不可用（已删除、私密或受限）。", 404);

  const media = (tweet.media as { videos?: Array<Record<string, unknown>>; all?: Array<Record<string, unknown>> }) || {};
  const items =
    media.videos ||
    (media.all || []).filter((m) => m.type === "video" || m.type === "gif");
  const videos: XVariant[] = [];
  let thumbnail: string | null = null;
  let durationMs: number | null = null;

  for (const item of items) {
    if (!thumbnail && typeof item.thumbnail_url === "string") thumbnail = item.thumbnail_url;
    if (!durationMs && typeof item.duration === "number") durationMs = Math.round(item.duration * 1000);

    const ladder = (item.formats as Array<Record<string, unknown>>) ||
      (item.variants as Array<Record<string, unknown>>) ||
      [];
    for (const variant of ladder) {
      if (typeof variant.url !== "string" || !isMp4Url(variant.url)) continue;
      videos.push(
        toVariant(variant.url, {
          width: typeof variant.width === "number" ? variant.width : undefined,
          height: typeof variant.height === "number" ? variant.height : undefined,
          bitrate: typeof variant.bitrate === "number" ? variant.bitrate : undefined,
        }),
      );
    }

    if (typeof item.url === "string" && isMp4Url(item.url)) {
      videos.push(
        toVariant(item.url, {
          width: typeof item.width === "number" ? item.width : undefined,
          height: typeof item.height === "number" ? item.height : undefined,
        }),
      );
    }
  }

  if (videos.length === 0) throw new XExtractError("这条推文里没有视频。", 404);

  const author = (tweet.author as { name?: string; screen_name?: string }) || {};
  return {
    videos: rankVariants(videos),
    thumbnail,
    durationMs,
    author: author.name || username,
    username: author.screen_name || username,
    tweetId,
    text: typeof tweet.text === "string" ? tweet.text : null,
    source: "fxtwitter",
  };
}

export async function extractXVideo(tweetUrl: string, signal: AbortSignal): Promise<XExtractResult> {
  const parsed = parseXStatusUrl(tweetUrl);
  if (!parsed) {
    throw new XExtractError("请粘贴带视频的推文链接，例如 https://x.com/user/status/123。", 400);
  }

  const { tweetId, username } = parsed;
  const lanes: Array<[string, () => Promise<XExtractResult>]> = [
    ["syndication", () => extractViaSyndication(tweetId, username, signal)],
    ["fxtwitter", () => extractViaFxTwitter(tweetId, username, signal)],
  ];

  let notFound: XExtractError | null = null;
  const failures: string[] = [];

  for (const [name, run] of lanes) {
    try {
      return await run();
    } catch (error) {
      if (error instanceof XExtractError && error.status === 404 && !notFound) notFound = error;
      failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (notFound) throw notFound;
  throw new XExtractError(`暂时无法读取这条推文（${failures.join("; ")}）。请稍后重试。`, 502);
}

export function assertXMediaUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new XExtractError("无效的视频地址。", 400);
  }
  if (parsed.protocol !== "https:") throw new XExtractError("只允许 HTTPS 视频地址。", 400);
  if (!(X_MEDIA_HOSTS as readonly string[]).includes(parsed.hostname)) {
    throw new XExtractError("视频地址不在允许的 X CDN 主机上。", 400);
  }
  return parsed;
}

export function xFilename(author: string, tweetId: string, quality?: string): string {
  const safeAuthor = String(author || "x").replace(/[^\w-]+/g, "_").slice(0, 40);
  const safeId = String(tweetId || "tweet").replace(/[^\w-]+/g, "_").slice(0, 24);
  const q = quality ? `_${quality}` : "";
  return `${safeAuthor}_${safeId}${q}.mp4`;
}
