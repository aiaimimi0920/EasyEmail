export type MailReaderThemeMode = "adaptive-dark" | "paper-light" | "document-light";

export interface SanitizedCssResult {
  css: string;
  hadRemoteUrl: boolean;
}

const NAMED_COLOR_RGB: Readonly<Record<string, readonly [number, number, number]>> = {
  white: [255, 255, 255], whitesmoke: [245, 245, 245], snow: [255, 250, 250],
  ivory: [255, 255, 240], ghostwhite: [248, 248, 255], aliceblue: [240, 248, 255],
  linen: [250, 240, 230], beige: [245, 245, 220], floralwhite: [255, 250, 240],
  seashell: [255, 245, 238], oldlace: [253, 245, 230], mintcream: [245, 255, 250],
  azure: [240, 255, 255], cornsilk: [255, 248, 220], lavender: [230, 230, 250],
  lightgray: [211, 211, 211], lightgrey: [211, 211, 211], gainsboro: [220, 220, 220],
  silver: [192, 192, 192], black: [0, 0, 0], dimgray: [105, 105, 105],
  dimgrey: [105, 105, 105], darkslategray: [47, 79, 79], navy: [0, 0, 128],
  midnightblue: [25, 25, 112], maroon: [128, 0, 0], darkgreen: [0, 100, 0],
};

export function parseCssColorLuminance(rawColor: string): number | null {
  const cleaned = rawColor.replace(/!important/gi, "").trim().toLowerCase();
  if (!cleaned || cleaned === "transparent" || cleaned === "inherit" || cleaned === "initial" || cleaned === "none") {
    return null;
  }
  const named = NAMED_COLOR_RGB[cleaned];
  if (named) return (0.2126 * named[0] + 0.7152 * named[1] + 0.0722 * named[2]) / 255;

  const hexMatch = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(cleaned);
  if (hexMatch?.[1]) {
    const h = hexMatch[1];
    if (h.length === 8 && Number.parseInt(h.slice(6, 8), 16) < 40) return null;
    const r = h.length === 3 ? Number.parseInt(h[0]! + h[0]!, 16) : Number.parseInt(h.slice(0, 2), 16);
    const g = h.length === 3 ? Number.parseInt(h[1]! + h[1]!, 16) : Number.parseInt(h.slice(2, 4), 16);
    const b = h.length === 3 ? Number.parseInt(h[2]! + h[2]!, 16) : Number.parseInt(h.slice(4, 6), 16);
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  }

  const rgbMatch = /^rgba?\(\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})(?:\s*[,/]\s*([0-9.]+%?))?\s*\)$/i.exec(cleaned);
  if (rgbMatch) {
    if (rgbMatch[4] !== undefined) {
      const alpha = rgbMatch[4].endsWith("%") ? Number.parseFloat(rgbMatch[4]) / 100 : Number.parseFloat(rgbMatch[4]);
      if (Number.isFinite(alpha) && alpha < 0.2) return null;
    }
    const r = Math.min(255, Number.parseInt(rgbMatch[1]!, 10));
    const g = Math.min(255, Number.parseInt(rgbMatch[2]!, 10));
    const b = Math.min(255, Number.parseInt(rgbMatch[3]!, 10));
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  }
  return null;
}

export function extractCssColorToken(value: string): string {
  const tokenMatch = /#[0-9a-f]{3,8}\b|rgba?\([^)]+\)|\b(?:white|whitesmoke|snow|ivory|ghostwhite|aliceblue|linen|beige|floralwhite|seashell|oldlace|mintcream|azure|cornsilk|lavender|lightgr[ae]y|gainsboro|silver|black|dimgr[ae]y|darkslategray|navy|midnightblue|maroon|darkgreen)\b/i.exec(value);
  return tokenMatch?.[0] ?? "";
}

export function detectMailReaderScheme(rawHtml: string, sanitizedCss = ""): MailReaderThemeMode {
  if (!rawHtml.trim()) return "adaptive-dark";
  let hasLightBg = false;
  let hasDarkBg = false;

  // A dark footer or a dark-mode rule for a logo says nothing about the canvas
  // behind hard-coded body text. Keep authored surfaces, but use light paper underneath.
  for (const m of rawHtml.matchAll(/\b(?:text|color)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi)) {
    const lum = parseCssColorLuminance(m[1] ?? m[2] ?? m[3] ?? "");
    if (lum !== null && lum <= 0.45) return "document-light";
  }
  const combinedStyles = `${rawHtml}\n${sanitizedCss}`;
  for (const m of combinedStyles.matchAll(/(?:^|[;{"'\s])color\s*:\s*([^;"'}<>]{1,80})/gi)) {
    const lum = parseCssColorLuminance(extractCssColorToken(m[1] ?? ""));
    if (lum !== null && lum <= 0.45) return "document-light";
  }
  if (sanitizedCss.includes('data-ee-reader-scheme="adaptive-dark"')) return "adaptive-dark";

  for (const m of rawHtml.matchAll(/\bbgcolor\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi)) {
    const lum = parseCssColorLuminance(m[1] ?? m[2] ?? m[3] ?? "");
    if (lum !== null) {
      if (lum >= 0.65) hasLightBg = true;
      else if (lum <= 0.28) hasDarkBg = true;
    }
  }

  for (const m of combinedStyles.matchAll(/(?:^|[;{"'\s])background(?:-color)?\s*:\s*([^;"'}<>]{1,120})/gi)) {
    const lum = parseCssColorLuminance(extractCssColorToken(m[1] ?? ""));
    if (lum !== null) {
      if (lum >= 0.65) hasLightBg = true;
      else if (lum <= 0.28) hasDarkBg = true;
    }
  }

  if (hasLightBg) return "document-light";
  if (hasDarkBg) return "adaptive-dark";
  if (/<\s*table\b/i.test(rawHtml)) return "document-light";
  if (/<\s*img\b(?![^>]*(?:width\s*=\s*["']?[01]["']?|data-ee-tracking-blocked))/i.test(rawHtml)) {
    return "document-light";
  }
  return "adaptive-dark";
}

const SAFE_CSS_PROPERTIES = new Set([
  "color", "background", "background-color", "background-position", "background-repeat", "background-size",
  "border", "border-top", "border-right", "border-bottom", "border-left",
  "border-color", "border-style", "border-width", "border-radius", "border-collapse", "border-spacing",
  "padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
  "margin", "margin-top", "margin-right", "margin-bottom", "margin-left",
  "font", "font-family", "font-size", "font-style", "font-weight", "font-variant",
  "line-height", "letter-spacing", "text-align", "text-decoration", "text-indent", "text-transform",
  "vertical-align", "white-space", "word-break", "word-wrap", "overflow-wrap",
  "width", "min-width", "max-width", "height", "min-height", "max-height",
  "display", "box-sizing", "table-layout", "list-style", "list-style-type", "list-style-position",
  "flex", "flex-direction", "flex-wrap", "justify-content", "align-items", "gap",
  "grid-template-columns", "opacity", "overflow", "overflow-x", "overflow-y", "direction",
]);

const DANGEROUS_CSS_VALUE_RE = /(?:expression\s*\(|javascript\s*:|vbscript\s*:|data\s*:\s*(?!image\/(?:png|jpeg|jpg|gif|webp);base64,)|-moz-binding|behavior\s*:|@import)/i;
const CSS_URL_TOKEN_RE = /url\s*\(\s*(['"]?)\s*([^)'"]+?)\s*\1\s*\)/gi;
const CSS_COMMENT_RE = /\/\*[\s\S]*?\*\//g;
const PREFERS_SCHEME_CLAUSE_RE = /^\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)$/i;

export function sanitizeInlineStyleDeclarations(
  rawStyle: string,
  allowRemoteUrls = false,
): { style: string; stashedBgUrl?: string; hadRemoteUrl: boolean } {
  const withoutComments = rawStyle.replace(CSS_COMMENT_RE, " ").trim();
  if (!withoutComments) return { style: "", hadRemoteUrl: false };

  let hadRemoteUrl = false;
  let stashedBgUrl: string | undefined;
  const cleanDecls: string[] = [];

  for (const rawDecl of splitCssDeclarations(withoutComments)) {
    const colonIdx = rawDecl.indexOf(":");
    if (colonIdx <= 0) continue;
    const prop = rawDecl.slice(0, colonIdx).trim().toLowerCase();
    let val = rawDecl.slice(colonIdx + 1).trim();
    if (!val || DANGEROUS_CSS_VALUE_RE.test(val) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(val)) {
      continue;
    }
    if (prop === "position") {
      if (/^(?:fixed|sticky)$/i.test(val)) cleanDecls.push("position: static");
      else if (/^(?:static|relative|absolute)$/i.test(val)) cleanDecls.push(`position: ${val.toLowerCase()}`);
      continue;
    }
    if (!SAFE_CSS_PROPERTIES.has(prop)) continue;

    if (/url\s*\(/i.test(val)) {
      val = val.replace(CSS_URL_TOKEN_RE, (_full, _q: string, rawUrl: string) => {
        const trimmedUrl = rawUrl.trim();
        if (/^https?:\/\//i.test(trimmedUrl) || trimmedUrl.startsWith("//")) {
          const normalized = trimmedUrl.startsWith("//") ? `https:${trimmedUrl}` : trimmedUrl;
          hadRemoteUrl = true;
          if (!allowRemoteUrls) {
            if (!stashedBgUrl && (prop === "background" || prop === "background-image" || SAFE_CSS_PROPERTIES.has(prop))) {
              stashedBgUrl = normalized;
            }
            return "none";
          }
          return `url("${normalized.replace(/["\\]/g, "")}")`;
        }
        if (/^data:image\/(?:png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmedUrl) && trimmedUrl.length <= 65536) {
          return `url("${trimmedUrl.replace(/\s+/g, "")}")`;
        }
        return "none";
      });
    }
    const sanitizedVal = val.replace(/[<>"]/g, "'").trim();
    if (sanitizedVal) cleanDecls.push(`${prop}: ${sanitizedVal}`);
  }

  return { style: cleanDecls.join("; "), ...(stashedBgUrl ? { stashedBgUrl } : {}), hadRemoteUrl };
}

function splitCssDeclarations(block: string): string[] {
  const result: string[] = [];
  let depth = 0;
  let quote = "";
  let start = 0;
  for (let i = 0; i < block.length; i += 1) {
    const ch = block[i]!;
    if (quote) {
      if (ch === "\\" && i + 1 < block.length) {
        i += 1;
      } else if (ch === quote) {
        quote = "";
      }
      continue;
    }
    if (ch === "'" || ch === '"') quote = ch;
    else if (ch === "(") depth += 1;
    else if (ch === ")" && depth > 0) depth -= 1;
    else if (ch === ";" && depth === 0) {
      result.push(block.slice(start, i));
      start = i + 1;
    }
  }
  result.push(block.slice(start));
  return result;
}

function scopeSelectorList(rawSelector: string, scopePrefix = ".ee-mail-root"): string {
  const parts = rawSelector.split(",").map((s) => s.trim()).filter(Boolean);
  const scoped: string[] = [];
  for (const part of parts) {
    if (/[{}@;<>\\]/.test(part) || part.length > 160) continue;
    const normalized = part.replace(/\b(?:html|body|:root)\b/gi, scopePrefix);
    if (normalized.includes(scopePrefix)) {
      scoped.push(normalized);
    } else {
      scoped.push(`${scopePrefix} ${normalized}`);
    }
  }
  return scoped.join(", ");
}

function parseColorSchemeMediaHead(mediaQuery: string): { scheme?: "dark" | "light"; remainingMedia: string; valid: boolean } {
  const trimmed = mediaQuery.trim();
  if (!trimmed) return { remainingMedia: "", valid: false };
  let negated = false;
  let body = trimmed;
  if (/^not\s+/i.test(body)) {
    negated = true;
    body = body.slice(4).trim();
  }
  const clauses = body.split(/\band\b/i).map((c) => c.trim()).filter(Boolean);
  let scheme: "dark" | "light" | undefined;
  const kept: string[] = [];
  for (const clause of clauses) {
    const m = PREFERS_SCHEME_CLAUSE_RE.exec(clause);
    if (m?.[1]) {
      let detected = m[1].toLowerCase() as "dark" | "light";
      if (negated && clauses.length === 1) {
        detected = detected === "dark" ? "light" : "dark";
        negated = false;
      } else if (negated) {
        return { remainingMedia: "", valid: false };
      }
      scheme = detected;
    } else if (!/^(?:all|only\s+all|screen|only\s+screen)$/i.test(clause)) {
      kept.push(clause);
    }
  }
  return { ...(scheme ? { scheme } : {}), remainingMedia: kept.join(" and "), valid: true };
}

export function sanitizeMailStylesheet(rawCss: string, allowRemoteUrls = false): SanitizedCssResult {
  const stripped = rawCss.replace(CSS_COMMENT_RE, " ").replace(/<!--|-->/g, " ");
  let hadRemoteUrl = false;
  const outputRules: string[] = [];

  let index = 0;
  while (index < stripped.length && outputRules.length < 400) {
    while (index < stripped.length && /\s/.test(stripped[index]!)) index += 1;
    if (index >= stripped.length) break;

    if (stripped[index] === "@") {
      const semiIdx = stripped.indexOf(";", index);
      const braceIdx = stripped.indexOf("{", index);
      if (semiIdx !== -1 && (braceIdx === -1 || semiIdx < braceIdx)) {
        index = semiIdx + 1;
        continue;
      }
      if (braceIdx === -1) break;
      const head = stripped.slice(index, braceIdx).trim();
      const closeIdx = findMatchingBrace(stripped, braceIdx);
      if (closeIdx === -1) break;
      const inner = stripped.slice(braceIdx + 1, closeIdx);
      index = closeIdx + 1;

      if (/^@media\b/i.test(head)) {
        const mqText = head.slice(6).trim();
        if (/prefers-color-scheme/i.test(mqText)) {
          const parsed = parseColorSchemeMediaHead(mqText);
          if (!parsed.valid) continue;
          const scope = parsed.scheme === "dark"
            ? '.ee-mail-root[data-ee-reader-scheme="adaptive-dark"]'
            : parsed.scheme === "light"
              ? '.ee-mail-root[data-ee-reader-scheme="paper-light"]'
              : ".ee-mail-root";
          const innerSanitized = sanitizeRuleSequence(inner, scope, allowRemoteUrls);
          if (innerSanitized.hadRemoteUrl) hadRemoteUrl = true;
          if (innerSanitized.css) {
            outputRules.push(parsed.remainingMedia ? `@media ${parsed.remainingMedia} {\n${innerSanitized.css}\n}` : innerSanitized.css);
          }
        } else if (!/[{};<>]/.test(mqText)) {
          const innerSanitized = sanitizeRuleSequence(inner, ".ee-mail-root", allowRemoteUrls);
          if (innerSanitized.hadRemoteUrl) hadRemoteUrl = true;
          if (innerSanitized.css) outputRules.push(`@media ${mqText} {\n${innerSanitized.css}\n}`);
        }
      }
      continue;
    }

    const braceIdx = stripped.indexOf("{", index);
    if (braceIdx === -1) break;
    const selector = stripped.slice(index, braceIdx).trim();
    const closeIdx = findMatchingBrace(stripped, braceIdx);
    if (closeIdx === -1) break;
    const body = stripped.slice(braceIdx + 1, closeIdx);
    index = closeIdx + 1;

    const scopedSel = scopeSelectorList(selector, ".ee-mail-root");
    if (!scopedSel) continue;
    const decls = sanitizeInlineStyleDeclarations(body, allowRemoteUrls);
    if (decls.hadRemoteUrl) hadRemoteUrl = true;
    if (decls.style) outputRules.push(`${scopedSel} { ${decls.style}; }`);
  }

  return { css: outputRules.join("\n"), hadRemoteUrl };
}

function sanitizeRuleSequence(raw: string, scopePrefix: string, allowRemoteUrls: boolean): SanitizedCssResult {
  let hadRemoteUrl = false;
  const rules: string[] = [];
  let index = 0;
  while (index < raw.length && rules.length < 200) {
    const braceIdx = raw.indexOf("{", index);
    if (braceIdx === -1) break;
    const selector = raw.slice(index, braceIdx).trim();
    const closeIdx = findMatchingBrace(raw, braceIdx);
    if (closeIdx === -1) break;
    const body = raw.slice(braceIdx + 1, closeIdx);
    index = closeIdx + 1;
    if (selector.startsWith("@")) continue;
    const scopedSel = scopeSelectorList(selector, scopePrefix);
    if (!scopedSel) continue;
    const decls = sanitizeInlineStyleDeclarations(body, allowRemoteUrls);
    if (decls.hadRemoteUrl) hadRemoteUrl = true;
    if (decls.style) rules.push(`${scopedSel} { ${decls.style}; }`);
  }
  return { css: rules.join("\n"), hadRemoteUrl };
}

function findMatchingBrace(source: string, openBraceIndex: number): number {
  let depth = 0;
  let quote = "";
  for (let i = openBraceIndex; i < source.length; i += 1) {
    const ch = source[i]!;
    if (quote) {
      if (ch === "\\" && i + 1 < source.length) i += 1;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === "'" || ch === '"') quote = ch;
    else if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

export function buildReaderBaseThemeCss(): string {
  // Uses natural comfortable studio palettes (warm editorial cream #F5F2EB, crisp #FFFFFF document sheet, and Neuro panel slate #0E1218, never pure #000000).
  return [
    "html { height: 100%; scrollbar-width: thin; }",
    'html[data-ee-reader-scheme="adaptive-dark"] { background-color: #0E1218; color-scheme: dark; scrollbar-color: rgba(247,248,239,0.22) transparent; }',
    'html[data-ee-reader-scheme="paper-light"] { background-color: #F5F2EB; color-scheme: light; scrollbar-color: rgba(31,35,40,0.24) transparent; }',
    'html[data-ee-reader-scheme="document-light"] { background-color: #FFFFFF; color-scheme: light; scrollbar-color: rgba(31,35,40,0.24) transparent; }',
    "html::-webkit-scrollbar { width: 8px; height: 8px; }",
    "html::-webkit-scrollbar-track { background: transparent; }",
    'html[data-ee-reader-scheme="adaptive-dark"]::-webkit-scrollbar-thumb { background: rgba(247,248,239,0.20); border-radius: 4px; }',
    'html[data-ee-reader-scheme="paper-light"]::-webkit-scrollbar-thumb, html[data-ee-reader-scheme="document-light"]::-webkit-scrollbar-thumb { background: rgba(31,35,40,0.22); border-radius: 4px; }',
    "html, body { margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif; line-height: 1.65; }",
    "body { min-height: 100%; box-sizing: border-box; }",
    ".ee-mail-root { min-height: 100%; padding: 20px clamp(16px, 3vw, 32px); overflow-wrap: break-word; word-break: break-word; box-sizing: border-box; }",
    ':where(.ee-mail-root[data-ee-reader-scheme="adaptive-dark"]) { background-color: #0E1218; color: #E8ECEF; color-scheme: dark; }',
    ':where(.ee-mail-root[data-ee-reader-scheme="adaptive-dark"] a) { color: #58A6FF; }',
    ':where(.ee-mail-root[data-ee-reader-scheme="paper-light"]) { background-color: #F5F2EB; color: #1F2328; color-scheme: light; }',
    ':where(.ee-mail-root[data-ee-reader-scheme="paper-light"] a) { color: #0969DA; }',
    ':where(.ee-mail-root[data-ee-reader-scheme="document-light"]) { background-color: #FFFFFF; color: #1F2328; color-scheme: light; }',
    ':where(.ee-mail-root[data-ee-reader-scheme="document-light"] a) { color: #0969DA; }',
    // Defensive contrast guard: light surfaces inside adaptive-dark never inherit light text.
    '.ee-mail-root[data-ee-reader-scheme="adaptive-dark"] :where([data-ee-surface="light"], [bgcolor="#fff" i], [bgcolor="#ffffff" i], [bgcolor="white" i], [bgcolor="#fafafa" i], [bgcolor="#f8f9fa" i], [bgcolor="#f5f5f5" i], [bgcolor="#f4f4f4" i], [bgcolor="#f2f2f2" i], [bgcolor="#eeeeee" i], [bgcolor="#eee" i]) { color: #1F2328; }',
    '.ee-mail-root[data-ee-reader-scheme="adaptive-dark"] :where([data-ee-surface="light"], [bgcolor="#fff" i], [bgcolor="#ffffff" i], [bgcolor="white" i], [bgcolor="#fafafa" i], [bgcolor="#f8f9fa" i], [bgcolor="#f5f5f5" i]) a { color: #0969DA; }',
    // Center standalone fixed-width email cards while keeping full-width & explicit margins intact.
    ':where(.ee-mail-root > table, .ee-mail-root > div > table, .ee-mail-root > center > table, .ee-mail-root > table > tbody > tr > td:only-child > table, .ee-mail-root > table > tr > td:only-child > table, .ee-mail-root tr[align="center"] > td > table, .ee-mail-root td[align="center"] > table, .ee-mail-root div[align="center"] > table) { margin-left: auto; margin-right: auto; }',
    ':where(.ee-mail-root > div[style*="max-width"], .ee-mail-root > div[style*="width:"], .ee-mail-root > table > tbody > tr > td:only-child > div[style*="max-width"]) { margin-left: auto; margin-right: auto; }',
    ":where(.ee-mail-root img) { max-width: 100%; height: auto; }",
    // Preserve intrinsic word widths in auto-layout columns, except for long URLs and code.
    ":where(.ee-mail-root table) { max-width: 100%; word-break: normal; }",
    ":where(.ee-mail-root table a, .ee-mail-root table code) { overflow-wrap: anywhere; }",
    ":where(.ee-mail-root pre, .ee-mail-root code) { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }",
    ":where(.ee-mail-root pre) { overflow-x: auto; padding: 10px 12px; border-radius: 6px; background: rgba(127,138,154,0.12); }",
    ":where(.ee-mail-root blockquote) { margin: 8px 0; padding-left: 12px; border-left: 3px solid rgba(127,138,154,0.45); }",
    ".ee-bilingual-translation { display: block; margin-top: 4px; padding: 4px 8px; border-left: 2px solid #38BDF8; opacity: 0.92; font-size: 0.95em; }",
    "img[data-ee-remote-src]:not([src]), img[data-ee-cid-missing]:not([src]) { display: inline-block; min-width: 24px; min-height: 18px; border: 1px dashed rgba(127,138,154,0.45); border-radius: 4px; padding: 2px 6px; font-size: 12px; }",
    "img[data-ee-tracking-blocked]:not([src]) { display: none; }",
  ].join("\n");
}
