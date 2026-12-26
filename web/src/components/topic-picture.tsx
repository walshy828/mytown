/**
 * A topic's pictures (docs/topic-pictures-design.md, docs/visual-language.md §18): the lead beside the title, the rest in a
 * strip, a small one in lists. Each opens larger in a popover (no client code), says what kind of picture it is, whose it
 * is, and links to the page it was cut from. Words never sit on top of a picture, except its kind.
 */
import { Source } from "@/components/source";
import { Icon } from "@/components/visual";
import { PICTURE_KINDS } from "@/lib/picture-kinds";
import type { TopicPicture } from "@/lib/pictures";

function Kind({ p }: { p: TopicPicture }) {
  const k = PICTURE_KINDS[p.kind];
  return (
    <span className="pointer-events-none absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-white/95 px-2 py-0.5 text-xs font-medium text-stone-800 shadow-sm">
      <Icon name={k.icon} size={12} />{k.label}
    </span>
  );
}

/* eslint-disable @next/next/no-img-element -- stored pictures, served as they are */
function Picture({ p, eager = false, where }: { p: TopicPicture; eager?: boolean; where: string }) {
  const id = `${where}-${p.id}`;
  return (
    <>
      <button type="button" popoverTarget={id} aria-label={`Open larger: ${p.caption}`} className="relative block w-full cursor-zoom-in bg-stone-100">
        <img src={`/api/upload/${p.upload_id}`} alt={p.alt} width={p.width} height={p.height} loading={eager ? "eager" : "lazy"}
          className={`aspect-[16/9] w-full ${p.width / p.height > 2.3 || p.width / p.height < 1.2 ? "object-contain" : "object-cover"}`} />
        <Kind p={p} />
      </button>
      <div id={id} popover="auto" role="dialog" aria-label={p.caption}
        className="m-auto max-h-[94vh] w-[min(94vw,76rem)] overflow-auto rounded-2xl bg-white p-3 shadow-2xl backdrop:bg-black/70 md:p-4">
        <div className="relative">
          <img src={`/api/upload/${p.upload_id}`} alt="" width={p.width} height={p.height} loading="lazy" className="mx-auto h-auto max-h-[76vh] w-auto max-w-full rounded-lg" />
        </div>
        <div className="mt-3 flex items-start justify-between gap-4">
          <div><p className="text-stone-900">{p.caption}</p><p className="mt-0.5 text-sm text-stone-600">{PICTURE_KINDS[p.kind].label}. {p.credit}</p></div>
          <button type="button" popoverTarget={id} popoverTargetAction="hide" className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-md border border-stone-300 px-3 text-sm font-medium hover:bg-stone-50">
            <Icon name="X" size={15} />Close</button>
        </div>
      </div>
    </>
  );
}

function Caption({ p, from, children }: { p: TopicPicture; from: string; children?: React.ReactNode }) {
  return (
    <figcaption className="px-3 py-2 text-sm leading-snug text-stone-800">
      {p.caption}
      <span className="mt-0.5 block text-xs text-stone-500">
        {p.credit}{p.document_id && p.page && <> · <Source variant="bare" to={{ doc: p.document_id, page: p.page }} from={from} label={`See page ${p.page}`} /></>}
      </span>
      {children}
    </figcaption>
  );
}

const FRAME = "overflow-hidden rounded-2xl border border-stone-200 bg-white";

/** Beside the topic's title. */
export function LeadPicture({ p, more, from }: { p: TopicPicture; more: number; from: string }) {
  return (
    <figure className={FRAME}>
      <Picture p={p} eager where="lead" />
      <Caption p={p} from={from}>
        {more > 0 && <a href="#pictures" className="mt-1 inline-block text-sm font-medium text-[var(--brand)] hover:underline">{more} more picture{more === 1 ? "" : "s"} and plans ↓</a>}
      </Caption>
    </figure>
  );
}

export function PictureStrip({ pictures, from }: { pictures: TopicPicture[]; from: string }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {pictures.map((p) => <li key={p.id}><figure className={`h-full ${FRAME}`}><Picture p={p} where="strip" /><Caption p={p} from={from} /></figure></li>)}
    </ul>
  );
}

/** In a list, beside a topic's name. The row says what the topic is, so the picture is decoration there. */
export function PictureThumb({ p, className = "" }: { p: TopicPicture; className?: string }) {
  return <img src={`/api/upload/${p.upload_id}`} alt="" title={`${PICTURE_KINDS[p.kind].label}. ${p.credit}`} width={p.width} height={p.height} loading="lazy" className={`rounded-lg border border-stone-200 object-cover ${className}`} />;
}
