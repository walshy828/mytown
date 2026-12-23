/**
 * Town Meeting article by article (docs/town-meeting-design.md): a tally and article strip, where the boards and the
 * town differed, and one card per warrant article with each board's recommendation, the warrant summary and the
 * outcome. Server component; reads rows from lib/town-meeting.ts.
 */
import Link from "next/link";
import { BodyIcon, Icon, MoneyTag, StatusPill } from "./visual";
import { Term } from "./help";
import { STATUS, type StatusKind } from "@/lib/visual";
import { seekLink, toSeconds } from "@/lib/video";
import {
  ACTION, alignment, boardsSplit, changes, countText, FUNDING_LABEL, KIND_LABEL, needed, NEEDS, POSITION, SOURCE_LABEL,
  tally, speakerRole, type TmArticle, type TmOutcome, type TmPoint, type TmRec, type TownMeeting,
} from "@/lib/town-meeting";

const RESULT_KIND: Record<string, StatusKind> = { passed: "done", failed: "urgent", postponed: "quiet", unknown: "open" };
const money = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;

function resultOf(a: TmArticle) {
  return a.outcome ? ACTION[a.outcome.action].result : "unknown";
}

const STANDOUT_KINDS = new Set(["zoning_bylaw", "borrowing", "home_rule", "ballot_question", "citizen_petition"]);

/** Simple mode folds an article into the short list unless it stands out: a board against or undecided, boards
 *  split, a failed or close vote, the town going against a board, two thirds needed, $1M or more, or a kind that
 *  changes the rules (zoning, borrowing, home rule, petitions). */
function standsOut(a: TmArticle) {
  return a.recs.some((r) => r.position !== "support") || a.recs.length === 0 || resultOf(a) === "failed"
    || alignment(a).some((x) => !x.agreed) || a.vote_required !== "majority" || (a.amount_usd ?? 0) >= 1_000_000
    || STANDOUT_KINDS.has(a.kind) || a.petition || a.debate.some((p) => p.stance === "against" && p.motion === "article");
}

export function TownMeetingView({ tm, research, before, backTo, date }: {
  tm: TownMeeting; research: boolean; before: boolean; backTo: string; date: string;
}) {
  const t = tally(tm.articles);
  const docLink = (id: number, page?: number | null) => `/documents/${id}?${page ? `page=${page}&` : ""}${backTo}`;
  const differed = before ? [] : tm.articles.filter((a) => alignment(a).some((x) => !x.agreed));
  const split = tm.articles.filter(boardsSplit);
  const close = tm.articles.filter((a) => a.outcome?.yes != null && a.outcome.no != null
    && Math.abs(a.outcome.yes - (needed(a.outcome, a.vote_required) ?? 0)) <= Math.max(5, (a.outcome.yes + a.outcome.no) * 0.05));
  const full = research ? tm.articles : tm.articles.filter(standsOut);
  const folded = research ? [] : tm.articles.filter((a) => !standsOut(a));
  const sessions = tm.session_dates.length > 1
    ? ` · met ${tm.session_dates.map((d) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" })).join(" and ")}` : "";

  return (
    <div className="space-y-5">
      <div className="rounded-lg border border-stone-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p className="font-medium">
            {tm.title}: {tm.articles.length} article{tm.articles.length === 1 ? "" : "s"}
            {!before && tm.articles.length > 0 && <span className="font-normal text-stone-600">
              {" · "}{[t.passed && `${t.passed} passed`, t.failed && `${t.failed} failed`, t.postponed && `${t.postponed} put off`,
                t.unknown && `${t.unknown} result${t.unknown === 1 ? "" : "s"} not recorded yet`].filter(Boolean).join(", ")}</span>}
            <span className="font-normal text-stone-500">{sessions}</span>
          </p>
          <nav aria-label="Town Meeting documents" className="flex flex-wrap gap-2 text-sm">
            {tm.warrant_doc_id && <DocBtn href={docLink(tm.warrant_doc_id)} icon="ScrollText">Warrant</DocBtn>}
            {tm.advisory_doc_ids.map((id, i) => <DocBtn key={id} href={docLink(id)} icon="Calculator">Advisory report{tm.advisory_doc_ids.length > 1 ? ` ${i + 1}` : ""}</DocBtn>)}
            {tm.minutes_doc_id && <DocBtn href={docLink(tm.minutes_doc_id)} icon="NotebookPen">Clerk&apos;s minutes</DocBtn>}
          </nav>
        </div>
        {before && tm.articles.length > 0 && (
          <p className="mt-1 text-sm text-stone-600">
            Town Meeting votes on each <Term k="warrant-article">article</Term> on {new Date(date + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}.
            Below is what each board recommends so far; some boards give theirs at the meeting.
          </p>
        )}
        {tm.articles.length > 0 && <ArticleStrip articles={tm.articles} before={before} />}
        {tm.articles.length === 0 && (
          <p className="mt-1 text-sm text-stone-600">
            {tm.notes ?? "The warrant for this meeting isn't in the collected documents yet, so its articles aren't listed."}
          </p>
        )}
      </div>

      {(differed.length > 0 || split.length > 0 || close.length > 0) && (
        <div className="rounded-lg border border-stone-200 bg-stone-50 px-4 py-3 text-sm">
          <h3 className="flex items-center gap-1.5 font-semibold"><Icon name="Scale" size={16} className="text-[var(--brand)]" />Worth a look</h3>
          <ul className="mt-2 space-y-1.5">
            {differed.map((a) => (
              <li key={`d${a.num}`}><ArtLink a={a} />: the town voted{" "}
                {alignment(a).filter((x) => !x.agreed).length === alignment(a).length && alignment(a).length > 1
                  ? "against every board's recommendation"
                  : <>against the {alignment(a).filter((x) => !x.agreed).map((x) => x.body_name).join(" and ")}</>}.</li>
            ))}
            {split.filter((a) => !differed.includes(a)).map((a) => (
              <li key={`s${a.num}`}><ArtLink a={a} />: the boards disagree
                ({a.recs.filter((r) => r.position === "support" || r.position === "not_support")
                  .map((r) => `${r.body_name} ${POSITION[r.position].label.toLowerCase()}`).join(", ")}).</li>
            ))}
            {close.filter((a) => !differed.includes(a) && !split.includes(a)).map((a) => (
              <li key={`c${a.num}`}><ArtLink a={a} />: a close vote, {a.outcome!.yes} to {a.outcome!.no}.</li>
            ))}
          </ul>
        </div>
      )}

      <ol className="space-y-4">
        {full.map((a) => <li key={a.num}><ArticleCard a={a} research={research} before={before} docLink={docLink} /></li>)}
      </ol>

      {folded.length > 0 && (
        <details className="rounded-lg border border-stone-200 bg-white px-4 py-3">
          <summary className="cursor-pointer text-sm text-stone-700">
            {folded.length} more article{folded.length === 1 ? "" : "s"} every board supported
            <span className="text-stone-400"> (show)</span>
          </summary>
          <ul className="mt-3 divide-y divide-stone-100 text-sm">
            {folded.map((a) => (
              <li key={a.num} id={`art-${a.num}`} className="flex scroll-mt-28 flex-wrap items-center justify-between gap-2 py-1.5">
                <span><span className="text-stone-500">Art. {a.num}</span> {a.title}{a.amount_usd ? <span className="text-stone-500"> · {money(a.amount_usd)}</span> : null}</span>
                {!before && <ResultPill a={a} />}
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="text-xs text-stone-500">
        Recommendations are read from the warrant and the Advisory Committee&apos;s report; counts are members for the article,
        against, abstaining. {before ? "" : "Results are from the Town Clerk's minutes where we have them."}
      </p>
    </div>
  );
}

function DocBtn({ href, icon, children }: { href: string; icon: "ScrollText" | "Calculator" | "NotebookPen"; children: React.ReactNode }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-2.5 py-1 hover:bg-stone-100">
      <Icon name={icon} size={15} className="text-stone-500" />{children}
    </Link>
  );
}

function ArtLink({ a }: { a: TmArticle }) {
  return <a href={`#art-${a.num}`} className="font-medium text-[var(--brand)] hover:underline">Art. {a.num} {a.title}</a>;
}

/** One tile per article: number, result glyph, and a mark per board for Select Board and Advisory. */
function ArticleStrip({ articles, before }: { articles: TmArticle[]; before: boolean }) {
  return (
    <ol className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(3.25rem,1fr))] gap-1.5" aria-label="Articles">
      {articles.map((a) => {
        const res = resultOf(a);
        const s = STATUS[RESULT_KIND[res]];
        const marks = a.recs.filter((r) => r.body === "select-board" || r.body === "advisory");
        const label = `Article ${a.num}, ${a.title}. ${before ? "" : `${ACTION[a.outcome?.action ?? "unknown"].label}. `}`
          + marks.map((r) => `${r.body_name}: ${POSITION[r.position].label}`).join(", ");
        return (
          <li key={a.num}>
            <a href={`#art-${a.num}`} aria-label={label} title={a.title}
              className="flex flex-col items-center rounded-md border px-1 py-1 text-xs hover:bg-stone-50"
              style={before ? { borderColor: "#d6d3d1" } : { borderColor: s.color, borderStyle: res === "unknown" ? "dashed" : "solid" }}>
              <span className="flex items-center gap-0.5 font-medium tabular-nums">
                {a.num}{!before && <Icon name={res === "failed" ? "X" : s.icon} size={11} strokeWidth={2.5} className="" />}
              </span>
              <span className="flex gap-0.5 text-stone-500" aria-hidden>
                {marks.map((r) => <Icon key={r.body} name={POSITION[r.position].glyph} size={10} strokeWidth={2.5} />)}
              </span>
            </a>
          </li>
        );
      })}
    </ol>
  );
}

function ResultPill({ a }: { a: TmArticle }) {
  const res = resultOf(a);
  return <StatusPill kind={RESULT_KIND[res]} icon={res === "failed" ? "X" : undefined}>{ACTION[a.outcome?.action ?? "unknown"].label}</StatusPill>;
}

function ArticleCard({ a, research, before, docLink }: {
  a: TmArticle; research: boolean; before: boolean; docLink: (id: number, page?: number | null) => string;
}) {
  const kind = KIND_LABEL[a.kind] ?? KIND_LABEL.other;
  const aligned = alignment(a);
  const summary = a.warrant_summary ?? null;
  return (
    <article id={`art-${a.num}`} className="scroll-mt-28 rounded-lg border border-stone-200 bg-white px-4 py-3">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-sm text-stone-500">Art. {a.num}</span>
        <h3 className="font-semibold">{a.title}</h3>
        <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2 py-0.5 text-xs text-stone-700">
          <Icon name={kind.icon} size={12} />{kind.label}
        </span>
        {a.petition && a.kind !== "citizen_petition" && (
          <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2 py-0.5 text-xs text-stone-700"><Icon name="Users" size={12} />Citizen petition</span>
        )}
        {NEEDS[a.vote_required] && (
          <span className="inline-flex items-center gap-1 rounded-full border border-stone-300 px-2 py-0.5 text-xs text-stone-700">
            <Icon name="Scale" size={12} /><Term k="two-thirds-vote">{NEEDS[a.vote_required]}</Term>
          </span>
        )}
      </header>

      <div className="mt-1.5 space-y-1 text-sm text-stone-700">
        {a.amount_usd ? (
          <p><MoneyTag>{money(a.amount_usd)}</MoneyTag>
            {a.funding && <span className="text-stone-600"> from {a.funding === "free_cash" ? <Term k="free-cash">free cash</Term>
              : a.funding === "stabilization" ? <Term k="stabilization-fund">a stabilization fund</Term>
              : a.funding === "debt_exclusion" ? <Term k="debt-exclusion">borrowing outside the tax limit</Term>
              : FUNDING_LABEL[a.funding] ?? a.funding}</span>}
          </p>
        ) : null}
        {summary && <p className="leading-relaxed">{research || summary.length <= 420 ? summary : `${summary.slice(0, 400).replace(/\s+\S*$/, "")}…`}</p>}
        <p className="text-xs text-stone-500">
          {a.proposed_by && <>Proposed by {a.proposed_by}{a.warrant_doc_id ? " · " : ""}</>}
          {a.warrant_doc_id && <Link href={docLink(a.warrant_doc_id, a.warrant_page)} className="text-[var(--brand)] hover:underline">Read the article</Link>}
        </p>
        {research && a.warrant_text && (
          <details className="text-xs text-stone-600">
            <summary className="cursor-pointer">Article text as printed in the warrant</summary>
            <p className="mt-1 whitespace-pre-line rounded bg-stone-50 p-2 leading-relaxed">{a.warrant_text.length > 2500 ? `${a.warrant_text.slice(0, 2500)}…` : a.warrant_text}</p>
          </details>
        )}
      </div>

      {a.recs.length > 0 && (
        <div className="mt-3">
          <h4 className="text-xs font-medium uppercase tracking-wide text-stone-500">What the boards recommend</h4>
          <ul className="mt-1 divide-y divide-stone-100 text-sm">
            {a.recs.map((r) => <RecRow key={r.body} r={r} a={a} research={research} docLink={docLink} />)}
          </ul>
        </div>
      )}

      {!before && (
        <div className="mt-3 border-t border-stone-100 pt-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <ResultPill a={a} />
            {a.outcome && <OutcomeLine o={a.outcome} />}
          </div>
          {a.outcome && <CountBar o={a.outcome} required={a.vote_required} />}
          {a.outcome?.note && <p className="mt-1.5 text-stone-700">{a.outcome.note}</p>}
          {research && a.outcome && (a.outcome.motion_differs || a.outcome.amendments.length > 0) && (
            <details className="mt-1.5 text-xs text-stone-600">
              <summary className="cursor-pointer">
                {[a.outcome.motion_differs && "The motion as made", a.outcome.amendments.length > 0
                  && `${a.outcome.amendments.length} amendment${a.outcome.amendments.length === 1 ? "" : "s"}`].filter(Boolean).join(" and ")}
              </summary>
              {a.outcome.motion_differs && a.outcome.motion && (
                <p className="mt-1 rounded bg-stone-50 p-2 leading-relaxed">{a.outcome.motion.length > 900 ? `${a.outcome.motion.slice(0, 900)}…` : a.outcome.motion}</p>
              )}
              {a.outcome.amendments.length > 0 && (
                <ul className="mt-1 space-y-1">
                  {a.outcome.amendments.map((m, i) => (
                    <li key={i} className="flex gap-1.5">
                      <Icon name={m.result === "passed" ? "Check" : m.result === "failed" ? "X" : "Minus"} size={13} strokeWidth={2.25} className="mt-0.5 shrink-0" />
                      <span><span className="font-medium">{m.result === "passed" ? "Passed" : m.result === "failed" ? "Failed" : "Result not given"}</span>
                        {m.yes != null && m.no != null ? ` ${m.yes} to ${m.no}` : ""}{m.method === "clicker" ? " by clicker" : ""}
                        {m.what ? <>: {m.what.length > 300 ? `${m.what.slice(0, 300)}…` : m.what}</> : null}</span>
                    </li>
                  ))}
                </ul>
              )}
            </details>
          )}
          {a.outcome?.next_steps?.length ? (
            <ul className="mt-1 text-stone-700">
              {a.outcome.next_steps.map((s, i) => (
                <li key={i} className="flex items-center gap-1.5"><Icon name="ArrowRight" size={13} className="text-stone-500" />{s.what}
                  {s.date ? ` · ${new Date(s.date + "T12:00:00").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}` : ""}</li>
              ))}
            </ul>
          ) : null}
          {aligned.length > 0 && (
            <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-stone-600">
              <span>The town&apos;s vote</span>
              {aligned.map((x) => (
                <span key={x.body} className="inline-flex items-center gap-1">
                  <Icon name={x.agreed ? "Check" : "X"} size={13} strokeWidth={2.25} />
                  {x.agreed ? "matched" : "went against"} the {x.body_name}
                </span>
              ))}
            </p>
          )}
        </div>
      )}

      {!before && a.debate.length > 0 && <Debate points={a.debate} research={research} />}

      {a.topic_id && (
        <p className="mt-2 text-xs"><Link href={`/topics/${a.topic_id}`} className="inline-flex items-center gap-1 text-[var(--brand)] hover:underline">
          <Icon name="ArrowRight" size={12} />{a.topic_title ?? a.topic_id}</Link></p>
      )}
    </article>
  );
}

const STANCE = [
  { key: "for", label: "For", icon: "Check" }, { key: "against", label: "Against", icon: "X" },
  { key: "question", label: "Questions and concerns", icon: "CircleHelp" }, { key: "neutral", label: "Information", icon: "Minus" },
] as const;

const MOTION = { amendment: "On an amendment", postpone: "On postponing", refer: "On sending it back", other: "On a motion" } as const;

/** What was said for and against, from the recording. Simple names roles; Research adds names and the words said. */
function Debate({ points, research }: { points: TmPoint[]; research: boolean }) {
  const groups = STANCE.map((s) => ({ ...s, items: points.filter((p) => p.stance === s.key) })).filter((g) => g.items.length);
  const onArticle = points.filter((p) => p.motion === "article");
  if (!groups.length) return null;
  return (
    <details className="mt-3 border-t border-stone-100 pt-2 text-sm" open={research && points.length <= 6}>
      <summary className="cursor-pointer font-medium text-[var(--brand)]">
        What was said
        <span className="ml-2 font-normal text-stone-600">
          {[...STANCE.map((s) => [onArticle.filter((p) => p.stance === s.key).length, s.label.toLowerCase()] as const).filter(([n]) => n).map(([n, l]) => `${n} ${n === 1 && l === "questions and concerns" ? "question or concern" : l}`),
            points.length > onArticle.length && `${points.length - onArticle.length} on amendments or postponing`].filter(Boolean).join(" · ")}
        </span>
      </summary>
      {groups.map((g) => (
        <div key={g.key} className="mt-2">
          <h4 className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-stone-500">
            <Icon name={g.icon} size={13} strokeWidth={2.25} />{g.label}
          </h4>
          <ul className="mt-1 space-y-1.5">
            {g.items.map((p, i) => (
              <li key={i}>
                <p className="text-stone-800">
                  {p.motion !== "article" && <span className="mr-1.5 rounded bg-stone-100 px-1.5 py-0.5 text-xs text-stone-700">{MOTION[p.motion]}</span>}
                  {p.point}
                </p>
                <p className="text-xs text-stone-500">
                  {speakerRole(p)}{research && p.name ? ` · ${p.name}` : ""}
                  {p.video_id && p.time && <> · <a {...seekLink(p.video_id, toSeconds(p.time))} className="text-[var(--brand)] hover:underline">{p.time}</a></>}
                </p>
                {research && p.quote && <p className="text-xs italic text-stone-600">&ldquo;{p.quote}&rdquo;</p>}
              </li>
            ))}
          </ul>
        </div>
      ))}
      <p className="mt-2 text-xs text-stone-500">Picked from the recording by AI; the time plays the words. It may not include every speaker.</p>
    </details>
  );
}

function RecRow({ r, a, research, docLink }: { r: TmRec; a: TmArticle; research: boolean; docLink: (id: number, page?: number | null) => string }) {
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
function VoteCount({ r }: { r: { yes: number | null; no: number | null; abstain: number | null } }) {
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

const METHOD: Record<string, string> = {
  voice: "voice vote", show_of_hands: "show of hands", standing_count: "standing count", clicker: "clicker vote",
  secret_ballot: "secret ballot", unanimous: "unanimous",
};

function OutcomeLine({ o }: { o: TmOutcome }) {
  const how = o.action === "consent" ? "on the consent list, with no debate"
    : o.method ? METHOD[o.method]
    : o.declared ? `the Moderator declared ${o.threshold === "two_thirds" ? "two thirds" : o.threshold === "majority" ? "a majority" : "the vote"}`
    : null;
  const bits = [how, o.certified ? "Town Clerk's minutes" : o.source_kind === "transcript" ? "from the recording" : null].filter(Boolean);
  return bits.length ? <span className="text-stone-600">{bits.join(" · ")}</span> : null;
}

/** The vote as a bar: for and against, with the line the article had to clear. */
function CountBar({ o, required }: { o: TmOutcome; required: string }) {
  if (o.yes == null || o.no == null || o.yes + o.no === 0) return null;
  const total = o.yes + o.no;
  const need = needed(o, required);
  const frac = { two_thirds: 2 / 3, four_fifths: 4 / 5, nine_tenths: 9 / 10 }[(o.threshold ?? required) as string] ?? 0.5;
  return (
    <div className="mt-2 max-w-md">
      <div className="relative flex h-3 overflow-hidden rounded" role="img" aria-label={`${o.yes} for, ${o.no} against; ${need} needed`}>
        <span style={{ width: `${(o.yes / total) * 100}%`, background: STATUS.done.color }} />
        <span style={{ width: `${(o.no / total) * 100}%`, background: STATUS.urgent.color }} />
        <span className="absolute inset-y-0 border-l-2 border-dashed border-stone-900" style={{ left: `${frac * 100}%` }} />
      </div>
      <div className="mt-0.5 flex justify-between text-xs tabular-nums text-stone-600" aria-hidden>
        <span>{o.yes} for</span><span>{need} needed</span><span>{o.no} against</span>
      </div>
    </div>
  );
}
