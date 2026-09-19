import { useId, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

export function SubjectSummary({ summary }: { summary: string }) {
  const id = useId();
  const textRef = useRef<HTMLParagraphElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);

  useLayoutEffect(() => {
    const text = textRef.current;
    if (!text) return;

    function measure() {
      const style = getComputedStyle(text!);
      const collapsedHeight = parseFloat(style.lineHeight) * Number(style.getPropertyValue("--summary-lines"));
      setOverflows(text!.scrollHeight > collapsedHeight + 1);
    }

    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(text);
    return () => observer.disconnect();
  }, [summary]);

  function toggle() {
    setExpanded(!expanded);
    if (expanded) {
      requestAnimationFrame(() => buttonRef.current?.scrollIntoView({ block: "nearest" }));
    }
  }

  return (
    <div className="subject-summary">
      <p id={id} ref={textRef} className={`summary${expanded ? "" : " summary-collapsed"}`}>
        {summary}
      </p>
      {overflows ? (
        <button
          ref={buttonRef}
          type="button"
          className="summary-toggle"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={toggle}
        >
          <span>{expanded ? "收起简介" : "展开简介"}</span>
          <ChevronDown size={16} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
