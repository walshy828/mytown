/**
 * Meeting video links. A time link carries `data-seek` (seconds) and `data-video` (YouTube id), so the meeting page's
 * player (components/meeting-video.tsx) can play it in the page; without the player (or with JavaScript off, or a
 * Cmd/Ctrl-click) the plain href still opens YouTube at that moment.
 */

/** The YouTube id in a watch / youtu.be / embed / live URL, or null for anything else. */
export function youtubeId(url: string): string | null {
  const m = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|live\/|shorts\/)|youtu\.be\/)([\w-]{11})/.exec(url);
  return m ? m[1] : null;
}

/** A video this short, beside a longer one of the same meeting, is a false start of the stream, not a part. */
const CLIP_SECONDS = 60;

/**
 * A meeting's YouTube videos as the page shows them: stray clips left out, and `embed: false` for one YouTube won't
 * play on other sites. Read from the meeting's transcript documents (`meta.video_id`, `duration_s`, `embeddable`).
 */
export function meetingVideos(urls: string[], docs: { meta?: Record<string, unknown> | null }[]) {
  const metaOf = (id: string) => docs.filter((d) => d.meta?.video_id === id).map((d) => d.meta!);
  const all = urls.map(youtubeId).filter((v, i, a): v is string => !!v && a.indexOf(v) === i).map((id) => {
    const metas = metaOf(id);
    return {
      id,
      seconds: Math.max(0, ...metas.map((m) => Number(m.duration_s) || 0)),
      embed: !metas.some((m) => m.embeddable === false),
    };
  });
  const full = all.some((v) => v.seconds >= CLIP_SECONDS);
  const clips = new Set(full ? all.filter((v) => v.seconds > 0 && v.seconds < CLIP_SECONDS).map((v) => v.id) : []);
  const kept = all.filter((v) => !clips.has(v.id));
  return { clips, parts: kept.map((v, i) => ({ id: v.id, embed: v.embed, label: kept.length > 1 ? `Part ${i + 1}` : "Video" })) };
}

export const watchUrl = (videoId: string, secs = 0) =>
  `https://www.youtube.com/watch?v=${videoId}${secs > 0 ? `&t=${Math.floor(secs)}s` : ""}`;

/** Props for an <a> that plays the meeting video at `secs`: in the page when the player is there, else on YouTube. */
export function seekLink(videoId: string, secs: number) {
  return { href: watchUrl(videoId, secs), "data-seek": String(Math.floor(secs)), "data-video": videoId, target: "_blank", rel: "noreferrer" };
}

/** "0:02:06" / "2:06" → seconds. */
export function toSeconds(t: string) {
  const p = t.split(":").map(Number);
  return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p.length === 2 ? p[0] * 60 + p[1] : 0;
}

/** 126 → "2:06"; 4290 → "1:11:30". */
export function clockOf(sec: number) {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}
