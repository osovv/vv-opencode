import type { OwnedToolAttachment } from "../../../lib/agent-tool-contract.js";
import { convertHtmlToMarkdown, convertHtmlToText } from "../html-markdown.js";
import {
  DEFAULT_MEDIA_MAX_BYTES,
  DEFAULT_TEXT_MAX_BYTES,
  requestBounded,
  WebHttpError,
  type FetchLike,
} from "../http.js";
import {
  mediaAttachmentFromBytes,
  sniffMediaMimeType,
  SUPPORTED_MEDIA_MIME_TYPES,
} from "../media-loader.js";
import { WebProviderError } from "./exa.js";

export type NativeFetchOutcome =
  | {
      kind: "text";
      content: string;
      contentType: string;
      finalUrl: string;
      status: number;
    }
  | {
      kind: "media";
      attachment: OwnedToolAttachment;
      finalUrl: string;
      status: number;
    };

const STRUCTURED_TEXT_TYPES = new Set([
  "application/json",
  "application/xml",
  "text/xml",
  "application/javascript",
  "text/javascript",
]);

function normalizeContentType(declared?: string): string | undefined {
  if (!declared) {
    return undefined;
  }
  const mime = declared.split(";")[0]?.trim().toLowerCase();
  return mime || undefined;
}

function isSupportedMediaMime(mime: string): boolean {
  return (SUPPORTED_MEDIA_MIME_TYPES as readonly string[]).includes(mime);
}

function isTextLike(mime: string | undefined): boolean {
  if (!mime) {
    return true;
  }
  if (mime.startsWith("text/")) {
    return true;
  }
  if (STRUCTURED_TEXT_TYPES.has(mime)) {
    return true;
  }
  return mime.endsWith("+json") || mime.endsWith("+xml");
}

function looksLikeHtml(mime: string | undefined, text: string): boolean {
  if (mime === "text/html" || mime === "application/xhtml+xml") {
    return true;
  }
  if (!mime || mime === "application/octet-stream") {
    return /<\s*(html|body|div|p|h[1-6]|table)\b/i.test(text.slice(0, 2000));
  }
  return false;
}

export async function fetchNative(
  input: {
    url: string;
    format: "markdown" | "text" | "html";
    abort: AbortSignal;
    timeoutMs: number;
    authorizeRedirect: (url: string, signal: AbortSignal) => Promise<void>;
    maxBytes?: number;
  },
  fetchImpl?: FetchLike,
): Promise<NativeFetchOutcome> {
  const downloadCap = input.maxBytes ?? DEFAULT_MEDIA_MAX_BYTES;
  const response = await requestBounded(
    {
      url: input.url,
      timeoutMs: input.timeoutMs,
      maxBytes: downloadCap,
      abort: input.abort,
      authorizeRedirect: input.authorizeRedirect,
    },
    fetchImpl,
  );

  const declared = normalizeContentType(response.headers.get("content-type") ?? undefined);
  const sniffed = sniffMediaMimeType(response.bytes);

  if (sniffed || (declared && isSupportedMediaMime(declared))) {
    const attachment = mediaAttachmentFromBytes(response.bytes, {
      url: response.finalUrl,
      declaredContentType: declared,
      maxBytes: downloadCap,
    });
    return { kind: "media", attachment, finalUrl: response.finalUrl, status: response.status };
  }

  if (isTextLike(declared)) {
    const textCap = input.maxBytes ?? DEFAULT_TEXT_MAX_BYTES;
    if (response.bytes.byteLength > textCap) {
      throw new WebHttpError("OVERSIZED", `text response exceeded ${textCap} bytes`);
    }
    const text = new TextDecoder().decode(response.bytes);
    const content = looksLikeHtml(declared, text)
      ? input.format === "markdown"
        ? convertHtmlToMarkdown(text)
        : input.format === "text"
          ? convertHtmlToText(text)
          : text
      : text;
    return {
      kind: "text",
      content,
      contentType: declared ?? "text/plain",
      finalUrl: response.finalUrl,
      status: response.status,
    };
  }

  throw new WebProviderError(
    "native",
    "UNSUPPORTED",
    `unsupported content type: ${declared ?? "unknown"}`,
  );
}
