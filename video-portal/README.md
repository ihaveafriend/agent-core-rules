# 视频链接下载 · X / YouTube / TikTok

参考 [TikTok 视频下载](https://video-link-portal.famedcloth16.chatgpt.site) 的深色 + 荧光绿工具页风格，支持粘贴 **X / YouTube / TikTok** 公开视频链接并下载 MP4。

## 本地运行

```bash
cd video-portal
npm install
# 可选：安装 yt-dlp（本机真实下载）
# pip install -U yt-dlp
npm run dev
```

打开 `http://127.0.0.1:3000`。

## 下载引擎

1. **优先** `COBALT_API_URL`（可选 `COBALT_API_KEY`）：对接自建 [Cobalt](https://github.com/imputnet/cobalt) 实例。
2. 否则使用本机 **yt-dlp**（`YT_DLP_PATH` 可覆盖路径）。
3. 都不可用时返回内置样片，方便预览 UI（响应头 `X-Sample: 1`）。

只接受 TikTok / YouTube / X 域名的单条视频链接；不跟进任意外链，避免开放 SSRF。

## 说明

请只下载你拥有或获准保存的内容。本应用不持久化视频文件。
