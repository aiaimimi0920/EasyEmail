import { Button, Notice } from "@neuro/ui";
import { useLayoutEffect, useRef, useState } from "react";
import { ApiError, errorMessage } from "./api";
import { downloadBlob } from "./download-blob";
import { sessionFetch } from "./session-transport";

const maxBytes = 25 * 1024 * 1024;

export function WorkBuddyDownload({ path, filename, size }: { path: string; filename: string; size: number }) {
  const request = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  useLayoutEffect(() => () => { request.current?.abort(); }, [path]);

  async function download() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError("");
    try {
      const response = await sessionFetch(path, { signal: controller.signal });
      if (!/^attachment(?:;|$)/i.test(response.headers.get("content-disposition") ?? ""))
        throw new ApiError(response.status, "attachment_response_invalid");
      if (Number(response.headers.get("content-length")) > maxBytes)
        throw new ApiError(response.status, "workbuddy_attachment_too_large");
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      if (blob.size > maxBytes || (size > 0 && blob.size !== size))
        throw new ApiError(response.status, "attachment_size_mismatch");
      downloadBlob(blob, filename);
    } catch (failure) {
      if (!controller.signal.aborted) setError(errorMessage(failure));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }
  return <>
    <Button type="button" variant="quiet" disabled={pending} onClick={() => void download()} wrap>
      {pending ? "下载中…" : `下载附件：${filename}${size > 0 ? ` (${size} B)` : ""}`}
    </Button>
    {error && <Notice role="alert" tone="danger">{error}</Notice>}
  </>;
}
