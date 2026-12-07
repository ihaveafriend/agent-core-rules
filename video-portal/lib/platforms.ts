export type Platform = "auto" | "tiktok" | "youtube" | "x";

export type DetectedPlatform = "tiktok" | "youtube" | "x";

const HOST_RULES: Array<{ platform: DetectedPlatform; hosts: string[] }> = [
  {
    platform: "tiktok",
    hosts: ["tiktok.com", "www.tiktok.com", "vm.tiktok.com", "vt.tiktok.com", "m.tiktok.com"],
  },
  {
    platform: "youtube",
    hosts: [
      "youtube.com",
      "www.youtube.com",
      "m.youtube.com",
      "youtu.be",
      "www.youtu.be",
      "music.youtube.com",
      "youtube-nocookie.com",
      "www.youtube-nocookie.com",
    ],
  },
  {
    platform: "x",
    hosts: ["x.com", "www.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com", "t.co"],
  },
];

export function cleanInput(raw: string): string {
  return raw.trim().replace(/^<|>$/g, "").split(/\s+/)[0] ?? "";
}

export function parseAllowedUrl(raw: string): { url: URL; platform: DetectedPlatform } | null {
  const cleaned = cleanInput(raw);
  if (!cleaned) return null;

  let parsed: URL;
  try {
    parsed = new URL(cleaned.startsWith("http") ? cleaned : `https://${cleaned}`);
  } catch {
    return null;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;

  const host = parsed.hostname.toLowerCase();
  for (const rule of HOST_RULES) {
    if (rule.hosts.includes(host) || rule.hosts.some((h) => host.endsWith(`.${h}`))) {
      if (rule.platform === "tiktok" && isTikTokProfileOnly(parsed)) return null;
      if (rule.platform === "youtube" && isYouTubeHomeOnly(parsed)) return null;
      if (rule.platform === "x" && isXProfileOnly(parsed)) return null;
      return { url: parsed, platform: rule.platform };
    }
  }
  return null;
}

function isTikTokProfileOnly(url: URL): boolean {
  const path = url.pathname.replace(/\/+$/, "");
  if (!path || path === "/") return true;
  // @user without /video/
  if (/^\/@[^/]+$/.test(path)) return true;
  return false;
}

function isYouTubeHomeOnly(url: URL): boolean {
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (path === "/" && !url.searchParams.get("v")) return true;
  if (path === "/feed" || path === "/results") return true;
  return false;
}

function isXProfileOnly(url: URL): boolean {
  const path = url.pathname.replace(/\/+$/, "");
  if (!path || path === "/") return true;
  if (/\/status\/\d+/.test(path)) return false;
  if (path.startsWith("/i/status")) return false;
  return true;
}

export const PLATFORM_COPY: Record<
  Platform,
  {
    eyebrow: string;
    title: string;
    subtitle: string;
    label: string;
    placeholder: string;
    tip: string;
    emptyError: string;
  }
> = {
  auto: {
    eyebrow: "MULTI PLATFORM",
    title: "视频链接下载",
    subtitle: "粘贴 X / YouTube / TikTok 链接，下载 MP4。无需登录，不跳广告页。",
    label: "视频链接",
    placeholder: "https://www.youtube.com/watch?v=… 或 https://vt.tiktok.com/… 或 https://x.com/…/status/…",
    tip: "支持 TikTok、YouTube（含 Shorts）、X/Twitter 公开单条视频。自动识别平台。单个文件最大 48 MB。",
    emptyError: "请粘贴 TikTok、YouTube 或 X 的单条视频链接。",
  },
  tiktok: {
    eyebrow: "TIKTOK VIDEO",
    title: "TikTok 视频下载",
    subtitle: "粘贴链接，下载 MP4。无需登录，不跳广告页。",
    label: "TikTok 视频链接",
    placeholder: "https://vt.tiktok.com/…",
    tip: "支持 TikTok 公开单条视频的短链接和完整链接。单个文件最大 48 MB。",
    emptyError: "请粘贴 TikTok 视频链接，而不是个人主页。",
  },
  youtube: {
    eyebrow: "YOUTUBE VIDEO",
    title: "YouTube 视频下载",
    subtitle: "粘贴链接，下载 MP4。无需登录，不跳广告页。",
    label: "YouTube 视频链接",
    placeholder: "https://www.youtube.com/watch?v=… 或 https://youtu.be/…",
    tip: "支持 YouTube 公开视频与 Shorts。单个文件最大 48 MB。",
    emptyError: "请粘贴 YouTube 视频链接，而不是频道首页。",
  },
  x: {
    eyebrow: "X / TWITTER",
    title: "X 视频下载",
    subtitle: "粘贴推文链接，下载 MP4。无需登录，不跳广告页。",
    label: "X / Twitter 链接",
    placeholder: "https://x.com/user/status/…",
    tip: "支持 X/Twitter 公开推文视频（syndication + FxTwitter）。单个文件最大 48 MB；超限自动降清晰度。",
    emptyError: "请粘贴带视频的推文链接，而不是个人主页。",
  },
};
