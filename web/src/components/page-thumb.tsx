"use client";
/**
 * Page 1 of a document as a small picture beside its title. The picture comes from the same route the reader uses
 * (`/api/page-image`); where we hold none (no kept PDF, no page image) it renders nothing, so the row looks as before.
 */
import { useEffect, useRef, useState } from "react";

export function PageThumb({ doc, title, className = "" }: { doc: number; title: string; className?: string }) {
  const [ok, setOk] = useState(true);
  const ref = useRef<HTMLImageElement>(null);
  // A picture that failed before this component hydrated never fires onError here, so look at it once on mount.
  useEffect(() => { const i = ref.current; if (i?.complete && i.naturalWidth === 0) setOk(false); }, []);
  if (!ok) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a few small, lazy, cached pictures; next/image would re-encode them
    <img ref={ref} src={`/api/page-image/${doc}/1`} alt={`First page of ${title}`} loading="lazy" decoding="async" width={56} height={72}
      onError={() => setOk(false)}
      className={`h-[72px] w-14 shrink-0 rounded border border-stone-200 bg-stone-50 object-cover object-top shadow-sm ${className}`} />
  );
}
