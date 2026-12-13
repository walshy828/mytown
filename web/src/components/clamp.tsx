"use client";
import { useState } from "react";

/** Long text clamped to a few lines on phones, with "Read more"; shown in full from md up. */
export function Clamp({ children, lines = 4, className = "" }: { children: React.ReactNode; lines?: 3 | 4 | 5; className?: string }) {
  const [open, setOpen] = useState(false);
  const clamp = { 3: "line-clamp-3", 4: "line-clamp-4", 5: "line-clamp-5" }[lines];
  return (
    <div className={className}>
      <div className={open ? "" : `${clamp} md:line-clamp-none`}>{children}</div>
      {!open && (
        <button type="button" onClick={() => setOpen(true)} className="mt-1 text-sm font-medium text-[var(--brand)] hover:underline md:hidden">
          Read more
        </button>
      )}
    </div>
  );
}
