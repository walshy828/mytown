"use client";
import { useEffect } from "react";

/**
 * Jumping to #anchor inside a closed "Show more" (a <details>) should open it. Chrome does this on its own;
 * Safari doesn't, so open every <details> around the target and scroll to it.
 */
export function OpenOnHash() {
  useEffect(() => {
    const go = () => {
      const id = decodeURIComponent(location.hash.slice(1));
      const el = id ? document.getElementById(id) : null;
      if (!el) return;
      let closed = false;
      for (let d = el.closest("details"); d; d = d.parentElement?.closest("details") ?? null) {
        if (!d.open) { d.open = true; closed = true; }
      }
      // Also when the page streamed in after the browser's own jump (the target then sits far below).
      if (closed || Math.abs(el.getBoundingClientRect().top) > 160) el.scrollIntoView({ block: "start" });
      // A brief outline so the eye finds what it jumped to.
      el.style.outline = "2px solid var(--accent)"; el.style.outlineOffset = "4px"; el.style.borderRadius = "8px";
      setTimeout(() => { el.style.outline = ""; el.style.outlineOffset = ""; el.style.borderRadius = ""; }, 2000);
    };
    go();
    window.addEventListener("hashchange", go);
    return () => window.removeEventListener("hashchange", go);
  }, []);
  return null;
}
