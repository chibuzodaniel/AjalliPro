"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";

/**
 * Long text that keeps its box the same size: cut to `lines` lines, with a
 * "View more" button that only appears when the text actually overflows.
 * Long unbroken words (links, numbers) wrap instead of widening the box.
 */
export default function ClampText({
  text,
  lines = 2,
  maxWidth,
  style,
}: {
  text: string;
  lines?: number;
  /** Stops a table column from growing to fit the text. */
  maxWidth?: number | string;
  style?: CSSProperties;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || expanded) return;
    const check = () => setOverflowing(el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1);
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [expanded, text, lines]);

  return (
    <div style={{ minWidth: 0, maxWidth, ...style }}>
      <div
        ref={ref}
        style={
          expanded
            ? { whiteSpace: "pre-wrap", overflowWrap: "anywhere" }
            : {
                display: "-webkit-box",
                WebkitLineClamp: lines,
                WebkitBoxOrient: "vertical",
                overflow: "hidden",
                overflowWrap: "anywhere",
              }
        }
      >
        {text}
      </div>
      {(overflowing || expanded) && (
        <button
          type="button"
          className="no-print"
          onClick={(e) => {
            // Safe inside links/rows that are clickable themselves.
            e.preventDefault();
            e.stopPropagation();
            setExpanded((v) => !v);
          }}
          style={{
            background: "none",
            border: "none",
            padding: 0,
            marginTop: 2,
            color: "var(--accent)",
            cursor: "pointer",
            font: "inherit",
            fontSize: 11.5,
          }}
        >
          {expanded ? "View less" : "View more"}
        </button>
      )}
    </div>
  );
}
