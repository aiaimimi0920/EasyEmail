import DOMPurify from "dompurify";
import { sanitizeSafeMailHtml } from "../../base/src/domain/mail-safe-html-engine";
import {
  createTextNodeTranslationController, lookupTranslatedSegment,
  type MailTranslationState, type MinimalDomElement,
} from "../../base/src/domain/mail-dom-translation";

const blockTags = [
  "p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre", "li", "tr",
  "article", "section", "main", "header", "footer",
];
const inertTags = [
  ...blockTags, "br", "span", "strong", "b", "em", "i", "u", "s", "del", "code", "ul", "ol",
  "hr", "table", "thead", "tbody", "tfoot", "th", "td", "a",
];
const forbiddenContents = ["script", "style", "iframe", "object", "embed", "svg", "math", "form", "template"];

function inertBody(rawHtml: string) {
  const body = DOMPurify.sanitize(rawHtml, {
    RETURN_DOM: true, ALLOWED_TAGS: inertTags, ALLOWED_ATTR: [],
    ALLOW_ARIA_ATTR: false, ALLOW_DATA_ATTR: false, FORBID_CONTENTS: forbiddenContents,
  });
  if (!(body instanceof Element)) throw new Error("Expected a sanitized mail body element");
  return body;
}

export function readInertPlainText(rawHtml: string): string {
  const body = inertBody(rawHtml);
  for (const br of body.querySelectorAll("br,hr")) br.replaceWith("\n");
  for (const block of body.querySelectorAll(blockTags.join(","))) {
    block.before("\n"); block.after("\n");
  }
  for (const cell of body.querySelectorAll("td,th")) if (cell.nextElementSibling) cell.after("\t");
  return body.textContent.replace(/\n[ \t]*\n+/g, "\n").trim();
}

function translateNodes(root: Element, translation: MailTranslationState) {
  createTextNodeTranslationController(root as unknown as MinimalDomElement)(translation);
}

export function inertReaderDocument(rawHtml: string, translation: MailTranslationState | null): string {
  const body = inertBody(rawHtml);
  if (translation) translateNodes(body, translation);
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'"></head><body>${body.innerHTML}</body></html>`;
}

export function translatedPlainText(text: string, translation: MailTranslationState | null): string {
  if (!translation || !text) return text;
  return text.split(/\r?\n/).map(line => {
    const hit = lookupTranslatedSegment(line, translation.segments);
    if (!hit) return line;
    return translation.mode === "bilingual" ? `${line}\n${hit}` : hit;
  }).join("\n");
}

export function translatedFidelityHtml(purifiedHtml: string, translation: MailTranslationState | null): string {
  if (!translation || !purifiedHtml) return purifiedHtml;
  // Keep even explicitly permitted resources in an inert document until the reader iframe renders them.
  const root = document.createElement("template").content.ownerDocument.createElement("div");
  root.innerHTML = purifiedHtml;
  translateNodes(root, translation);
  return root.innerHTML;
}

function purifyFidelityBody(rawHtml: string, allowRemoteImages: boolean) {
  const safe = sanitizeSafeMailHtml(rawHtml, { allowRemoteImages });
  const config = {
    ALLOWED_TAGS: [...inertTags, "caption", "colgroup", "col", "img", "font", "center"],
    ALLOWED_ATTR: [
      "class", "id", "style", "align", "valign", "width", "height", "bgcolor", "dir", "lang", "title",
      "color", "face", "size",
      "border", "cellpadding", "cellspacing", "colspan", "rowspan", "scope", "headers",
      "href", "target", "rel", "alt", "src",
      "data-ee-remote-src", "data-ee-remote-bg", "data-ee-tracking-blocked", "data-ee-cid", "data-ee-cid-missing",
      "data-ee-surface",
      ...(allowRemoteImages ? ["background"] : []),
    ],
    ALLOW_ARIA_ATTR: false, ALLOW_DATA_ATTR: false, FORBID_CONTENTS: forbiddenContents,
  };
  if (!allowRemoteImages) {
    DOMPurify.addHook("uponSanitizeAttribute", (_node, data) => {
      if ((data.attrName === "src" || data.attrName === "background") && /^(?:https?:)?\/\//i.test(data.attrValue.trim())) {
        data.keepAttr = false;
      }
    });
  }
  try {
    return {
      purified: DOMPurify.sanitize(safe.html, config), css: safe.css, hasRemoteImages: safe.hasRemoteImages,
      remoteImageCount: safe.remoteImageCount, trackingPixelCount: safe.trackingPixelCount,
    };
  } finally {
    if (!allowRemoteImages) DOMPurify.removeHook("uponSanitizeAttribute");
  }
}

// Only the currently open message owns this cache. Translation never opts into remote images.
export function createMailHtmlSource(html: string) {
  let blocked: ReturnType<typeof purifyFidelityBody> | undefined;
  const readBlocked = () => blocked ??= purifyFidelityBody(html, false);
  return {
    forTranslation: () => html ? readBlocked().purified : "",
    forFidelity: (allowRemoteImages: boolean) =>
      html ? (allowRemoteImages ? purifyFidelityBody(html, true) : readBlocked()) : null,
  };
}
