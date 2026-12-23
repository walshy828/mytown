import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { AdviceMark, AiNote, ArticleLine, dollars, Money, ResultPill, SAYS, VoteBar } from "@/components/article-story";
import { DateLeaf } from "@/components/date-leaf";
import { Fold } from "@/components/fold";
import { Debate, debateGist, RecRow, VoteCount } from "@/components/town-meeting";
import { fmtDate, Loading } from "@/components/ui";
import { SimpleFoot } from "@/components/view";
import { AreaMark, BodyIcon, Icon, IconHeading, StatusPill } from "@/components/visual";
import { type Area, getAreas } from "@/lib/areas";
import { questionName } from "@/lib/elections";
import { type CardPoint, getTownArticle, type TownArticle } from "@/lib/town-article";
import { alignment, changes, KIND_LABEL, NEEDS, POSITION, SOURCE_LABEL, speakerRole, type TmArticle, type TmPoint } from "@/lib/town-meeting";
import { articleHref, resultOf, SOURCE_NAME, type RecordRow } from "@/lib/town-record-shared";
import type { IconName } from "@/lib/visual";
import { getView } from "@/lib/view";

type Props = PageProps<"/town-meeting/[meeting]/[num]">;

async function read(params: Props["params"]) {
  const { meeting, num } = await params;
  return /^[a-z]{3}-\d{4}-\d\d-\d\d$/.test(meeting) && /^\d{1,3}$/.test(num) ? getTownArticle(meeting, Number(num)) : null;
}

export async function generateMetadata({ params }: Props) {
  const a = await read(params);
  return a ? { title: `${a.row.title} (${a.row.meeting_date.slice(0, 4)} Town Meeting, Article ${a.row.num})`, description: a.card?.bottom_line } : {};
}

/** One warrant article, start to finish (docs/town-article-design.md): what it is, who backed it, how it came out, why. */
export default function ArticlePage({ params }: Props) {
  return (
    <Suspense fallback={<Loading />}>
      <Article params={params} />
    </Suspense>
  );
}

const long = (d: string) => fmtDate(d, { month: "long", day: "numeric", year: "numeric" });

async function Article({ params }: { params: Props["params"] }) {
  await connection();
  const [t, areas, view] = await Promise.all([read(params), getAreas(), getView()]);
  if (!t) notFound();
  const { row: r, article: a, card } = t;
  const research = view === "research";
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const before = !r.action && r.meeting_date >= today;
  const area = areas.find((x) => x.area_id === r.area_id);
  const at = t.siblings.findIndex((x) => x.num === r.num);
  const kind = KIND_LABEL[r.kind] ?? KIND_LABEL.other;

  return (
    <div className="space-y-6">
      <nav aria-label="Where you are" className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-sm">
        <p className="min-w-0">
          <Link href="/town-meeting" className="text-[var(--brand)] hover:underline">Town Meeting articles</Link>
          <span aria-hidden className="mx-1.5 text-stone-400">›</span>
          <Link href={`/town-meeting?meeting=${r.tm_key}`} className="text-[var(--brand)] hover:underline">{r.meeting_title}, {fmtDate(r.meeting_date, { month: "long", year: "numeric" })}</Link>
        </p>
        <p className="flex items-center gap-4">
          <Step to={t.siblings[at - 1]} dir="back" />
          <Step to={t.siblings[at + 1]} dir="on" />
        </p>
      </nav>

      <header className="flex items-start gap-4">
        <DateLeaf date={r.meeting_date} weekday className="mt-1 max-sm:hidden" />
        <div className="min-w-0 max-w-4xl">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-stone-600">
            {area && <AreaMark area={area} size={22} />}
            <strong className="font-semibold text-stone-800">Article {r.num}</strong>
            <span>{long(r.meeting_date)}</span>
            <span className="inline-flex items-center gap-1"><Icon name={kind.icon} size={14} className="text-stone-500" />{kind.label}</span>
            {r.petition && r.kind !== "citizen_petition" && <span className="inline-flex items-center gap-1"><Icon name="Users" size={14} className="text-stone-500" />Citizen petition</span>}
          </p>
          <h1 className="mt-1 text-balance font-display text-2xl font-semibold leading-tight tracking-tight text-[var(--brand-ink)] md:text-3xl">{r.title}</h1>
          {card && <p className="mt-2 text-pretty text-lg leading-relaxed text-stone-700">{card.bottom_line}</p>}
        </div>
      </header>

      <Outcome t={t} before={before} />

      <div className="grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_19rem] [&>*]:min-w-0">
        <div className="space-y-8">
          {(card || a.warrant_summary) && (
            <Part icon="FileText" title="What it is">
              <p className="max-w-3xl leading-relaxed text-stone-800">{card?.what ?? a.warrant_summary}</p>
            </Part>
          )}
          {card && card.points.length > 0 && <Cases points={card.points} research={research} dissent={dissent(t)} />}
          <Meeting t={t} research={research} />
          {!before && a.debate.length > 0 && (
            <Fold sub id="said" title="What was said on the floor" gist={debateGist(a.debate)} open={research}><Debate points={a.debate} research={research} /></Fold>
          )}
          {t.tries && (
            <Part icon="History" title="This came up more than once">
              <p className="mb-2 text-sm text-stone-600">{t.tries.ask}: every time it went to Town Meeting.</p>
              <ul className="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200 bg-white">
                {t.tries.rows.map((x) => <ArticleLine key={x.tm_key + x.num} r={x} dated here={x.tm_key === r.tm_key && x.num === r.num} />)}
              </ul>
            </Part>
          )}
          {t.ballot.map(({ e, q }) => (
            <Part key={e.date + q.num} icon="Vote" title="Then it went to the ballot">
              <div className="max-w-xl rounded-2xl border border-stone-200 bg-white p-4">
                <p className="mb-3 flex flex-wrap items-center gap-2 text-sm text-stone-700">
                  <StatusPill kind={q.passed ? "done" : "urgent"} icon={q.passed ? undefined : "X"}>{q.passed ? "Passed" : "Failed"}</StatusPill>
                  <Link href={`/elections#q-${e.date}-${q.page}-${q.num ?? ""}`} className="text-[var(--brand)] hover:underline">{questionName(q.num)}, {long(e.date)}</Link>
                </p>
                <VoteBar yes={q.yes} no={q.no} />
              </div>
            </Part>
          ))}
          {research && a.recs.length > 0 && (
            <Part icon="Scale" title="What each board said, and where">
              <ul className="divide-y divide-stone-100 rounded-2xl border border-stone-200 bg-white px-4 py-1 text-sm">
                {a.recs.map((x) => <RecRow key={x.body} r={x} a={a} research docLink={(id, page) => `/documents/${id}${page ? `?page=${page}` : ""}`} />)}
              </ul>
            </Part>
          )}
          {a.warrant_text && (
            <Fold sub id="text" title="The article as printed in the warrant" gist={a.proposed_by && (research || !r.petition) ? `Proposed by ${a.proposed_by}` : undefined} open={research && a.warrant_text.length < 1500}>
              <p className="max-w-3xl whitespace-pre-line text-sm leading-relaxed text-stone-700">{a.warrant_text}</p>
              {a.warrant_summary && <p className="mt-3 max-w-3xl text-sm leading-relaxed text-stone-700"><strong>Summary printed with it:</strong> {a.warrant_summary}</p>}
            </Fold>
          )}
        </div>
        <Facts t={t} area={area} />
      </div>

      <div className="border-t border-stone-200 pt-3"><AiNote />
        {research && card && <p className="mt-1 text-xs text-stone-500">{card.by === "human" ? "Edited by hand" : "Written"} {long(card.written_at)}.</p>}
      </div>
      <SimpleFoot research={research} />
    </div>
  );
}

function Step({ to, dir }: { to?: RecordRow; dir: "back" | "on" }) {
  if (!to) return null;
  return (
    <Link href={articleHref(to)} title={to.title} className="whitespace-nowrap text-[var(--brand)] hover:underline max-sm:py-1.5">
      {dir === "back" && "← "}Article {to.num}{dir === "on" && " →"}
    </Link>
  );
}

function Part({ icon, title, children }: { icon: IconName; title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title}>
      <IconHeading icon={icon} className="mb-2 text-lg text-[var(--brand-ink)]">{title}</IconHeading>
      {children}
    </section>
  );
}

/** The road to the vote as one card: who proposed it, what each board advised, and what the town did. */
function Outcome({ t, before }: { t: TownArticle; before: boolean }) {
  const { row: r, article: a } = t;
  const res = resultOf(r), sides = alignment(a), off = sides.filter((x) => !x.agreed);
  const boards = a.recs.length ? a.recs : [];
  const missing = (["select-board", "advisory"] as const).filter((b) => !boards.some((x) => x.body === b));
  return (
    <section aria-label="Who backed it and how it came out" className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm lg:grid lg:grid-cols-[minmax(0,1fr)_22rem]">
      <ol className="flex flex-col justify-center divide-y divide-stone-100 px-4 py-1 md:px-5">
        <Rung mark={<Icon name="ScrollText" size={18} className="text-stone-500" />} name="Proposed by">
          <span>
            {a.proposed_by_body && <BodyIcon slug={a.proposed_by_body} size={15} className="mr-1.5 inline align-[-2px] text-stone-500" />}
            {r.petition && !a.proposed_by_body ? "Residents, by petition" : a.proposed_by ?? "not printed in the warrant"}
          </span>
        </Rung>
        {boards.map((x) => {
          const moved = changes(a, x.body);
          return (
            <Rung key={x.body} mark={<AdviceMark position={x.position} />} name={<><BodyIcon slug={x.body} size={15} className="mr-1.5 inline align-[-2px] text-stone-500" />{x.body_name}</>}>
              <span className="font-medium text-stone-900 first-letter:uppercase">{cap(SAYS[x.position])}</span>
              {(x.position === "support" || x.position === "not_support") && x.yes != null && x.no != null && <VoteCount r={x} />}
              {moved.length > 0 && <span className="text-sm text-stone-500">changed from {POSITION[moved[0].position].label.toLowerCase()} in the {SOURCE_LABEL[moved[0].source_kind]}</span>}
            </Rung>
          );
        })}
        {missing.map((b) => (
          <Rung key={b} mark={<AdviceMark position={null} />} name={<><BodyIcon slug={b} size={15} className="mr-1.5 inline align-[-2px] text-stone-500" />{b === "advisory" ? "Advisory Committee" : "Select Board"}</>}>
            <span className="text-stone-500">No advice printed</span>
          </Rung>
        ))}
      </ol>
      <div className="flex flex-col justify-center border-stone-200 bg-[var(--brand)]/[0.04] px-4 py-4 max-lg:border-t md:px-5 lg:border-l">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-stone-700"><Icon name="Landmark" size={15} className="text-[var(--brand)]" />{before ? "Town Meeting votes" : "What Town Meeting did"}</h2>
        {before ? <p className="mt-1.5 text-stone-800">{long(r.meeting_date)}. {NEEDS[a.vote_required] ? `${NEEDS[a.vote_required]} of the votes.` : ""}</p> : (
          <>
            <p className="mt-2"><ResultPill r={r} className="!px-3 !py-1 !text-base" /></p>
            {r.yes != null && r.no != null && <div className="mt-3"><VoteBar yes={r.yes} no={r.no} threshold={r.threshold} setAside={res === "postponed"} /></div>}
            {how(a) && <p className="mt-2 text-sm text-stone-600">{how(a)}</p>}
            {sides.length > 0 && <p className="mt-2 text-sm text-stone-700">
              {off.length === 0 ? `The vote went the way ${sides.length > 1 ? "the boards" : `the ${sides[0].body_name}`} advised.`
                : `The vote went against the ${off.map((x) => x.body_name).join(" and the ")}.`}</p>}
          </>
        )}
      </div>
    </section>
  );
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** How it was voted, in words, when there is more than the count. */
function how(a: TmArticle): string | null {
  const o = a.outcome;
  if (!o) return null;
  if (o.action === "consent") return "Passed together with other articles, with no debate.";
  const by: Record<string, string> = { voice: "By voice vote", show_of_hands: "By a show of hands", standing_count: "By a standing count", clicker: "By electronic clickers", secret_ballot: "By secret ballot", unanimous: "Unanimous" };
  const need = o.threshold && o.threshold !== "majority" ? `needed ${o.threshold.replace("_", " ")}` : null;
  const parts = [o.method ? by[o.method] : null, o.declared && o.yes == null ? "as declared by the Moderator, no count" : null, need].filter(Boolean) as string[];
  return parts.length ? `${cap(parts.join(", "))}.` : o.yes == null && ACTIONS_WITH_VOTE.has(o.action) ? "No count was recorded." : null;
}
const ACTIONS_WITH_VOTE = new Set(["passed", "passed_amended", "failed"]);

function Rung({ mark, name, children }: { mark: React.ReactNode; name: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-center gap-x-3 py-2.5 sm:grid-cols-[1.5rem_13rem_minmax(0,1fr)]">
      <span className="grid place-items-center">{mark}</span>
      <span className="text-sm text-stone-600">{name}</span>
      <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-stone-800 max-sm:col-start-2">{children}</span>
    </li>
  );
}

/** What to say when somebody was against it and the record gives no reason: null = nobody was, as far as it shows. */
function dissent({ row: r, article: a }: TownArticle): string | null {
  const res = resultOf(r);
  if (r.no && res !== "postponed") return `${r.no.toLocaleString("en-US")} ${r.no === 1 ? "person" : "people"} voted no. The record doesn't give their reasons.`;
  if (res === "failed") return "It failed, but the record doesn't give the reasons against it.";
  const no = a.recs.filter((x) => x.position === "not_support").map((x) => x.body_name);
  return no.length ? `The ${no.join(" and the ")} opposed it. The record doesn't give the reason.` : null;
}

/** The case for beside the case against. A side is never made up: with no objection on record there is only one card. */
function Cases({ points, research, dissent }: { points: CardPoint[]; research: boolean; dissent: string | null }) {
  const side = (s: "for" | "against") => points.filter((p) => p.side === s);
  const both = side("against").length > 0 || !!dissent;
  const one = (s: "for" | "against", title: string, none: string) => {
    const mine = side(s);
    return (
      <div className="min-w-0 rounded-2xl border border-stone-200 bg-white p-4 md:p-5">
        <h3 className="flex items-center gap-2 font-semibold text-stone-900"><AdviceMark position={s === "for" ? "support" : "not_support"} size={20} />{title}</h3>
        {mine.length === 0 ? <p className="mt-2 text-sm text-stone-500">{none}</p> : (
          <ul className="mt-3 space-y-3">
            {mine.map((p, i) => (
              <li key={i}>
                <p className="leading-snug text-stone-800">{p.point}</p>
                {research && p.quote && <p className="mt-0.5 text-sm italic text-stone-600">&ldquo;{p.quote}&rdquo;</p>}
                <p className="mt-0.5 text-xs text-stone-500"><Source p={p} link={research} /></p>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  };
  return (
    <section aria-label="For and against" className={`grid items-start gap-4 ${both ? "md:grid-cols-2" : ""}`}>
      {one("for", "The case for", "The record doesn't give the reasons for it.")}
      {both && one("against", "The case against", dissent ?? "")}
    </section>
  );
}

function Source({ p, link }: { p: CardPoint; link: boolean }) {
  const s = p.src;
  const [text, href] = s.kind === "debate"
    ? [`${speakerRole({ speaking_as: s.speaking_as, as_body: s.as_body, body_name: BODY[s.as_body ?? ""] ?? null, role: null } as TmPoint)}, at Town Meeting`, `/meetings/${s.meeting_id}`]
    : s.kind === "meeting" ? [`${s.board}, ${long(s.date)}`, `/meetings/${s.meeting_id}?item=${s.item}`]
    : [{ warrant: "The warrant", advisory: "Advisory Committee report", clerk: "Town Clerk's minutes" }[s.kind], s.doc_id ? `/documents/${s.doc_id}${s.page ? `?page=${s.page}` : ""}` : null];
  return link && href ? <Link href={href} className="text-[var(--brand)] hover:underline">{text}</Link> : <>{text}</>;
}
const BODY: Record<string, string> = { "select-board": "Select Board", advisory: "Advisory Committee", "planning-board": "Planning Board", "school-committee": "School Committee" };

/** The vote as a story, then what was changed and what follows. */
function Meeting({ t, research }: { t: TownArticle; research: boolean }) {
  const o = t.article.outcome, story = t.card?.vote_story;
  const amended = (o?.amendments ?? []).filter((m) => m.what && m.result);
  if (!story && !o?.note && !amended.length && !o?.next_steps?.length) return null;
  return (
    <Part icon="Landmark" title={t.row.action ? "What happened at the meeting" : "So far"}>
      <div className="max-w-3xl space-y-3 text-stone-800">
        {story && <p className="leading-relaxed">{story}</p>}
        {o?.note && (research || !story) && <p className="text-sm text-stone-600">{o.note}</p>}
        {research && amended.length > 0 && (
          <ul className="space-y-1.5 text-sm">
            {amended.map((m, i) => (
              <li key={i} className="flex gap-2">
                <AdviceMark position={m.result === "passed" ? "support" : "not_support"} size={16} />
                <span><strong className="font-medium">Amendment {m.result}{m.yes != null && m.no != null ? `, ${m.yes} to ${m.no}` : ""}:</strong> {m.what!.length > 300 ? `${m.what!.slice(0, 300)}…` : m.what}</span>
              </li>
            ))}
          </ul>
        )}
        {o?.next_steps?.map((s) => (
          <p key={s.what} className="flex items-start gap-1.5"><Icon name="ArrowRight" size={16} className="mt-1 text-[var(--brand)]" /><span><strong className="font-medium">Next:</strong> {s.what}{s.date ? `, ${long(s.date)}` : ""}</span></p>
        ))}
      </div>
    </Part>
  );
}

const USE: Record<string, string> = { spend: "", save: "into savings", limit: "spending cap", rescind: "cancelled" };

function Facts({ t, area }: { t: TownArticle; area?: Area }) {
  const { row: r, article: a } = t;
  const doc = (id: number, page?: number | null) => `/documents/${id}${page ? `?page=${page}` : ""}`;
  const link = "flex items-center gap-2 text-[var(--brand)] hover:underline max-sm:py-1";
  return (
    <aside aria-label="Money and documents" className="space-y-6 text-sm lg:border-l lg:border-stone-200 lg:pl-6">
      {t.money.length > 0 && (
        <div>
          <h2 className="mb-2 flex items-center gap-1.5 font-semibold text-stone-900"><Icon name="Banknote" size={16} className="text-[var(--brand)]" />Money</h2>
          {t.money.length === 1 ? <Money r={r} /> : (
            <ul className="space-y-1.5">
              {t.money.map((m, i) => (
                <li key={i} className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 text-stone-700">{m.what ? cap(m.what) : "Amount"}<span className="block text-xs text-stone-500">{[USE[m.use], SOURCE_NAME[m.source] && `from ${SOURCE_NAME[m.source]}`].filter(Boolean).join(", ")}</span></span>
                  <strong className="font-semibold tabular-nums text-stone-900">{dollars(m.amount)}</strong>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {(a.topic_id || area) && (
        <div>
          <h2 className="mb-2 font-semibold text-stone-900">More on this</h2>
          <ul className="space-y-1.5">
            {a.topic_id && <li><Link href={`/topics/${a.topic_id}`} className={link}><Icon name="ArrowRight" size={15} />{a.topic_title ?? a.topic_id}</Link></li>}
            {area && <li><Link href={`/town-meeting?area=${area.area_id}`} className={link}><AreaMark area={area} size={20} />Other articles about {area.title.toLowerCase()}</Link></li>}
          </ul>
        </div>
      )}
      <div>
        <h2 className="mb-2 font-semibold text-stone-900">Read it yourself</h2>
        <ul className="space-y-1.5">
          {a.warrant_doc_id && <li><Link href={doc(a.warrant_doc_id, a.warrant_page)} className={link}><Icon name="ScrollText" size={15} />The article in the warrant</Link></li>}
          {t.advisory_doc_ids.map((id, i) => <li key={id}><Link href={doc(id)} className={link}><Icon name="Calculator" size={15} />Advisory Committee report{t.advisory_doc_ids.length > 1 ? ` ${i + 1}` : ""}</Link></li>)}
          {r.doc_id && r.action && <li><Link href={doc(r.doc_id, r.page)} className={link}><Icon name="NotebookPen" size={15} />The vote in the Town Clerk&apos;s minutes</Link></li>}
          {r.meeting_id && <li><Link href={`/meetings/${r.meeting_id}#art-${r.num}`} className={link}><Icon name="Video" size={15} />The whole Town Meeting</Link></li>}
        </ul>
      </div>
    </aside>
  );
}
