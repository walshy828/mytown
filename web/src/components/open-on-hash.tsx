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
    // On a fresh load the target can still be hidden (streamed in, not revealed yet) or move as the page above it
    // settles: keep checking until it sits still near the top, unless the reader has already moved.
    let moved = false, still = 0, tries = 0;
    const move = () => { moved = true; };
    const settle = setInterval(() => {
      const el = location.hash ? document.getElementById(decodeURIComponent(location.hash.slice(1))) : null;
      if (!el || moved || still >= 3 || tries > 40) { clearInterval(settle); return; }
      const box = el.getBoundingClientRect();
      if (!box.height) return;
      tries++;
      const end = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      if (box.top >= 60 && (box.top <= 200 || end)) still++;
      else { still = 0; el.scrollIntoView({ block: "start" }); }
    }, 200);
    const inputs = ["wheel", "touchstart", "keydown", "pointerdown"] as const;
    inputs.forEach((e) => window.addEventListener(e, move, { once: true, passive: true }));
    window.addEventListener("hashchange", go);
    // The same link clicked again (its section folded in between) changes no hash, so no event comes.
    const again = (e: MouseEvent) => {
      const a = (e.target as Element).closest?.('a[href^="#"]');
      if (a && a.getAttribute("href") === location.hash) go();
    };
    document.addEventListener("click", again);
    return () => { clearInterval(settle); inputs.forEach((e) => window.removeEventListener(e, move)); window.removeEventListener("hashchange", go); document.removeEventListener("click", again); };
  }, []);
  return null;
}
