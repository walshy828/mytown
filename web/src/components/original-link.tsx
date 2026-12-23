"use client";

import { useState } from "react";
import { Modal } from "@/components/modal";
import { Icon } from "@/components/visual";

/**
 * Opens the original in a window beside this one, so the passage here and the real page can be compared. The school
 * sites refuse to load inside another page (X-Frame-Options), so a frame in a popover would be blank. `noopener` is
 * needed: without it the browser ignores the jump to the words. Wide screens only; a phone has no "beside".
 */
export function SideWindow({ href, className = "" }: { href: string; className?: string }) {
  const open = () => {
    const w = Math.min(760, Math.round(screen.availWidth * 0.5));
    const left = Math.max(0, screen.availWidth - w);
    window.open(href, "_blank", `popup,noopener,noreferrer,width=${w},height=${screen.availHeight},left=${left},top=0`);
  };
  return <button type="button" onClick={open} className={className}><Icon name="Maximize2" size={15} />Open in a side window</button>;
}

/** The printed page as a picture; opens large over the page, at reading size on demand. */
export function PagePicture({ src, alt, title, original, originalLabel, note }: {
  src: string; alt: string; title: string; original: string; originalLabel: string; note?: string;
}) {
  const [open, setOpen] = useState(false);
  const [big, setBig] = useState(false);
  const btn = "inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm hover:bg-stone-100";
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`Enlarge: ${alt}`} className="group relative block w-full cursor-zoom-in">
        {/* eslint-disable-next-line @next/next/no-img-element -- page pictures from the worker, served as-is */}
        <img src={src} alt={alt} className="h-auto w-full rounded-lg border border-stone-200 bg-white shadow-sm" />
        <span className="absolute right-2 top-2 inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white/95 px-2.5 py-1 text-xs font-medium text-stone-800 shadow-sm group-hover:border-[var(--brand)] group-hover:text-[var(--brand)]">
          <Icon name="Maximize2" size={13} />Enlarge
        </span>
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={title} subtitle={note} size="xl"
        footer={
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setBig(!big)} aria-pressed={big} className={btn}>
              <Icon name={big ? "Minimize2" : "Maximize2"} size={15} />{big ? "Fit to window" : "Zoom in"}
            </button>
            <a href={original} target="_blank" rel="noreferrer" className={btn}><Icon name="ExternalLink" size={15} />{originalLabel}</a>
          </div>
        }>
        <div className="overflow-x-auto">
          {/* eslint-disable-next-line @next/next/no-img-element -- as above */}
          <img src={src} alt={alt} className={big ? "h-auto w-[170%] max-w-none" : "mx-auto h-auto max-h-[70vh] w-auto max-w-full"} />
        </div>
      </Modal>
    </>
  );
}
