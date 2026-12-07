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

### X（优先、已验证）

不用 Cobalt / yt-dlp。按开源方案解析公开推文视频，再只从 `video.twimg.com` 拉 MP4：

1. [X syndication](https://cdn.syndication.twimg.com)（官方嵌入接口，无登录）
2. [FxEmbed / FxTwitter](https://github.com/FxEmbed/FxEmbed)（`api.fxtwitter.com`，MIT）

解析逻辑参考 [nirholas/download-x-twitter-videos](https://github.com/nirholas/download-x-twitter-videos)（Apache-2.0）。

实测：`https://x.com/SpaceX/status/1732824684683784516` → 约 21 MB / 1080p / H.264 MP4。

### YouTube / TikTok

1. 可选 `COBALT_API_URL`（+ `COBALT_API_KEY`）：自建 [Cobalt](https://github.com/imputnet/cobalt)
2. 否则本机 **yt-dlp**（`YT_DLP_PATH` 可覆盖）
3. 引擎缺失时才回退内置样片（`X-Sample: 1`）

只接受 TikTok / YouTube / X 域名的单条视频链接；媒体代理只允许 `video.twimg.com` / `pbs.twimg.com`。

## 说明

请只下载你拥有或获准保存的内容。本应用不持久化视频文件。
