"use client";

import { useRef, useState } from "react";

export async function uploadLessonMp4(file: File, onProgress: (percent: number) => void): Promise<string> {
  const response = await fetch("/api/admin/training/video-upload", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: file.name, size: file.size }),
  });
  const grant = await response.json();
  if (!response.ok) throw new Error(grant.error || "Could not start the upload.");
  const name = grant.name;
  const { Upload } = await import("tus-js-client");
  const endpoint = new URL("/storage/v1/upload/resumable/sign", process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(/\\n/g, "").trim());
  endpoint.hostname = endpoint.hostname.replace(/\.supabase\.co$/, ".storage.supabase.co");
  await new Promise<void>((resolve, reject) => {
    const transfer = new Upload(file, {
      endpoint: endpoint.href,
      headers: { "x-signature": grant.token, apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!.replace(/\\n/g, "").trim() },
      metadata: { bucketName: "lesson-media", objectName: `training/${name}`, contentType: "video/mp4" },
      chunkSize: 6 * 1024 ** 2,
      retryDelays: [0, 1000, 3000, 5000, 10000],
      storeFingerprintForResuming: false,
      onProgress: (bytes, total) => onProgress(Math.floor(bytes * 100 / total)),
      onSuccess: () => resolve(),
      onError: () => reject(new Error("Video upload failed. Check your connection and try again.")),
    });
    transfer.start();
  });
  return `/api/media/training-video/${name}`;
}

export function useLessonVideoFile() {
  const [file, setFile] = useState<File | null>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const [uploadedUrl, setUploadedUrl] = useState("");
  const [error, setError] = useState("");

  function choose(next: File | null) {
    setError("");
    setUploadedUrl("");
    setFile(next);
    if (next && (!/\.mp4$/i.test(next.name) || !next.size || next.size > 4 * 1024 ** 3)) {
      setError("Choose a non-empty MP4 file up to 4 GB.");
    }
  }

  async function upload(fallback: string) {
    if (!file) return fallback;
    if (error) throw new Error(error);
    if (uploadedUrl) return uploadedUrl;
    setPercent(0);
    try {
      const url = await uploadLessonMp4(file, setPercent);
      setUploadedUrl(url);
      return url;
    } finally {
      setPercent(null);
    }
  }

  return { file, percent, error, choose, upload };
}

export function LessonVideoInput({ video, url, onUrl, disabled }: {
  video: ReturnType<typeof useLessonVideoFile>;
  url: string;
  onUrl: (value: string) => void;
  disabled: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="ws-tr-stack">
      <label className="ws-label">
        {url ? "Replace main video with MP4" : "Upload main lesson video (MP4)"}
        <input ref={input} type="file" accept=".mp4,video/mp4" disabled={disabled}
          onChange={(event) => video.choose(event.target.files?.[0] ?? null)}
          className="ws-input ws-tr-fileinput" />
      </label>
      {video.file && <span className="ws-caption" role="status">
        {video.percent === null ? video.file.name : `Uploading ${video.percent}%`}
      </span>}
      {video.error && <span className="ws-caption" role="alert">{video.error}</span>}
      {video.file ? <button type="button" className="ws-btn ws-btn-quiet ws-focus" disabled={disabled}
        onClick={() => {
          if (input.current) input.current.value = "";
          video.choose(null);
        }}>Clear selection</button> :
        <label className="ws-label">
          Main video link
          <input type="text" value={url} onChange={(event) => onUrl(event.target.value)}
            disabled={disabled} placeholder="YouTube, Vimeo or Fathom URL" className="ws-input" />
        </label>}
    </div>
  );
}
