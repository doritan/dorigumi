export type TextMarks = {
  bold?: true;
  italic?: true;
  underline?: true;
  strike?: true;
  quote?: true;
  mask?: true;
  link?: string;
  color?: string;
  size?: number;
};

export type BBCodeNode =
  | { type: "text"; text: string; marks: TextMarks }
  | { type: "image"; src: string }
  | { type: "smile"; code: string };

export const smilePattern = /\((bgm\d+)\)/g;

type TagName = "b" | "i" | "u" | "s" | "quote" | "mask" | "img" | "photo" | "url" | "user" | "color" | "size";

export type OpenTag = {
  tag: TagName;
  attr?: string;
  start: number;
  end: number;
  raw: string;
};

function cloneMarks(marks: TextMarks): TextMarks {
  return { ...marks };
}

export function withMark(marks: TextMarks, tag: OpenTag): TextMarks {
  const next = cloneMarks(marks);

  switch (tag.tag) {
    case "b":
      next.bold = true;
      break;
    case "i":
      next.italic = true;
      break;
    case "u":
      next.underline = true;
      break;
    case "s":
      next.strike = true;
      break;
    case "quote":
      next.quote = true;
      break;
    case "mask":
      next.mask = true;
      break;
    case "url":
      if (tag.attr) {
        next.link = tag.attr;
      }
      break;
    case "user":
      if (tag.attr?.trim()) {
        next.link = `https://bangumi.tv/user/${encodeURIComponent(tag.attr.trim())}`;
      }
      break;
    case "color":
      if (tag.attr) {
        next.color = tag.attr;
      }
      break;
    case "size": {
      const rawSize = tag.attr?.trim() ?? "";
      const size = /^-?\d+$/.test(rawSize) ? Number.parseInt(rawSize, 10) : Number.NaN;

      if (Number.isFinite(size)) {
        next.size = Math.min(22, Math.max(10, size));
      }
      break;
    }
    case "img":
    case "photo":
      break;
  }

  return next;
}

export function parseInlineText(text: string, marks: TextMarks = {}): BBCodeNode[] {
  const nodes: BBCodeNode[] = [];
  let cursor = 0;

  smilePattern.lastIndex = 0;
  for (const match of text.matchAll(smilePattern)) {
    const index = match.index ?? 0;

    if (index > cursor) {
      nodes.push({ type: "text", text: text.slice(cursor, index), marks: cloneMarks(marks) });
    }

    nodes.push({ type: "smile", code: match[1] });
    cursor = index + match[0].length;
  }

  if (cursor < text.length) {
    nodes.push({ type: "text", text: text.slice(cursor), marks: cloneMarks(marks) });
  }

  return nodes;
}

export function parseBBCode(bbcode: string, marks: TextMarks = {}): BBCodeNode[] {
  const nodes: BBCodeNode[] = [];
  let cursor = 0;

  while (cursor < bbcode.length) {
    const openTag = findNextOpenTag(bbcode, cursor);

    if (!openTag) {
      nodes.push(...parseInlineText(bbcode.slice(cursor), marks));
      break;
    }

    if (openTag.start > cursor) {
      nodes.push(...parseInlineText(bbcode.slice(cursor, openTag.start), marks));
    }

    const closeTag = findMatchingCloseTag(bbcode, openTag);

    if (!closeTag) {
      nodes.push({ type: "text", text: bbcode.slice(openTag.start), marks: cloneMarks(marks) });
      break;
    }

    const inner = bbcode.slice(openTag.end, closeTag.start);

    if (openTag.tag === "img" || openTag.tag === "photo") {
      const src = inner.trim();

      if (isHttpUrl(src)) {
        nodes.push({ type: "image", src });
      } else {
        nodes.push({ type: "text", text: bbcode.slice(openTag.start, closeTag.end), marks: cloneMarks(marks) });
      }
    } else {
      const tagWithImplicitLink =
        openTag.tag === "url" && !openTag.attr ? { ...openTag, attr: inner.trim() } : openTag;
      nodes.push(...parseBBCode(inner, withMark(marks, tagWithImplicitLink)));
    }

    cursor = closeTag.end;
  }

  return nodes;
}

export function findNextOpenTag(bbcode: string, fromIndex = 0): OpenTag | null {
  const pattern = /\[(b|i|u|s|quote|mask|img|photo|url|user|color|size)(?:=([^\]]+))?\]/gi;
  pattern.lastIndex = fromIndex;
  const match = pattern.exec(bbcode);

  if (!match) {
    return null;
  }

  return {
    tag: match[1].toLowerCase() as TagName,
    attr: match[2],
    start: match.index,
    end: match.index + match[0].length,
    raw: match[0]
  };
}

function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

export function findMatchingCloseTag(
  bbcode: string,
  openTag: OpenTag
): { start: number; end: number } | null {
  const pattern = new RegExp(`\\[(\\/?)${openTag.tag}(?:=[^\\]]+)?\\]`, "gi");
  pattern.lastIndex = openTag.end;
  let depth = 1;

  for (let match = pattern.exec(bbcode); match; match = pattern.exec(bbcode)) {
    if (match[1]) {
      depth -= 1;
    } else {
      depth += 1;
    }

    if (depth === 0) {
      return {
        start: match.index,
        end: match.index + match[0].length
      };
    }
  }

  return null;
}
