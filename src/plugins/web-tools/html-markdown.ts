import { Parser } from "htmlparser2";
import TurndownService from "turndown";

let sharedTurndown: TurndownService | undefined;

function getTurndown(): TurndownService {
  if (!sharedTurndown) {
    sharedTurndown = new TurndownService({
      headingStyle: "atx",
      codeBlockStyle: "fenced",
      bulletListMarker: "-",
    });
    sharedTurndown.remove(["script", "style"]);
  }
  return sharedTurndown;
}

/**
 * Convert an HTML document to GitHub-flavored Markdown.
 * Removes script and style content, keeps links as [text](href),
 * and preserves headings, lists, and code blocks.
 * Returns an empty string for empty or whitespace-only input.
 */
export function convertHtmlToMarkdown(html: string): string {
  if (!html || html.trim() === "") {
    return "";
  }
  return getTurndown().turndown(html).trim();
}

/**
 * Extract visible text from an HTML document.
 * Removes script and style content, decodes entities, and collapses whitespace runs.
 * Returns an empty string for empty or whitespace-only input.
 */
export function convertHtmlToText(html: string): string {
  if (!html || html.trim() === "") {
    return "";
  }
  let text = "";
  let skipDepth = 0;
  const parser = new Parser(
    {
      onopentag(name) {
        if (name === "script" || name === "style") {
          skipDepth += 1;
        }
      },
      ontext(data) {
        if (skipDepth === 0) {
          text += data;
        }
      },
      onclosetag(name) {
        if (name === "script" || name === "style") {
          skipDepth = Math.max(0, skipDepth - 1);
        }
      },
    },
    { decodeEntities: true },
  );
  parser.write(html);
  parser.end();
  return text.replace(/\s+/g, " ").trim();
}
