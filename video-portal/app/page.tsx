import { Downloader } from "./downloader";

export default function Page() {
  return (
    <main>
      <header>
        <span className="logo" aria-hidden="true">
          ▣
        </span>
        <span>视频工具</span>
        <span className="chip">X · YouTube · TikTok</span>
      </header>
      <Downloader />
      <footer>
        本站不保存视频。请只下载你拥有或获准保存的内容；原视频自带的文字和标识不会被修改。
      </footer>
    </main>
  );
}
