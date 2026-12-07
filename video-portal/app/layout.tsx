import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "视频链接下载 · X / YouTube / TikTok",
  description: "粘贴 X、YouTube 或 TikTok 视频链接，直接下载 MP4。无需登录，不跳广告页。",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
