"use client";

/**
 * The walkthrough (stops in lib/tour.ts, design in docs/tour-design.md). It lives in the root layout, so it stays up while
 * the pages change behind it. At each stop it opens the page, waits for the marked element, then four corner brackets fly
 * in, close a little too far, spring back and lock on; at that moment the element lights up and its name tag pops.
 * The move is "reticle-lock-on" from github.com/Vincentwei1021/video-shotcraft (fui-hud-moves), written here from its description.
 */
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/visual";
import { SITE } from "@/lib/site";
import { TOP_TOPIC, TOUR, TOUR_NEXT } from "@/lib/tour";

type At = number | "list" | "end";
const STARTED = "tour-started";

const PAD = 8, GAP = 20;
const FLY = 400, SETTLE = 200, OVERSHOOT = -9;   // ms, ms, px past the element's edge

const remember = () => { fetch("/api/tour", { method: "POST", keepalive: true }).catch(() => {}); };   // not saved: it is offered again
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** The first one on show: Next keeps the pages you left in the document, hidden, and phones and desktops mark different buttons. */
const findTarget = (name: string) =>
  [...document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)].find((e) => e.getClientRects().length > 0) ?? null;

/** What covers the page above `el`: the top bar, and the section menu that sticks to it when that comes before `el` (section-nav.tsx). */
function ceiling(el: Element) {
  const menu = [...document.querySelectorAll<HTMLElement>("[data-section-nav]")]
    .find((e) => e.getClientRects().length > 0 && e.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
  const bar = document.querySelector<HTMLElement>("body > header")?.offsetHeight ?? 0;
  return { stuck: bar + (menu?.offsetHeight ?? 0), now: Math.max(bar, menu?.getBoundingClientRect().bottom ?? 0) };
}

/** How far outside the element the brackets are, `t` ms after it was found: in fast, past the edge, back to it. */
function reach(t: number, from: number) {
  if (t < FLY) return from + (OVERSHOOT - from) * (1 - (1 - t / FLY) ** 3);
  const s = Math.min(1, (t - FLY) / SETTLE);
  return OVERSHOOT * (1 - s * s * (3 - 2 * s));
}

export function Tour() {
  const router = useRouter(), path = usePathname(), params = useSearchParams();
  const [at, setAt] = useState<At | null>(null);
  const [waiting, setWaiting] = useState(false);
  const card = useRef<HTMLDivElement>(null), hole = useRef<HTMLDivElement>(null), flash = useRef<HTMLDivElement>(null), tag = useRef<HTMLDivElement>(null);
  const corners = useRef<(HTMLSpanElement | null)[]>([]);
  const now = useRef<At | null>(null);                      // `at`, for code that runs after a wait
  const topic = useRef<Promise<string | null>>(null);       // today's first topic
  const want = useRef<{ path: string; there: boolean } | null>(null);   // the page this stop is on
  const moved = useRef(false), first = useRef(true), opener = useRef<Element | null>(null);

  const go = useCallback(async (n: At) => {
    now.current = n;
    want.current = null;
    setAt(n);
    if (typeof n !== "number") return;
    const page = async (i: number) => {
      const p = TOUR[i]?.page;
      if (p !== TOP_TOPIC) return p;
      const id = await topic.current;
      return id ? `/topics/${id}` : "/topics";
    };
    const href = (await page(n))!;
    if (now.current !== n) return;   // moved on while waiting
    want.current = { path: href, there: false };
    if (location.pathname + location.search !== href) {
      // One new entry in the browser's history for the whole tour, so Back afterwards leaves it in one step.
      if (moved.current) router.replace(href); else router.push(href);
      moved.current = true;
    } else want.current.there = true;
    const next = await page(n + 1);
    if (next && now.current === n) router.prefetch(next);
  }, [router]);

  const close = useCallback(() => {
    now.current = null;
    want.current = null;
    setAt(null);
  }, []);

  // Any link to /?tour=1 (the list of stops) or /?tour=go (the first stop) opens it.
  const asked = params.get("tour");
  useEffect(() => {
    if (!asked) return;
    history.replaceState(null, "", location.pathname);
    opener.current = document.activeElement;
    moved.current = false;
    first.current = true;
    topic.current = fetch("/api/tour").then((r) => r.json()).then((r) => r.topic as string | null).catch(() => null);
    remember();
    dispatchEvent(new Event(STARTED));
    void go(asked === "go" ? 0 : "list");
  }, [asked, go]);

  // The reader pressed the browser's Back during a stop: that ends the tour.
  useEffect(() => {
    const w = want.current;
    if (!w) return;
    if (path === w.path) w.there = true;
    else if (w.there) close();
  }, [path, close]);

  // While it runs, the page behind can be seen and scrolled but not used, and opening a topic isn't counted as reading it (view-beacon.tsx).
  const on = at !== null;
  useEffect(() => {
    if (!on) return;
    const behind = document.querySelectorAll<HTMLElement>("body > a, body > header, body > main, body > footer");
    behind.forEach((e) => { e.inert = true; });
    document.documentElement.dataset.touring = "";
    return () => {
      behind.forEach((e) => { e.inert = false; });
      delete document.documentElement.dataset.touring;
      const o = opener.current;
      if (o instanceof HTMLElement && o !== document.body && o.getClientRects().length) o.focus({ preventScroll: true });
    };
  }, [on]);

  useEffect(() => {
    if (at === null) return;
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape") { e.preventDefault(); close(); return; }
      if (typeof at !== "number") return;
      if (e.key === "ArrowRight") { e.preventDefault(); void go(at + 1 < TOUR.length ? at + 1 : "end"); }
      if (e.key === "ArrowLeft" && at > 0) { e.preventDefault(); void go(at - 1); }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [at, go, close]);

  // Focus stays on Next from stop to stop; the words are read out by aria-live.
  const kind = typeof at === "number" ? "stop" : at;
  useEffect(() => { if (kind) card.current?.querySelector<HTMLElement>("[data-main]")?.focus({ preventScroll: true }); }, [kind]);

  // One loop finds the element, scrolls to it, moves the brackets and keeps them on it while the page loads, scrolls or resizes.
  useEffect(() => {
    if (typeof at !== "number") return;
    const stop = TOUR[at], still = calm();
    let raf = 0, el: HTMLElement | null = null, found = 0, bitten = false, hands = false, from = 0;
    let place: { x: number; y: number; limit: number } | null = null, size = "";
    const touched = () => { hands = true; };
    addEventListener("wheel", touched, { passive: true });
    addEventListener("touchmove", touched, { passive: true });
    const show = (lit: boolean, bracket: boolean) => {
      if (hole.current) hole.current.dataset.lit = String(lit);
      corners.current.forEach((c) => { if (c) c.style.opacity = bracket ? "1" : "0"; });
      if (tag.current) tag.current.style.opacity = lit ? "1" : "0";
    };
    show(false, false);
    const slow = setTimeout(() => { if (!el) setWaiting(true); }, 350);

    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      const c = card.current, h = hole.current;
      if (!c || !h) return;
      const vw = document.documentElement.clientWidth, vh = innerHeight, phone = vw < 768;
      const W = c.offsetWidth, H = c.offsetHeight;
      const dock = { x: phone ? 8 : vw - W - 16, y: vh - H - (phone ? 8 : 16), limit: vh - H - 16 - GAP };
      const put = (p: { x: number; y: number }) => {
        const start = !("placed" in c.dataset);   // the first time it appears in place, after that it glides
        if (start) c.style.transition = "none";
        c.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`;
        if (start) { void c.offsetWidth; c.style.transition = ""; c.dataset.placed = ""; }
      };

      if (!el || !el.isConnected || !el.getClientRects().length) {
        el = want.current?.path === location.pathname ? findTarget(stop.target) : null;
        if (!el) { if (!("placed" in c.dataset) || phone) put(dock); return; }
        if (!found) { found = t; from = first.current ? Math.hypot(vw, vh) * 0.6 : 150; first.current = false; setWaiting(false); }
        place = null;
      }
      const bar = !!el.closest("header");
      let r = el.getBoundingClientRect(), roof = ceiling(el);
      const TOP = roof.stuck + 28;

      // Worked out again when the window, the card or the element's own place on the page changes (a late part of the page pushing it down).
      const key = [vw, vh, H, r.width, r.height, r.top + (bar ? 0 : scrollY)].map((v) => Math.round(v / 4)).join();
      if (!place || size !== key) {
        size = key;
        // Beside the element, else under or over it.
        const spot = () => {
          if (phone) return null;
          const y = clamp(r.top - PAD, roof.now + 16, Math.max(roof.now + 16, vh - H - 16)), x = clamp(r.left + r.width / 2 - W / 2, 16, vw - W - 16), limit = vh - 12;
          const right = r.right + PAD + GAP, left = r.left - PAD - GAP - W, under = r.bottom + PAD + GAP, over = r.top - PAD - GAP - H;
          if (!bar && right + W <= vw - 12) return { x: right, y, limit };
          if (!bar && left >= 12) return { x: left, y, limit };
          if (under + H <= vh - 8) return { x, y: under + (bar ? 12 : 0), limit };
          return over >= roof.now + 12 ? { x, y: over, limit } : null;
        };
        const seen = bar || (r.top >= roof.now + PAD && r.bottom <= vh - 16);
        place = seen ? spot() : null;
        if (!place) {   // bring the element to the top and try again; else the bottom corner, with the brackets kept above the card
          if (!bar && !hands) {
            scrollBy({ top: r.top - TOP, behavior: "instant" });
            r = el.getBoundingClientRect();
            roof = ceiling(el);
          }
          place = spot() ?? dock;
        }
        put(place);
      } else if (!bar && !hands && t - found < 1500 && r.top < roof.now) {   // Next's own scroll moved it
        scrollBy({ top: r.top - TOP, behavior: "instant" });
        r = el.getBoundingClientRect();
        roof = ceiling(el);
      }

      const lo = bar ? 3 : roof.now + 4;
      const box = { l: Math.max(4, r.left - PAD), t: clamp(r.top - (bar ? 3 : PAD), lo, place.limit), r: Math.min(vw - 4, r.right + PAD), b: clamp(r.bottom + (bar ? 3 : PAD), lo, place.limit) };
      const away = box.b - box.t < 24;   // scrolled off by the reader
      h.style.transform = `translate(${box.l}px, ${box.t}px)`;
      h.style.width = `${box.r - box.l}px`;
      h.style.height = `${box.b - box.t}px`;
      const d = still ? 0 : reach(t - found, from);
      [[box.l - d, box.t - d], [box.r + d, box.t - d], [box.r + d, box.b + d], [box.l - d, box.b + d]].forEach(([x, y], i) => {
        const k = corners.current[i];
        if (k) k.style.transform = `translate(${x}px, ${y}px) rotate(${i * 90}deg)`;
      });
      if (tag.current) tag.current.style.transform = `translate(${Math.min(box.l + 22, vw - tag.current.offsetWidth - 8)}px, ${bar ? box.b - 10 : box.t - 15}px)`;
      const bite = still || t - found >= FLY;
      show(bite && !away, !away);
      if (bite && !bitten) {
        bitten = true;
        if (!still) {
          flash.current?.animate([{ opacity: 0.55 }, { opacity: 0 }], { duration: 520, easing: "ease-out" });
          tag.current?.firstElementChild?.animate([{ transform: "scale(.5)" }, { transform: "scale(1.12)", offset: 0.6 }, { transform: "scale(1)" }], { duration: 280, easing: "ease-out" });
        }
      }
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(slow);
      setWaiting(false);
      removeEventListener("wheel", touched);
      removeEventListener("touchmove", touched);
    };
  }, [at]);

  if (at === null) return null;
  const stop = typeof at === "number" ? TOUR[at] : null;
  const n = typeof at === "number" ? at : 0;
  return (
    <div className="fixed inset-0 z-[60] pointer-events-none text-stone-900">
      {stop ? (
        <>
          <div ref={hole} data-lit="false" aria-hidden className="tour-hole absolute left-0 top-0 rounded-xl">
            <div ref={flash} className="h-full w-full rounded-xl bg-[#fff3cf] opacity-0" />
          </div>
          {[0, 1, 2, 3].map((i) => (
            <span key={i} aria-hidden ref={(e) => { corners.current[i] = e; }} className="absolute left-0 top-0 h-0 w-0 opacity-0">
              <span className="absolute -left-1 -top-1 h-8 w-8 rounded-tl-xl border-l-4 border-t-4 border-[var(--accent)] drop-shadow" />
            </span>
          ))}
          <div ref={tag} aria-hidden className="absolute left-0 top-0 w-max opacity-0">
            <span className="inline-flex origin-left items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--accent)] px-3 py-1 text-[13px] font-semibold leading-tight text-[var(--brand-ink)] shadow-md">
              <Icon name={stop.icon} size={14} />{stop.label}
            </span>
          </div>
        </>
      ) : <div aria-hidden className="tour-fade absolute inset-0 bg-[rgb(20_38_63/0.66)]" />}

      <div ref={card} key={stop ? "stop" : at} role="dialog" aria-modal="true" aria-labelledby="tour-title"
        className={`pointer-events-auto absolute max-h-[calc(100dvh-1rem)] overflow-y-auto rounded-2xl border border-stone-200 bg-white shadow-2xl ${stop
          ? "tour-card left-0 top-0 w-[calc(100vw-1rem)] md:w-96" : "tour-rise inset-x-2 top-1/2 mx-auto max-w-2xl -translate-y-1/2"}`}>
        {stop ? (
          <div className="px-4 pb-3 pt-2.5 md:px-5">
            <div className="flex items-center justify-between gap-2">
              <button type="button" onClick={() => void go("list")} className="-ml-2 inline-flex min-h-10 items-center gap-1 rounded-md px-2 text-[13px] font-medium text-stone-600 hover:bg-stone-100">
                Stop {n + 1} of {TOUR.length}<Icon name="ChevronDown" size={14} /><span className="sr-only">, see all stops</span>
              </button>
              <button type="button" onClick={close} className="-mr-2 inline-flex min-h-10 items-center gap-1 rounded-md px-2 text-[13px] font-medium text-stone-600 hover:bg-stone-100">
                End tour<Icon name="X" size={15} />
              </button>
            </div>
            <div aria-hidden className="flex gap-1">
              {TOUR.map((s, i) => <span key={s.target} className={`h-1 flex-1 rounded-full transition-colors duration-300 ${i <= n ? "bg-[var(--brand)]" : "bg-stone-200"}`} />)}
            </div>
            <div aria-live="polite" className="mt-3">
              <h2 id="tour-title" className="font-display text-xl font-semibold leading-snug text-[var(--brand-ink)]">{stop.title}</h2>
              <p className="mt-1 text-[15px] leading-relaxed text-stone-700">{stop.text}{stop.small && <span className="lg:hidden"> {stop.small}</span>}</p>
            </div>
            <p className="mt-2 flex items-center gap-1.5 text-[13px] text-stone-600">
              <Icon name={waiting ? "Hourglass" : "MapPin"} size={14} className="shrink-0 text-[var(--brand)]" />
              {waiting ? "Opening the page…" : <>Find it again: {stop.where}</>}
            </p>
            <div className="mt-3 flex items-center gap-2">
              {n > 0 && <button type="button" onClick={() => void go(n - 1)} className="min-h-11 rounded-lg border border-stone-300 px-4 text-[15px] font-medium text-stone-700 hover:bg-stone-50">Back</button>}
              <button type="button" data-main onClick={() => void go(n + 1 < TOUR.length ? n + 1 : "end")}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-[15px] font-semibold text-white hover:bg-[var(--brand-ink)]">
                {n + 1 < TOUR.length ? <>Next<span className="font-normal text-white/80 max-[359px]:hidden">{TOUR[n + 1].label}</span></> : "Finish"}<Icon name="ArrowRight" size={16} />
              </button>
            </div>
          </div>
        ) : at === "list" ? (
          <Panel title={`Welcome to ${SITE.name}`} onClose={close}
            line="A two-minute walk through the real pages. Start at the beginning, or go straight to a stop.">
            <ol className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {TOUR.map((s, i) => (
                <li key={s.target} className="tour-deal" style={{ animationDelay: `${120 + i * 35}ms` }}>
                  <button type="button" onClick={() => void go(i)} className="flex h-full min-h-12 w-full items-center gap-2.5 rounded-xl border border-stone-200 bg-white px-3 py-2 text-left text-sm font-medium leading-snug hover:border-[var(--brand)] hover:bg-stone-50">
                    <Icon name={s.icon} size={18} className="shrink-0 text-[var(--brand)]" />{s.label}
                  </button>
                </li>
              ))}
            </ol>
            <button type="button" data-main onClick={() => void go(0)}
              className="mt-4 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-[var(--brand)] px-5 font-semibold text-white hover:bg-[var(--brand-ink)]">
              Start the tour<Icon name="ArrowRight" size={17} />
            </button>
          </Panel>
        ) : (
          <Panel title="That's the tour. Where to first?" onClose={close}>
            <ul className="mt-4 grid gap-2 sm:grid-cols-2">
              {TOUR_NEXT.map((l, i) => (
                <li key={l.href} className="tour-deal" style={{ animationDelay: `${120 + i * 60}ms` }}>
                  <Link href={l.href} onClick={close} data-main={i === 0 ? "" : undefined} className="flex h-full items-center gap-3 rounded-xl border border-stone-200 px-4 py-3 hover:border-[var(--brand)] hover:bg-stone-50">
                    <Icon name={l.icon} size={22} className="shrink-0 text-[var(--brand)]" />
                    <span><span className="block font-semibold leading-snug">{l.label}</span><span className="block text-[13px] text-stone-600">{l.note}</span></span>
                  </Link>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-sm text-stone-600">To see this again, choose &ldquo;Take the tour&rdquo; in the menu or at the bottom of any page.</p>
          </Panel>
        )}
      </div>
    </div>
  );
}

function Panel({ title, line, onClose, children }: { title: string; line?: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="p-5 md:p-7">
      <div className="flex items-start justify-between gap-3">
        <h2 id="tour-title" className="font-display text-2xl font-semibold leading-tight text-[var(--brand-ink)]">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close the tour" className="-mr-2 -mt-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-stone-500 hover:bg-stone-100 hover:text-stone-800"><Icon name="X" size={18} /></button>
      </div>
      {line && <p className="mt-1.5 leading-relaxed text-stone-700">{line}</p>}
      {children}
    </div>
  );
}

/** Home's offer on a first visit: a small card in the corner that blocks nothing. Home leaves it out once it was answered (`tourSeen`, lib/view.ts). */
export function TourOffer() {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    const started = () => setOpen(false);
    addEventListener(STARTED, started);
    return () => removeEventListener(STARTED, started);
  }, []);
  if (!open) return null;
  return (
    <aside aria-label="Take a tour of the site" className="tour-offer fixed inset-x-2 bottom-2 z-20 rounded-2xl border border-stone-200 bg-white p-4 shadow-2xl sm:left-auto sm:right-4 sm:bottom-4 sm:w-[22rem]">
      <div className="flex items-start gap-3.5">
        <span aria-hidden className="relative mt-1 inline-flex h-10 w-10 shrink-0 items-center justify-center text-[var(--brand)]">
          <Icon name="MapPin" size={20} />
          <span className="tour-mini absolute inset-0">
            {["left-0 top-0 rounded-tl border-l-[3px] border-t-[3px]", "right-0 top-0 rounded-tr border-r-[3px] border-t-[3px]", "bottom-0 right-0 rounded-br border-b-[3px] border-r-[3px]", "bottom-0 left-0 rounded-bl border-b-[3px] border-l-[3px]"]
              .map((c) => <span key={c} className={`absolute h-3 w-3 border-[var(--accent)] ${c}`} />)}
          </span>
        </span>
        <div className="min-w-0">
          <p className="font-display text-lg font-semibold leading-snug text-[var(--brand-ink)]">New here?</p>
          <p className="text-[15px] leading-snug text-stone-700">See what&apos;s on the site in two minutes.</p>
        </div>
      </div>
      <div className="mt-3 flex gap-2">
        <Link href="/?tour=go" scroll={false} className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-[15px] font-semibold text-white hover:bg-[var(--brand-ink)]">Take the tour</Link>
        <button type="button" onClick={() => { setOpen(false); remember(); }} className="min-h-11 rounded-lg border border-stone-300 px-4 text-[15px] font-medium text-stone-700 hover:bg-stone-50">No thanks</button>
      </div>
    </aside>
  );
}

