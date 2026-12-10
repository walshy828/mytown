"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";

/**
 * A modal on the native <dialog>: focus is trapped, Esc and a click on the backdrop close it.
 * `scrollKey` puts the body back at the top when the content changes (stepping to the next item).
 */
export function Modal({ open, onClose, title, subtitle, children, footer, size = "lg", scrollKey, dim, tone = "bg-stone-50", head }: {
  open: boolean; onClose: () => void; title?: React.ReactNode; subtitle?: React.ReactNode; children: React.ReactNode;
  footer?: React.ReactNode; size?: "md" | "lg" | "xl"; scrollKey?: string | number; dim?: boolean;
  /** Tailwind classes for the header band, so each workflow has its own color. */
  tone?: string; head?: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
    document.body.style.overflow = open ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [open]);
  useEffect(() => { body.current?.scrollTo({ top: 0 }); }, [scrollKey]);
  const width = size === "xl" ? "max-w-6xl" : size === "lg" ? "max-w-4xl" : "max-w-xl";
  return (
    <dialog ref={ref}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onMouseDown={(e) => { if (e.target === ref.current) onClose(); }}
      className={`m-auto max-h-[92vh] w-[calc(100vw-1.5rem)] ${width} flex-col overflow-hidden rounded-xl border border-stone-300 bg-white p-0 shadow-2xl open:flex backdrop:bg-stone-900/50`}>
      {open && (
        <>
          <header className={`flex shrink-0 items-start justify-between gap-4 border-b border-stone-200 px-5 py-3 ${tone}`}>
            <div className="min-w-0 flex-1 space-y-1">
              {head}
              {title && <h2 className="text-lg font-semibold leading-snug">{title}</h2>}
              {subtitle && <div className="text-xs text-stone-500">{subtitle}</div>}
            </div>
            <button type="button" onClick={onClose} aria-label="Close" title="Close (Esc)"
              className="shrink-0 rounded-md border border-stone-300 bg-white px-2.5 py-1 text-sm hover:bg-stone-50">✕ Close</button>
          </header>
          <div ref={body} className={`min-h-0 flex-1 overflow-y-auto px-5 py-4 transition-opacity ${dim ? "opacity-50" : ""}`}>{children}</div>
          {footer && <footer className="shrink-0 border-t border-stone-200 bg-stone-50 px-5 py-3">{footer}</footer>}
        </>
      )}
    </dialog>
  );
}

const typing = (t: EventTarget | null) => t instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName);

/**
 * A modal whose open state lives in the URL (?review=12): it can be linked, survives a reload, and stepping
 * to the previous or next item is just a navigation. ← and → step when no field has focus.
 */
export function RouteModal({ closeHref, prevHref, nextHref, scrollKey, ...rest }: {
  closeHref: string; prevHref?: string | null; nextHref?: string | null; scrollKey?: string | number;
  title?: React.ReactNode; subtitle?: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode; head?: React.ReactNode; tone?: string;
  size?: "md" | "lg" | "xl";
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = (href: string) => start(() => router.push(href, { scroll: false }));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowRight" && nextHref) { e.preventDefault(); go(nextHref); }
      if (e.key === "ArrowLeft" && prevHref) { e.preventDefault(); go(prevHref); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prevHref, nextHref]);
  return <Modal open onClose={() => go(closeHref)} scrollKey={scrollKey ?? closeHref} dim={pending} size="xl" {...rest} />;
}
