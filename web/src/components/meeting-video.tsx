"use client";
/**
 * The meeting video, in the page (docs/meeting-page-design.md, "Video in the page").
 *
 * - A thumbnail until someone presses play, so the page loads nothing from YouTube until then (youtube-nocookie).
 * - Every link on the page with `data-seek` (lib/video.ts `seekLink`: summary items, transcript lines, the speaker
 *   editor) plays here at that moment instead of opening YouTube. Cmd/Ctrl-click still opens YouTube.
 * - Desktop: once it has been played, scrolling the player out of view floats it bottom-right (mini player) with Back,
 *   Bigger (a large overlay; Esc shrinks it) and Close. Phones: a time link scrolls up to the player and plays.
 * - Beside the player: the summary's items in video order (chapters), the one playing marked.
 *
 * The player element is never moved in the DOM (that would reload the iframe): only its classes change.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "./visual";
import { clockOf, watchUrl } from "@/lib/video";

/** `embed: false`: YouTube won't play it on other sites, so it and its time links open on YouTube. */
export type VideoPart = { id: string; label: string; embed?: boolean };
export type Chapter = { at: number; num: number; title: string; item: string; video: string };

// The YouTube IFrame API ships no types.
type YTPlayer = any;
let apiPromise: Promise<any> | null = null;
function loadApi(): Promise<any> {
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve) => {
    const w = window as any;
    if (w.YT?.Player) return resolve(w.YT);
    const prev = w.onYouTubeIframeAPIReady;
    w.onYouTubeIframeAPIReady = () => { prev?.(); resolve(w.YT); };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.async = true;
    document.head.appendChild(s);
  });
  return apiPromise;
}

const DESKTOP = "(min-width: 768px)";
const btn = "inline-flex items-center gap-1 rounded px-1.5 py-1 hover:bg-white/15";

export function MeetingVideo({ videos, chapters }: { videos: VideoPart[]; chapters: Chapter[] }) {
  const [active, setActive] = useState(videos[0]?.id ?? "");
  const [started, setStarted] = useState(false);     // the player exists (someone pressed play or a time link)
  const [playing, setPlaying] = useState(false);
  const [engaged, setEngaged] = useState(false);     // played and not closed: may float as a mini player
  const [large, setLarge] = useState(false);
  const [inView, setInView] = useState(true);
  const [desktop, setDesktop] = useState(false);
  const [now, setNow] = useState(0);
  const [failed, setFailed] = useState<string[]>([]);   // videos the player refused after the page was built
  const blocked = useCallback((id: string) => failed.includes(id) || videos.some((v) => v.id === id && v.embed === false), [failed, videos]);

  const slot = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer>(null);
  const ready = useRef(false);
  const loaded = useRef("");                         // the video id in the player
  const pending = useRef<{ video: string; secs: number } | null>(null);

  const play = useCallback(async (video: string, secs: number) => {
    setActive(video);
    setEngaged(true);
    const p = player.current;
    if (p && ready.current) {
      if (loaded.current !== video) { p.loadVideoById({ videoId: video, startSeconds: secs }); loaded.current = video; }
      else { p.seekTo(secs, true); p.playVideo(); }
      setNow(secs);
      return;
    }
    pending.current = { video, secs };
    if (player.current || !host.current) return;    // already being created: onReady takes the latest request
    setStarted(true);
    const YT = await loadApi();
    const el = document.createElement("div");       // the API replaces this element with its iframe; React never sees it
    host.current.replaceChildren(el);
    loaded.current = video;
    player.current = new YT.Player(el, {
      videoId: video, width: "100%", height: "100%", host: "https://www.youtube-nocookie.com",
      playerVars: { start: Math.floor(secs), autoplay: 1, playsinline: 1, rel: 0 },
      events: {
        onReady: (e: any) => {
          ready.current = true;
          const q = pending.current;
          pending.current = null;
          if (q && q.video !== loaded.current) { e.target.loadVideoById({ videoId: q.video, startSeconds: q.secs }); loaded.current = q.video; }
          else { if (q && q.secs !== Math.floor(secs)) e.target.seekTo(q.secs, true); e.target.playVideo(); }
        },
        onStateChange: (e: any) => setPlaying(e.data === 1),
        // 100: removed or private; 101 / 150: the owner doesn't allow playing it on other sites.
        onError: (e: any) => { if ([100, 101, 150].includes(e.data)) setFailed((f) => [...f, loaded.current]); },
      },
    });
  }, []);

  // Time links anywhere on the page play here.
  useEffect(() => {
    const ids = new Set(videos.map((v) => v.id).filter((id) => !blocked(id)));
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[data-seek]") as HTMLAnchorElement | null;
      const video = a?.dataset.video;
      if (!a || !video || !ids.has(video)) return;
      e.preventDefault();
      play(video, Number(a.dataset.seek) || 0);
      // Phones have no mini player: go up to the video. Desktop floats it instead (below).
      if (!window.matchMedia(DESKTOP).matches) slot.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    // Capture: some links stop the click on its way up (the speaker editor's, inside a <summary>).
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [videos, play, blocked]);

  useEffect(() => {
    const mq = window.matchMedia(DESKTOP);
    const set = () => setDesktop(mq.matches);
    set();
    mq.addEventListener("change", set);
    const io = new IntersectionObserver(([e]) => setInView(e.intersectionRatio >= 0.35),
      { rootMargin: "-110px 0px 0px 0px", threshold: [0, 0.35, 1] });   // under the sticky header and section nav
    if (slot.current) io.observe(slot.current);
    return () => { mq.removeEventListener("change", set); io.disconnect(); };
  }, []);

  // Where the video is, for the chapter list and the mini player's caption.
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => { const s = player.current?.getCurrentTime?.(); if (typeof s === "number") setNow(s); }, 1000);
    return () => clearInterval(t);
  }, [playing]);

  useEffect(() => {
    if (!large) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setLarge(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [large]);

  useEffect(() => () => { player.current?.destroy?.(); player.current = null; }, []);

  const close = () => { player.current?.pauseVideo?.(); setEngaged(false); setLarge(false); };
  const backTo = () => { setLarge(false); slot.current?.scrollIntoView({ behavior: "smooth", block: "center" }); };

  const off = blocked(active);
  useEffect(() => { if (off) player.current?.pauseVideo?.(); }, [off]);

  const mode = off ? "inline" : large ? "large" : started && engaged && desktop && !inView ? "mini" : "inline";
  const mine = chapters.filter((c) => c.video === active);
  const current = started ? [...mine].reverse().find((c) => c.at <= now + 1) ?? null : null;
  const part = videos.length > 1 ? videos.find((v) => v.id === active)?.label : null;

  const frame = {
    inline: "absolute inset-0",
    mini: "fixed bottom-4 right-4 z-40 w-[22rem] overflow-hidden rounded-lg bg-stone-900 shadow-2xl ring-1 ring-black/20",
    large: "fixed left-1/2 top-1/2 z-50 w-[min(92vw,calc((100vh-7rem)*16/9))] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-lg bg-stone-900 shadow-2xl",
  }[mode];

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="min-w-0">
        {/* The slot keeps the player's place in the page while it floats. */}
        <div ref={slot} className="relative aspect-video scroll-mt-28 overflow-hidden rounded-lg bg-stone-900">
          {mode !== "inline" && (
            <button type="button" onClick={backTo} className="absolute inset-0 grid place-items-center text-sm text-stone-300 hover:text-white">
              <span className="inline-flex items-center gap-1.5"><Icon name="MonitorPlay" size={16} />Playing {mode === "mini" ? "in the corner" : "large"}. Put it back here</span>
            </button>
          )}
          <div className={frame}>
            <div className={mode === "inline" ? "hidden" : "flex items-center gap-1 bg-stone-900 px-2 py-1 text-xs text-white"}>
              <span className="min-w-0 flex-1 truncate" title={current ? `${current.num}. ${current.title}` : undefined}>
                {current ? <><span className="tabular-nums text-stone-400">{current.num}.</span> {current.title}</> : "Meeting video"}
              </span>
              {mode === "mini" && <button type="button" onClick={backTo} className={btn}><Icon name="ArrowUp" size={13} />Back</button>}
              {mode === "mini"
                ? <button type="button" onClick={() => setLarge(true)} className={btn}><Icon name="Maximize2" size={13} />Bigger</button>
                : <button type="button" onClick={() => setLarge(false)} className={btn}><Icon name="Minimize2" size={13} />Smaller</button>}
              <button type="button" onClick={close} className={btn}><Icon name="X" size={13} />Close</button>
            </div>
            <div className="relative aspect-video">
              <div ref={host} className="absolute inset-0 [&>iframe]:h-full [&>iframe]:w-full" />
              {off && (
                <a href={watchUrl(active)} target="_blank" rel="noreferrer" className="group absolute inset-0 overflow-hidden bg-stone-900">
                  <img src={`https://i.ytimg.com/vi/${active}/hqdefault.jpg`} alt="" className="absolute inset-0 h-full w-full object-cover opacity-40" />
                  <span className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center">
                    <span className="rounded bg-black/70 px-3 py-1 text-sm text-white">This video can&apos;t be played here. It plays on YouTube.</span>
                    <span className="inline-flex items-center gap-2 rounded-full bg-[var(--brand)] px-4 py-2 text-sm font-medium text-white shadow-lg group-hover:brightness-110">
                      <Icon name="ExternalLink" size={16} />Watch on YouTube{part ? ` (${part})` : ""}
                    </span>
                  </span>
                </a>
              )}
              {!started && !off && (
                <button type="button" onClick={() => play(active, 0)} className="group absolute inset-0 overflow-hidden">
                  {/* YouTube's own thumbnail, sized by the box */}
                  <img src={`https://i.ytimg.com/vi/${active}/hqdefault.jpg`} alt="" className="absolute inset-0 h-full w-full object-cover opacity-80 transition-opacity group-hover:opacity-100" />
                  <span className="absolute inset-0 grid place-items-center">
                    <span className="inline-flex items-center gap-2 rounded-full bg-[var(--brand)] px-4 py-2 text-sm font-medium text-white shadow-lg group-hover:brightness-110">
                      <Icon name="Play" size={16} />Play the meeting video{part ? ` (${part})` : ""}
                    </span>
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
        {mode === "large" && <div className="fixed inset-0 z-40 bg-black/70" onClick={() => setLarge(false)} aria-hidden />}
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          {videos.length > 1 && (
            <span className="inline-flex gap-1" role="group" aria-label="Video parts">
              {videos.map((v) => (
                <button key={v.id} type="button" aria-pressed={v.id === active}
                  onClick={() => (started && !blocked(v.id) ? play(v.id, 0) : setActive(v.id))}
                  className={`rounded-full px-2.5 py-0.5 ${v.id === active ? "bg-[var(--brand)] text-white" : "border border-stone-300 bg-white text-stone-700 hover:bg-stone-100"}`}>
                  {v.label}
                </button>
              ))}
            </span>
          )}
          {started && !off && desktop && mode === "inline" && (
            <button type="button" onClick={() => setLarge(true)} className="inline-flex items-center gap-1 text-stone-600 hover:text-[var(--brand)]">
              <Icon name="Maximize2" size={14} />Bigger
            </button>
          )}
          <a href={watchUrl(active, started && !off ? now : 0)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-stone-600 hover:text-[var(--brand)]">
            <Icon name="ExternalLink" size={14} />Watch on YouTube
          </a>
          {desktop && !off && <span className="text-xs text-stone-400">Keeps playing in the corner as you scroll.</span>}
        </div>
      </div>

      {mine.length > 0 && (
        <div className="min-w-0 lg:relative">
          <div className="flex max-h-72 flex-col overflow-hidden rounded-lg border border-stone-200 bg-white lg:absolute lg:inset-0 lg:max-h-none">
            <p className="flex items-center gap-1.5 border-b border-stone-100 px-3 py-2 text-xs text-stone-500">
              <Icon name="ListChecks" size={13} />{off ? "In the video: each item opens on YouTube" : "In the video: tap an item to watch it"}
            </p>
            <ol className="flex-1 overflow-y-auto py-1 text-sm">
              {mine.map((c) => {
                const on = !off && current?.item === c.item;
                const row = `flex w-full items-start gap-2 px-3 py-1.5 text-left hover:bg-stone-50 ${on ? "bg-[var(--brand)]/10" : ""}`;
                const body = (
                  <>
                    <span className="mt-0.5 grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-[var(--brand)]/10 px-1 text-[11px] font-semibold tabular-nums text-[var(--brand-ink)]">{c.num}</span>
                    <span className={`min-w-0 flex-1 ${on ? "font-medium text-stone-900" : "text-stone-700"}`}>{c.title}</span>
                    <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 text-xs tabular-nums text-stone-500">
                      {on && playing ? <Icon name="Play" size={11} className="text-[var(--brand)]" /> : null}
                      {off ? <Icon name="ExternalLink" size={11} /> : null}{clockOf(c.at)}
                    </span>
                  </>
                );
                return (
                  <li key={c.item}>
                    {off
                      ? <a href={watchUrl(c.video, c.at)} target="_blank" rel="noreferrer" className={row}>{body}</a>
                      : <button type="button" onClick={() => play(c.video, c.at)} aria-current={on ? "true" : undefined} className={row}>{body}</button>}
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      )}
    </div>
  );
}
