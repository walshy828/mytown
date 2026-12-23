/**
 * Town Meeting article by article (docs/town-meeting-design.md, docs/town-article-design.md): the list on a Town
 * Meeting's meeting page, and the pieces its article pages share (debate, each board's recommendation).
 */
import Link from "next/link";
import { getAreas } from "@/lib/areas";
import { changes, countText, POSITION, SOURCE_LABEL, speakerRole, type TmArticle, type TmPoint, type TmRec, type TownMeeting } from "@/lib/town-meeting";
import { getTownRecord } from "@/lib/town-record";
import { differed, type RecordRow, type Tier, tierOf } from "@/lib/town-record-shared";
import { seekLink, toSeconds } from "@/lib/video";
import { STATUS } from "@/lib/visual";
import { AiNote, ArticleGroup, ArticleStory, countResults, ResultBar, RoutineArticles } from "./article-story";
import { Term } from "./help";
import { fmtDate } from "./ui";
import { BodyIcon, Icon } from "./visual";

/**
 * The articles of one Town Meeting on its own meeting page: how it came out as a whole, then the same story rows as
 * /town-meeting. Each title opens the article's page (/town-meeting/<key>/<num>), where the arguments and the text are.
 */
export async function TownMeetingView({ tm, research, before, backTo, date }: {
  tm: TownMeeting; research: boolean; before: boolean; backTo: string; date: string;
}) {
  const [all, areas] = await Promise.all([getTownRecord(), getAreas()]);
  const rows = all.filter((r) => r.tm_key === tm.tm_key).sort((a, b) => a.num - b.num);
  const areaOf = new Map(areas.map((a) => [a.area_id, a]));
  const c = countResults(rows);
  const docLink = (id: number) => `/documents/${id}?${backTo}`;
  const tier = (t: Tier) => rows.filter((r) => tierOf(r) === t);
  const [disputed, approved, routine] = [tier("disputed"), tier("approved"), tier("routine")];
  const differ = rows.filter(differed).length;
  const sessions = tm.session_dates.length > 1 ? `Met ${tm.session_dates.map((d) => fmtDate(d, { month: "short", day: "numeric" })).join(" and ")}. ` : "";
  const stories = (list: RecordRow[]) => <div className="divide-y divide-stone-100">{list.map((r) => <ArticleStory key={r.num} r={r} area={areaOf.get(r.area_id ?? "")} before={before} anchor />)}</div>;

  return (
    <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
      <div className="space-y-2 border-b border-stone-200 bg-[var(--brand)]/[0.04] px-4 py-3 md:px-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
          <p className="font-medium text-stone-900">
            {rows.length} article{rows.length === 1 ? "" : "s"}
            {!before && rows.length > 0 && <>: {[c.passed && `${c.passed} passed`, c.failed && `${c.failed} failed`, c.postponed && `${c.postponed} set aside`,
              c.unknown && `${c.unknown} with no result yet`].filter(Boolean).join(", ")}</>}
          </p>
          <nav aria-label="Town Meeting documents" className="flex flex-wrap gap-2 text-sm">
            {tm.warrant_doc_id && <DocBtn href={docLink(tm.warrant_doc_id)} icon="ScrollText">Warrant</DocBtn>}
            {tm.advisory_doc_ids.map((id, i) => <DocBtn key={id} href={docLink(id)} icon="Calculator">Advisory report{tm.advisory_doc_ids.length > 1 ? ` ${i + 1}` : ""}</DocBtn>)}
            {tm.minutes_doc_id && <DocBtn href={docLink(tm.minutes_doc_id)} icon="NotebookPen">Clerk&apos;s minutes</DocBtn>}
          </nav>
        </div>
        {!before && rows.length > 0 && <ResultBar counts={c} className="h-2.5 max-w-xl" />}
        {rows.length === 0 ? (
          <p className="text-sm text-stone-600">{tm.notes ?? "The warrant for this meeting isn't in the collected documents yet, so its articles aren't listed."}</p>
        ) : before ? (
          <p className="text-sm text-stone-600">
            Town Meeting votes on each <Term k="warrant-article">article</Term> on {fmtDate(date, { weekday: "long", month: "long", day: "numeric" })}.
            Below is what each board recommends so far; some boards give theirs at the meeting.
          </p>
        ) : (
          <p className="text-sm text-stone-600">{sessions}{differ > 0 ? `${differ} vote${differ === 1 ? "" : "s"} went against a board's advice. ` : ""}Open an article for the arguments and how it was voted.</p>
        )}
      </div>
      {before ? stories(rows) : (
        <>
          {disputed.length > 0 && <ArticleGroup title="Turned down, set aside or disputed" n={disputed.length}>{stories(disputed)}</ArticleGroup>}
          {approved.length > 0 && <ArticleGroup title="Approved" n={approved.length}>{stories(approved)}</ArticleGroup>}
          {routine.length > 0 && <RoutineArticles rows={routine} open={research} anchor />}
        </>
      )}
      {rows.length > 0 && <div className="border-t border-stone-200 px-4 py-3 md:px-5"><AiNote /></div>}
    </div>
  );
}

export function DocBtn({ href, icon, children }: { href: string; icon: "ScrollText" | "Calculator" | "NotebookPen"; children: React.ReactNode }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-2.5 py-1 hover:bg-stone-100">
      <Icon name={icon} size={15} className="text-stone-500" />{children}
    </Link>
  );
}

const STANCE = [
  { key: "for", label: "For", icon: "Check" }, { key: "against", label: "Against", icon: "X" },
  { key: "question", label: "Questions and concerns", icon: "CircleHelp" }, { key: "neutral", label: "Information", icon: "Minus" },
] as const;

const MOTION = { amendment: "On an amendment", postpone: "On postponing", refer: "On sending it back", other: "On a motion" } as const;

/** "14 for · 10 against · 2 questions and concerns · 4 on amendments or postponing" */
export function debateGist(points: TmPoint[]): string {
  const onArticle = points.filter((p) => p.motion === "article");
  return [...STANCE.map((s) => [onArticle.filter((p) => p.stance === s.key).length, s.label.toLowerCase()] as const).filter(([n]) => n)
    .map(([n, l]) => `${n} ${n === 1 && l === "questions and concerns" ? "question or concern" : l}`),
    points.length > onArticle.length && `${points.length - onArticle.length} on amendments or postponing`].filter(Boolean).join(" · ");
}

/** What was said for and against, from the recording. Simple names roles; Research adds names and the words said. */
export function Debate({ points, research }: { points: TmPoint[]; research: boolean }) {
  const groups = STANCE.map((s) => ({ ...s, items: points.filter((p) => p.stance === s.key) })).filter((g) => g.items.length);
  return (
    <div className="max-w-3xl space-y-5 text-sm">
      {groups.map((g) => (
        <div key={g.key}>
          <h4 className="flex items-center gap-1.5 font-semibold text-stone-800"><Icon name={g.icon} size={14} strokeWidth={2.25} />{g.label}</h4>
          <ul className="mt-1.5 space-y-2.5 border-l-2 border-stone-200 pl-4">
            {g.items.map((p, i) => (
              <li key={i}>
                <p className="leading-snug text-stone-800">
                  {p.motion !== "article" && <span className="mr-1.5 rounded bg-stone-100 px-1.5 py-0.5 text-xs text-stone-700">{MOTION[p.motion]}</span>}
                  {p.point}
                </p>
                {research && p.quote && <p className="italic text-stone-600">&ldquo;{p.quote}&rdquo;</p>}
                <p className="text-xs text-stone-500">
                  {speakerRole(p)}{research && p.name ? ` · ${p.name}` : ""}
                  {p.video_id && p.time && <> · <a {...seekLink(p.video_id, toSeconds(p.time))} className="text-[var(--brand)] hover:underline">hear it at {p.time}</a></>}
                </p>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <p className="text-xs text-stone-500">Picked from the recording by AI. It may not include every speaker.</p>
    </div>
  );
}

export function RecRow({ r, a, research, docLink }: { r: TmRec; a: TmArticle; research: boolean; docLink: (id: number, page?: number | null) => string }) {
  const p = POSITION[r.position];
  const c = countText(r);
  const moved = changes(a, r.body);
  return (
    <li className="py-1.5">
      <div className="grid grid-cols-[minmax(0,12rem)_minmax(0,9rem)_1fr] items-center gap-x-3 gap-y-1 max-sm:grid-cols-[minmax(0,1fr)_auto]">
        <span className="inline-flex items-center gap-1.5"><BodyIcon slug={r.body} size={15} className="text-[var(--brand)]/80" />{r.body_name}</span>
        <span className="inline-flex items-center gap-1 font-medium"><Icon name={p.glyph} size={14} strokeWidth={2.25} />{p.label}</span>
        <span className="flex flex-wrap items-center gap-x-2 text-stone-500 max-sm:col-span-2">
          {c && <VoteCount r={r} />}
          {research && r.doc_id && (
            <Link href={docLink(r.doc_id, r.page)} className="text-xs text-[var(--brand)] hover:underline">{SOURCE_LABEL[r.source_kind]}{r.page ? ` p. ${r.page}` : ""}</Link>
          )}
        </span>
      </div>
      {moved.length > 0 && (
        <p className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-stone-600">
          <Icon name="History" size={12} />Changed:{" "}
          {moved.map((m, i) => (
            <span key={i}>{i > 0 && " → "}{POSITION[m.position].label.toLowerCase()}{countText(m) ? ` ${countText(m)}` : ""} in the {SOURCE_LABEL[m.source_kind]}</span>
          ))}
        </p>
      )}
      {r.reasons.length > 0 && (
        <details className="mt-0.5 text-xs text-stone-600">
          <summary className="cursor-pointer">Why, in the {r.body_name}&apos;s words</summary>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">{r.reasons.map((x, i) => <li key={i}>&ldquo;{x}&rdquo;</li>)}</ul>
        </details>
      )}
    </li>
  );
}

/** Dots for a board's vote: green for the article, red against, grey abstaining, with the count beside them. */
export function VoteCount({ r }: { r: { yes: number | null; no: number | null; abstain: number | null } }) {
  const dot = (color: string, k: string) => <span key={k} className="h-2 w-2 rounded-full" style={{ background: color }} />;
  return (
    <span className="inline-flex items-center gap-1.5" role="img" aria-label={`${r.yes} for, ${r.no} against${r.abstain ? `, ${r.abstain} abstaining` : ""}`}>
      <span className="inline-flex gap-[3px]" aria-hidden>
        {Array.from({ length: r.yes ?? 0 }, (_, i) => dot(STATUS.done.color, `y${i}`))}
        {Array.from({ length: r.no ?? 0 }, (_, i) => dot(STATUS.urgent.color, `n${i}`))}
        {Array.from({ length: r.abstain ?? 0 }, (_, i) => dot(STATUS.quiet.color, `a${i}`))}
      </span>
      <span className="tabular-nums" aria-hidden>{countText(r)}</span>
    </span>
  );
}
