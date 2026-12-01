"use client";

import { useState } from "react";
import { uploadLessonMp4 } from "@/components/training/LessonVideoInput";
import { formatFileSize, guessAttachmentType } from "@/lib/attachments";
import type { Attachment } from "@/lib/types";

export function SupportingFileInput({ busy, setBusy, onAttach }: {
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onAttach: (file: Attachment) => void;
}) {
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  async function attach(files: File[]) {
    setBusy(true);
    setError("");
    try {
      for (const file of files) {
        const type = guessAttachmentType(file.name, file.type);
        setStatus(`Uploading ${file.name}…`);
        let url: string;
        if (type === "video") {
          url = await uploadLessonMp4(file, percent => setStatus(`Uploading ${file.name} · ${percent}%`));
        } else {
          const data = new FormData();
          data.append("file", file);
          data.append("bucket", "training-resources");
          const response = await fetch("/api/admin/upload", { method: "POST", body: data });
          if (!response.ok) throw new Error(`Could not attach ${file.name}. Please try again.`);
          url = (await response.json()).url;
        }
        onAttach({ id: crypto.randomUUID(), name: file.name, type, url, size: formatFileSize(file.size) });
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Upload failed. Please try again.");
    } finally {
      setStatus("");
      setBusy(false);
    }
  }

  return (
    <>
      <label className="ws-label">
        Supporting files <span>(including MP4 walkthroughs)</span>
        <input type="file" multiple disabled={busy} className="ws-input ws-tr-fileinput"
          accept=".mp4,video/mp4,.pdf,.doc,.docx,.xls,.xlsx,.csv,.ppt,.pptx,.zip,.png,.jpg,.jpeg,.webp"
          onChange={event => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            if (files.length) void attach(files);
          }} />
      </label>
      {status && <p className="ws-caption" role="status">{status}</p>}
      {error && <p className="ws-caption" role="alert">{error}</p>}
    </>
  );
}
