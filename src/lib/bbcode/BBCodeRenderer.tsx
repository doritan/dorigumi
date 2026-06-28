import { useState, type CSSProperties, type ReactNode } from "react";
import { parseBBCode, type BBCodeNode, type TextMarks } from "./parse";

const namedColors = new Set([
  "black",
  "blue",
  "brown",
  "cyan",
  "gray",
  "green",
  "grey",
  "orange",
  "pink",
  "purple",
  "red",
  "white",
  "yellow"
]);

export function safeColor(color?: string): string | undefined {
  const value = color?.trim();

  if (!value) {
    return undefined;
  }

  if (/^#[0-9a-f]{3,8}$/i.test(value)) {
    return value;
  }

  if (namedColors.has(value.toLowerCase())) {
    return value;
  }

  if (/^rgba?\(\s*(?:25[0-5]|2[0-4]\d|1?\d?\d)\s*,\s*(?:25[0-5]|2[0-4]\d|1?\d?\d)\s*,\s*(?:25[0-5]|2[0-4]\d|1?\d?\d)\s*(?:,\s*(?:0|1|0?\.\d+)\s*)?\)$/i.test(value)) {
    return value;
  }

  if (/^hsla?\(\s*(?:360|3[0-5]\d|[12]?\d?\d)\s*,\s*(?:100|\d{1,2})%\s*,\s*(?:100|\d{1,2})%\s*(?:,\s*(?:0|1|0?\.\d+)\s*)?\)$/i.test(value)) {
    return value;
  }

  return undefined;
}

export function safeUrl(url?: string): string | undefined {
  const value = url?.trim();

  if (!value) {
    return undefined;
  }

  try {
    const parsed = new URL(value, window.location.origin);

    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return value;
    }
  } catch {
    return undefined;
  }

  return undefined;
}

export function smileUrl(code: string): string {
  return `https://lain.bgm.tv/pic/smiles/tv/${code.replace(/^bgm/, "")}.gif`;
}

export function classNameForMarks(marks: TextMarks): string | undefined {
  const classes = [
    marks.bold && "bb-bold",
    marks.italic && "bb-italic",
    marks.underline && "bb-underline",
    marks.strike && "bb-strike",
    marks.quote && "bb-quote",
    marks.mask && "bb-mask"
  ].filter(Boolean);

  return classes.length ? classes.join(" ") : undefined;
}

function styleForMarks(marks: TextMarks): CSSProperties | undefined {
  const color = safeColor(marks.color);
  const fontSize = marks.size ? `${marks.size}px` : undefined;

  return color || fontSize ? { color, fontSize } : undefined;
}

export function RenderNode({ node, index }: { node: BBCodeNode; index: number }): ReactNode {
  if (node.type === "image") {
    const src = safeUrl(node.src);

    return src ? <img alt="" className="bb-image" key={index} src={src} /> : node.src;
  }

  if (node.type === "smile") {
    return <img alt={`(${node.code})`} className="bb-smile" key={index} src={smileUrl(node.code)} />;
  }

  const className = classNameForMarks(node.marks);
  const style = styleForMarks(node.marks);

  if (node.marks.mask) {
    return <MaskedText className={className} key={index} marks={node.marks} style={style} text={node.text} />;
  }

  const text = <span className={className} style={style}>{node.text}</span>;
  const href = safeUrl(node.marks.link);

  if (!href) {
    return <span key={index}>{text}</span>;
  }

  return (
    <a href={href} key={index} rel="noreferrer noopener" target="_blank">
      {text}
    </a>
  );
}

export function BBCodeRenderer({ bbcode }: { bbcode: string }) {
  return <span className="bbcode">{parseBBCode(bbcode).map((node, index) => RenderNode({ node, index }))}</span>;
}

function MaskedText({
  className,
  marks,
  style,
  text
}: {
  className: string | undefined;
  marks: TextMarks;
  style: CSSProperties | undefined;
  text: string;
}) {
  const [revealed, setRevealed] = useState(false);

  if (revealed) {
    const revealedMarks = { ...marks };
    delete revealedMarks.mask;

    return (
      <span className={classNameForMarks(revealedMarks)} style={styleForMarks(revealedMarks)}>
        {text}
      </span>
    );
  }

  return (
    <button aria-label="点击显示" className={className} onClick={() => setRevealed(true)} style={style} title="点击显示" type="button">
      点击显示
    </button>
  );
}
