import { attachmentFilename } from "../src/attachment-policy";
import { sessionRetired } from "./session-transport";

export function downloadBlob(blob: Blob, name: string) {
  if (sessionRetired()) return;
  const url = URL.createObjectURL(blob.slice(0, blob.size, "application/octet-stream"));
  const link = document.createElement("a");
  try {
    link.href = url; link.download = attachmentFilename(name); link.hidden = true;
    document.body.append(link); link.click();
  } finally {
    link.remove();
    // Let the browser take ownership of the download before releasing the URL.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
