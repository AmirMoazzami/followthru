"use client";

import { useState } from "react";

const CLIP = 700;

/** An hour of talking is a lot to scroll past, so long text starts folded. */
export function LongText({ text }: { text: string }) {
  const [all, setAll] = useState(false);
  if (text.length <= CLIP * 1.3) return text;
  return (
    <>
      {all ? text : `${text.slice(0, CLIP).trimEnd()}…`}{" "}
      <button type="button" className="font-medium underline underline-offset-4" aria-expanded={all} onClick={() => setAll(!all)}>
        {all ? "Show less" : "Show all"}
      </button>
    </>
  );
}
