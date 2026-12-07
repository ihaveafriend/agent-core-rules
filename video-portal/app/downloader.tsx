"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { PLATFORM_COPY, type Platform } from "../lib/platforms";

type Status = { text: string; error?: boolean } | null;

export function Downloader() {
  const [platform, setPlatform] = useState<Platform>("auto");
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState<Status>(null);
  const [waiting, setWaiting] = useState(false);
  const [elapsed, setElapsed] = useState("00:00");
  const [saveHref, setSaveHref] = useState<string | null>(null);
  const [saveName, setSaveName] = useState("video.mp4");
  const [canShare, setCanShare] = useState(false);
  const preparedRef = useRef<File | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const copy = useMemo(() => PLATFORM_COPY[platform], [platform]);

  useEffect(() => {
    return () => {
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
      abortRef.current?.abort();
    };
  }, []);

  function resetFile() {
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    objectUrlRef.current = null;
    preparedRef.current = null;
    setSaveHref(null);
    setCanShare(false);
  }

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault();
    if (abortRef.current) return;

    resetFile();
    setStatus(null);

    const trimmed = url.trim();
    if (!trimmed) {
      setStatus({ text: copy.emptyError, error: true });
      return;
    }

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setWaiting(true);
    const start = Date.now();
    const tick = () => {
      const s = Math.floor((Date.now() - start) / 1000);
      setElapsed(
        [Math.floor(s / 60), s % 60].map((x) => String(x).padStart(2, "0")).join(":"),
      );
    };
    tick();
    const timer = setInterval(tick, 250);

    try {
      const res = await fetch("/api/download", {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: trimmed,
        signal: ctrl.signal,
      });

      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setStatus({
          text: data.error || "暂时无法下载这条视频，请稍后重试。",
          error: true,
        });
        return;
      }

      const ctype = res.headers.get("Content-Type") || "";
      if (!ctype.startsWith("video/")) throw new Error("unexpected media");

      const blob = await res.blob();
      if (!blob.size) throw new Error("empty");

      const disposition = res.headers.get("Content-Disposition") || "";
      const matched = /filename="([^"]+)"/.exec(disposition)?.[1];
      const filename = matched || `${res.headers.get("X-Platform") || "video"}-${Date.now()}.mp4`;
      const objectUrl = URL.createObjectURL(blob);
      objectUrlRef.current = objectUrl;
      setSaveHref(objectUrl);
      setSaveName(filename);

      let shareOk = false;
      try {
        const file = new File([blob], filename, { type: "video/mp4" });
        preparedRef.current = file;
        shareOk =
          typeof navigator.share === "function" &&
          navigator.canShare?.({ files: [file] }) === true;
      } catch {
        shareOk = false;
      }
      setCanShare(shareOk);

      const sample = res.headers.get("X-Sample") === "1";
      if (sample) {
        setStatus({
          text: "当前为演示样片（未连上真实下载源）。配置 COBALT_API_URL 或安装 yt-dlp 后即可下载真实视频。",
        });
      } else if (shareOk) {
        setStatus({ text: "点「存到相册」，再选「存储视频」。" });
      } else {
        setStatus({ text: "MP4 已准备好，点「下载 MP4 文件」。" });
      }
    } catch {
      if (ctrl.signal.aborted) setStatus({ text: "已取消。" });
      else setStatus({ text: "下载没有完成，请稍后重试。", error: true });
    } finally {
      clearInterval(timer);
      abortRef.current = null;
      setWaiting(false);
    }
  }

  async function shareAlbum() {
    const file = preparedRef.current;
    if (!file) return;
    try {
      await navigator.share({ files: [file] });
    } catch (e) {
      const name = e instanceof Error ? e.name : "";
      if (name !== "AbortError") {
        setStatus({
          text: "没能打开分享菜单。请在 Safari 中重试，或点「下载 MP4 文件」。",
          error: true,
        });
      }
    }
  }

  return (
    <>
      <div className="top">
        <p className="eyebrow">{copy.eyebrow}</p>
        <h1>{copy.title}</h1>
        <p>{copy.subtitle}</p>
      </div>

      <section className="card" aria-label="下载视频">
        <form onSubmit={onSubmit} noValidate>
          <div className="platforms" role="group" aria-label="平台">
            {(
              [
                ["auto", "自动"],
                ["x", "X"],
                ["youtube", "YouTube"],
                ["tiktok", "TikTok"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={platform === id}
                onClick={() => {
                  setPlatform(id);
                  setStatus(null);
                  resetFile();
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <label htmlFor="video">{copy.label}</label>
          <textarea
            id="video"
            maxLength={2500}
            rows={2}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            placeholder={copy.placeholder}
            required
            value={url}
            readOnly={waiting}
            onChange={(e) => {
              setUrl(e.target.value);
              if (!waiting) {
                setStatus(null);
                resetFile();
              }
            }}
          />

          <div className="buttons">
            <button className="primary" type="submit" disabled={waiting}>
              准备下载
            </button>
          </div>

          {status ? (
            <p id="status" role="status" aria-live="polite" data-error={status.error || undefined}>
              {status.text}
            </p>
          ) : null}

          {waiting ? (
            <div className="waiting">
              <span className="spinner" aria-hidden="true" />
              <div>
                <strong>正在准备 MP4</strong>
                <span className="elapsed">
                  已等待 <time dateTime={`PT${elapsed.replace(":", "M")}S`}>{elapsed}</time>
                </span>
              </div>
              <button type="button" onClick={() => abortRef.current?.abort()}>
                取消
              </button>
            </div>
          ) : null}

          {saveHref ? (
            <div className="save-actions" data-share={canShare || undefined}>
              {canShare ? (
                <button type="button" className="primary secondary" onClick={shareAlbum}>
                  存到相册
                </button>
              ) : null}
              <a className="button save" href={saveHref} download={saveName}>
                下载 MP4 文件
              </a>
            </div>
          ) : null}
        </form>

        <p className="tip">{copy.tip}</p>
      </section>
    </>
  );
}
