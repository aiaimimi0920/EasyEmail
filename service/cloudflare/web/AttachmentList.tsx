import { Button, Notice } from '@neuro/ui';
import { useEffect, useRef, useState } from "react";
import { attachmentFilename, MAX_ATTACHMENT_BYTES } from "../src/attachment-policy";
import { ApiError, errorMessage, type Attachment } from "./api";
import { MailImageLightbox } from "./MailImageLightbox";
import { MeetingInviteReaderCard } from "./MeetingInviteReaderCard";
import { sessionFetch, sessionRetired } from "./session-transport";
import { downloadBlob } from "./download-blob";

function inferRasterMimeFromFilename(filename: string): string | undefined {
  const low = filename.trim().toLowerCase();
  if (low.endsWith(".png")) return "image/png";
  if (low.endsWith(".jpg") || low.endsWith(".jpeg")) return "image/jpeg";
  if (low.endsWith(".webp")) return "image/webp";
  if (low.endsWith(".gif")) return "image/gif";
  return undefined;
}

export function AttachmentList({ path, items, truncated }: { path: string; items: Attachment[]; truncated: boolean }) {
  const request = useRef<AbortController | null>(null);
  const [pendingAction, setPendingAction] = useState<{ index: number; kind: "preview" | "ics" | "download" } | null>(null);
  const [error, setError] = useState("");
  const [statusNotice, setStatusNotice] = useState("");
  const [preview, setPreview] = useState<{ url: string; filename: string; mimeType?: string } | null>(null);
  const [icsContent, setIcsContent] = useState<{ index: number; text: string } | null>(null);
  useEffect(() => () => {
    request.current?.abort();
    request.current = null;
  }, [path]);
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview.url);
  }, [preview]);

  async function fetchVerifiedBlob(index: number, item: Attachment, controller: AbortController): Promise<Blob | null> {
    const response = await sessionFetch(`${path}/attachments/${index}`, { signal: controller.signal });
    if (response.headers.get("content-type") !== "application/octet-stream"
      || Number(response.headers.get("content-length")) > MAX_ATTACHMENT_BYTES) throw new ApiError(response.status, "attachment_response_invalid");
    const blob = await response.blob();
    if (controller.signal.aborted || request.current !== controller) return null;
    if (blob.size !== item.size || blob.size > MAX_ATTACHMENT_BYTES) throw new ApiError(response.status, "attachment_size_mismatch");
    return blob;
  }

  async function runAttachmentAction(
    index: number,
    kind: "preview" | "ics" | "download",
    item: Attachment,
    onBlob: (blob: Blob, name: string) => Promise<void> | void,
  ) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPendingAction({ index, kind });
    setError("");
    setStatusNotice("");
    try {
      const blob = await fetchVerifiedBlob(index, item, controller);
      if (!blob || sessionRetired()) return;
      const name = attachmentFilename(item.filename);
      await onBlob(blob, name);
      if (!controller.signal.aborted && request.current === controller) {
        setStatusNotice(`已核验附件完整性和大小：${name}（${item.size} B）`);
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(errorMessage(failure));
    } finally {
      if (request.current === controller) {
        request.current = null;
        setPendingAction(null);
      }
    }
  }

  function openPreview(index: number, item: Attachment) {
    return runAttachmentAction(index, "preview", item, (blob, name) => {
      const mimeType = inferRasterMimeFromFilename(item.filename);
      const typed = mimeType ? new Blob([blob], { type: mimeType }) : blob;
      const url = URL.createObjectURL(typed);
      setPreview((prev) => {
        if (prev) URL.revokeObjectURL(prev.url);
        return { url, filename: name, mimeType };
      });
    });
  }

  function openIcs(index: number, item: Attachment) {
    return runAttachmentAction(index, "ics", item, async (blob) => {
      setIcsContent({ index, text: await blob.text() });
    });
  }

  function download(index: number, item: Attachment) {
    return runAttachmentAction(index, "download", item, downloadBlob);
  }

  if (!items.length && !truncated) return null;
  return <section className="attachment-list" aria-label="邮件附件">
    <h4>附件</h4>
    {error && <Notice role="alert" tone="danger">{error}</Notice>}
    {statusNotice && !error && <Notice role="status" tone="info">{statusNotice}</Notice>}
    <ul>{items.map((item, index) => {
      const name = attachmentFilename(item.filename);
      const busyHere = pendingAction?.index === index;
      return <li key={index}>
        <div className="attachment-meta"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" /></svg><div><span>{name}</span><small>{item.size} B</small></div></div>
        {item.downloadAvailable ? <div className="row">
          {inferRasterMimeFromFilename(item.filename) && <Button type="button" aria-label={`预览 ${name}`} disabled={pendingAction !== null} onClick={() => void openPreview(index, item)} variant="secondary" compact wrap>{busyHere && pendingAction?.kind === "preview" ? "加载预览…" : "预览图片"}</Button>}
          {item.filename.trim().toLowerCase().endsWith(".ics") && <Button type="button" disabled={pendingAction !== null} onClick={() => void openIcs(index, item)} variant="secondary" compact wrap>{busyHere && pendingAction?.kind === "ics" ? "解析中…" : "查看会议邀请"}</Button>}
          <Button aria-label={`下载 ${name}`} disabled={pendingAction !== null} onClick={() => void download(index, item)} variant="secondary" compact wrap>{busyHere && pendingAction?.kind === "download" ? "下载中…" : "下载"}</Button>
        </div> : <small>{item.size > MAX_ATTACHMENT_BYTES ? "超过 5 MB 核验上限，仅元数据，无法核验下载" : "仅元数据，无法核验下载"}</small>}
      </li>;
    })}</ul>
    {icsContent && <MeetingInviteReaderCard key={`${path}:${icsContent.index}`} icsText={icsContent.text} sourceRef={path} />}
    {preview && <MailImageLightbox src={preview.url} filename={preview.filename} mimeType={preview.mimeType} onClose={() => setPreview(null)} />}
    {truncated && <Notice role="status" tone="info">仅显示前 100 个附件。</Notice>}
  </section>;
}
