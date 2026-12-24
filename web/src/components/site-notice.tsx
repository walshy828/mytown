"use client";
import Link from "next/link";
import { useState } from "react";
import { Info, X } from "lucide-react";
import { SITE } from "@/lib/site";

/**
 * Home's disclaimer box: shown until the reader closes it, then not again for 90 days (cookie `noticed`). The server sets
 * the cookie (app/api/notice): Safari drops cookies set by page scripts after 7 days. Home leaves the box out when the
 * cookie is there (`noticeClosed`, lib/view.ts), so it never flashes. The header line and footer say it on every visit.
 */
export function SiteNotice() {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  const close = () => {
    setOpen(false);
    fetch("/api/notice", { method: "POST", keepalive: true }).catch(() => {});   // not saved: it shows again next time
  };
  return (
    <aside aria-label="About this site" className="relative mt-2 flex gap-2 rounded-lg border border-stone-300 bg-white py-1 pl-3 pr-3 text-[13px] sm:pr-12 leading-snug text-stone-700">
      <Info size={16} aria-hidden className="mt-1.5 shrink-0 text-[var(--brand)]" />
      <p className="flex-1 py-1">
        <span aria-hidden className="float-right h-9 w-8 sm:hidden" />
        <strong className="font-semibold text-stone-900">{SITE.notTheTown}</strong> This site uses AI to read public records (agendas, documents and
        meeting videos) and connect them into the story of what the town is working on. AI makes mistakes, so check the linked source.{" "}
        <Link href={SITE.how} className="whitespace-nowrap text-[var(--brand)] underline">How this site works</Link>
      </p>
      <button type="button" onClick={close} aria-label="Close this notice"
        className="absolute right-0 top-0 inline-flex h-11 w-11 items-center justify-center rounded-md text-stone-500 hover:bg-stone-100 hover:text-stone-800">
        <X size={18} aria-hidden />
      </button>
    </aside>
  );
}
