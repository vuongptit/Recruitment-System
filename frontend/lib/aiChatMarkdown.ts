export type MarkdownInlineToken =
  | { type: "text"; value: string }
  | { type: "bold"; value: string }
  | { type: "italic"; value: string }
  | { type: "code"; value: string };

export type MarkdownBlock =
  | { type: "heading"; level: 1 | 2 | 3; tokens: MarkdownInlineToken[] }
  | { type: "paragraph"; lines: MarkdownInlineToken[][] }
  | { type: "ul"; items: MarkdownInlineToken[][] }
  | { type: "ol"; start: number; items: MarkdownInlineToken[][] };

const INLINE_PATTERN = /(\*\*[^*\n]+?\*\*|__[^_\n]+?__|`[^`\n]+?`|\*(?!\s)[^*\n]+?(?<!\s)\*)/g;

export function parseInlineMarkdown(text: string): MarkdownInlineToken[] {
  if (!text) return [];
  const tokens: MarkdownInlineToken[] = [];
  let lastIndex = 0;

  INLINE_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = INLINE_PATTERN.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: "text", value: text.slice(lastIndex, match.index) });
    }
    const raw = match[0];
    if ((raw.startsWith("**") && raw.endsWith("**")) || (raw.startsWith("__") && raw.endsWith("__"))) {
      tokens.push({ type: "bold", value: raw.slice(2, -2) });
    } else if (raw.startsWith("`") && raw.endsWith("`")) {
      tokens.push({ type: "code", value: raw.slice(1, -1) });
    } else if (raw.startsWith("*") && raw.endsWith("*")) {
      tokens.push({ type: "italic", value: raw.slice(1, -1) });
    } else {
      tokens.push({ type: "text", value: raw });
    }
    lastIndex = match.index + raw.length;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: "text", value: text.slice(lastIndex) });
  }

  return tokens;
}

const HEADING_RE = /^(#{1,3})\s+(.+)$/;
const UL_RE = /^\s*(?:[-*•])\s+(.+)$/;
const OL_RE = /^\s*(\d+)\.\s+(.+)$/;

export function parseMarkdownBlocks(input: string): MarkdownBlock[] {
  const normalized = input.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const blocks: MarkdownBlock[] = [];

  let paragraphLines: MarkdownInlineToken[][] = [];
  let ulItems: MarkdownInlineToken[][] = [];
  let olItems: MarkdownInlineToken[][] = [];
  let olStart = 1;

  function flushParagraph() {
    if (paragraphLines.length > 0) {
      blocks.push({ type: "paragraph", lines: paragraphLines });
      paragraphLines = [];
    }
  }

  function flushUl() {
    if (ulItems.length > 0) {
      blocks.push({ type: "ul", items: ulItems });
      ulItems = [];
    }
  }

  function flushOl() {
    if (olItems.length > 0) {
      blocks.push({ type: "ol", start: olStart, items: olItems });
      olItems = [];
      olStart = 1;
    }
  }

  function flushAll() {
    flushParagraph();
    flushUl();
    flushOl();
  }

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushAll();
      continue;
    }

    const headingMatch = trimmed.match(HEADING_RE);
    if (headingMatch) {
      flushAll();
      const level = Math.min(3, headingMatch[1].length) as 1 | 2 | 3;
      blocks.push({
        type: "heading",
        level,
        tokens: parseInlineMarkdown(headingMatch[2].trim()),
      });
      continue;
    }

    const olMatch = rawLine.match(OL_RE);
    if (olMatch) {
      flushParagraph();
      flushUl();
      if (olItems.length === 0) {
        olStart = Number.parseInt(olMatch[1], 10) || 1;
      }
      olItems.push(parseInlineMarkdown(olMatch[2].trim()));
      continue;
    }

    const ulMatch = rawLine.match(UL_RE);
    if (ulMatch) {
      flushParagraph();
      flushOl();
      ulItems.push(parseInlineMarkdown(ulMatch[1].trim()));
      continue;
    }

    flushUl();
    flushOl();
    paragraphLines.push(parseInlineMarkdown(rawLine));
  }

  flushAll();
  return blocks;
}
