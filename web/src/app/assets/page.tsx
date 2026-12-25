import Link from "next/link";
import { FamilyHead } from "@/components/family-tabs";
import { Fold, FoldLine } from "@/components/fold";
import { Card, Empty, PageHeader, Section } from "@/components/ui";
import { BodyIcon, Icon, IconHeading, StatusPill } from "@/components/visual";
import { FILL, getAssets, KIND, KIND_ORDER, LAND_SECTIONS, type Asset, type AssetKind, type Department, type Fact, type Gap, type LandSection, type Link as Cite } from "@/lib/assets";
import { getView } from "@/lib/view";

export const metadata = { title: "Town assets" };

const usd = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);
const gapId = (d: Department, k: AssetKind) => `gap-${d.id}-${k}`;
const factsId = (a: Asset) => `about-${a.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, "")}`;

function CiteLink({ c }: { c: Cite }) {
  const external = /^https?:/.test(c.href);
  return external
    ? <a href={c.href} className="text-[var(--brand)] hover:underline" rel="noreferrer">{c.label}</a>
    : <Link href={c.href} className="text-[var(--brand)] hover:underline">{c.label}</Link>;
}

function Stat({ icon, value, label, note }: { icon: "Truck" | "CircleDashed" | "PencilLine"; value: number; label: string; note: string }) {
  return (
    <div className="rounded-lg border border-stone-200 bg-white px-4 py-3">
      <div className="flex items-center gap-1.5 text-xs font-medium text-stone-500"><Icon name={icon} size={14} className="text-[var(--brand)]" />{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-stone-900">{value}</div>
      <div className="mt-0.5 text-xs text-stone-500">{note}</div>
    </div>
  );
}

/** One table per kind. A missing year or description shows as a dashed "needed" tag, the same look as a placeholder. */
function AssetTable({ kind, rows }: { kind: AssetKind; rows: Asset[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-stone-200 bg-stone-50 text-xs text-stone-500">
          <tr>
            <th className="px-3 py-2 font-medium">Name or unit</th>
            <th className="px-3 py-2 font-medium">Year</th>
            <th className="px-3 py-2 font-medium">{KIND[kind].whatLabel}</th>
            <th className="px-3 py-2 font-medium">Notes</th>
            <th className="px-3 py-2 font-medium">Source</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-100 align-top">
          {rows.map((a, i) => (
            <tr key={i}>
              <th scope="row" className="whitespace-nowrap px-3 py-2 font-medium text-stone-900">{a.name}</th>
              <td className="px-3 py-2 tabular-nums">{a.year ?? <StatusPill kind="open">Year needed</StatusPill>}</td>
              <td className="px-3 py-2">{a.what ?? <StatusPill kind="open">Needed</StatusPill>}</td>
              <td className="px-3 py-2 text-stone-600">{a.notes}</td>
              <td className="whitespace-nowrap px-3 py-2 text-xs"><CiteLink c={a.cite} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const sqft = (n: number) => `${new Intl.NumberFormat("en-US").format(n)} sq ft`;

/** Every building and site with an address, across departments, linking to its write-up. */
function Sites({ rows }: { rows: { a: Asset; d: Department }[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-stone-200 bg-white">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-stone-200 bg-stone-50 text-xs text-stone-500">
          <tr>
            <th className="px-3 py-2 font-medium">Building or site</th>
            <th className="hidden px-3 py-2 font-medium sm:table-cell">Address</th>
            <th className="px-3 py-2 font-medium">Built</th>
            <th className="hidden px-3 py-2 font-medium sm:table-cell">Size</th>
            <th className="hidden px-3 py-2 font-medium md:table-cell">What it is</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-100 align-top">
          {rows.map(({ a, d }) => (
            <tr key={`${d.id}-${a.name}`}>
              <th scope="row" className="px-3 py-2 font-medium">
                <a href={a.facts ? `#${factsId(a)}` : `#${d.id}`} className="flex items-start gap-1.5 text-[var(--brand)] hover:underline">
                  <Icon name={KIND[a.kind].icon} size={14} className="mt-0.5 shrink-0" />{a.name}
                </a>
                <span className="mt-0.5 block text-xs font-normal text-stone-500 sm:hidden">{[a.address, a.sqft ? sqft(a.sqft) : null].filter(Boolean).join(" · ")}</span>
              </th>
              <td className="hidden px-3 py-2 text-stone-600 sm:table-cell">{a.address}</td>
              <td className="px-3 py-2 tabular-nums">{a.kind === "building" ? a.year ?? <StatusPill kind="open">Year needed</StatusPill> : <span className="text-stone-500">Land</span>}</td>
              <td className="hidden whitespace-nowrap px-3 py-2 tabular-nums sm:table-cell">{a.sqft ? sqft(a.sqft) : <span className="text-stone-400">—</span>}</td>
              <td className="hidden px-3 py-2 text-stone-600 md:table-cell">{a.what}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Cited lines grouped under short headings. */
function FactGroups({ facts }: { facts: Fact[] }) {
  return (
    <div className="grid gap-x-8 gap-y-4 md:grid-cols-2">
      {[...new Set(facts.map((f) => f.group))].map((g) => (
        <div key={g}>
          <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">{g}</p>
          <ul className="mt-1 space-y-1.5 text-sm text-stone-700">
            {facts.filter((f) => f.group === g).map((f, i) => (
              <li key={i}>{f.text} <span className="text-xs">(<CiteLink c={f.cite} />)</span></li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

const acres = (n: number) => `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n)} ${n === 1 ? "acre" : "acres"}`;

/** Parks, fields and open land: one line each (name, acres, use) that opens to the rest, grouped by what the land is for. */
function Land({ rows, open }: { rows: Asset[]; open: boolean }) {
  return (
    <div>
      {(Object.keys(LAND_SECTIONS) as LandSection[]).map((s, n) => {
        const here = rows.filter((a) => a.section === s);
        if (!here.length) return null;
        const { title, trails } = LAND_SECTIONS[s];
        return (
          <Fold key={s} sub id={`land-${s}`} title={title} gist={`${here.length} listed`} open={open || n === 0}>
            <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200 bg-white text-sm">
              {here.map((a) => (
                <li key={a.name} id={factsId(a)} className="scroll-mt-28 px-3 py-2">
                  <FoldLine open={open} line={
                    <>
                      <span className="font-medium text-stone-900">{a.name}</span>
                      {a.acres ? <span className="ml-2 whitespace-nowrap tabular-nums text-stone-700">{acres(a.acres)}</span>
                        : !trails && <span className="ml-2"><StatusPill kind="open">Size needed</StatusPill></span>}
                      <span className="block text-stone-600">{a.what}</span>
                    </>
                  }>
                    <p className="text-xs text-stone-500">{a.address}{a.address && " · "}{a.notes}{a.notes && " · "}Source: <CiteLink c={a.cite} /></p>
                    {a.facts && <div className="mt-2"><FactGroups facts={a.facts} /></div>}
                  </FoldLine>
                </li>
              ))}
            </ul>
          </Fold>
        );
      })}
    </div>
  );
}

/** What is known about one building, grouped, each line with its source. */
function BuildingFacts({ a }: { a: Asset }) {
  return (
    <div id={factsId(a)} className="scroll-mt-24 rounded-lg border border-stone-200 bg-white px-4 py-3">
      <h4 className="flex items-center gap-2 text-sm font-semibold text-stone-900">
        <Icon name={KIND[a.kind].icon} size={15} className="text-[var(--brand)]" />{a.name}
      </h4>
      <p className="mt-0.5 text-xs text-stone-500">{[a.address, a.year && a.kind === "building" ? `built ${a.year}` : null, a.sqft ? sqft(a.sqft) : null].filter(Boolean).join(" · ")}</p>
      <div className="mt-2"><FactGroups facts={a.facts!} /></div>
    </div>
  );
}

/** The placeholder: what is missing, what we do know (cited), and how it gets filled. Dashed border = not listed yet. */
function GapCard({ d, g }: { d: Department; g: Gap }) {
  return (
    <div id={gapId(d, g.kind)} className="scroll-mt-24 rounded-lg border border-dashed border-stone-400 bg-stone-50/60 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill kind="open">{g.state === "empty" ? "Not listed yet" : "More to add"}</StatusPill>
        <span className="text-sm font-medium text-stone-800">{g.what ?? `${KIND[g.kind].plural} for the ${d.name}`}</span>
      </div>
      {g.known.length > 0 && (
        <div className="mt-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">What we do know</p>
          <ul className="mt-1 space-y-1 text-sm text-stone-700">
            {g.known.map((k, i) => (
              <li key={i}>{k.text} <span className="text-xs">(<CiteLink c={k.cite} />)</span></li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">How to fill it</p>
        <ul className="mt-1 space-y-0.5 text-sm text-stone-700">
          {g.fill.map((f) => (
            <li key={f}><span className="font-medium">{FILL[f].label}.</span> <span className="text-stone-600">{FILL[f].how}</span></li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function DepartmentSection({ d, open }: { d: Department; open: boolean }) {
  const kinds = KIND_ORDER.filter((k) => d.expects.includes(k) || d.assets.some((a) => a.kind === k) || d.gaps.some((g) => g.kind === k));
  const nGaps = d.gaps.length;
  return (
    <section id={d.id} className="scroll-mt-24">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2 border-b border-stone-200 pb-1">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-[var(--brand)]">
          <BodyIcon slug={d.slug} name={d.name} size={18} className="text-[var(--brand)]" />{d.name}
        </h2>
        <span className="flex items-center gap-2 text-xs text-stone-500">
          {d.assets.length} listed
          {nGaps > 0 && <StatusPill kind="open">{nGaps} {nGaps === 1 ? "gap" : "gaps"}</StatusPill>}
        </span>
      </div>
      <div className="space-y-5">
        {kinds.map((k) => {
          const rows = d.assets.filter((a) => a.kind === k);
          const gap = d.gaps.find((g) => g.kind === k);
          return (
            <div key={k} className="space-y-2">
              <IconHeading icon={KIND[k].icon} className="text-sm text-stone-800">{KIND[k].plural}</IconHeading>
              {k === "land" && <Land rows={rows.filter((a) => a.section)} open={open} />}
              {k === "land" && d.facts.length > 0 && (
                <div id={`${d.id}-money`} className="scroll-mt-24 rounded-lg border border-stone-200 bg-white px-4 py-3">
                  <h4 className="mb-2 flex items-center gap-2 text-sm font-semibold text-stone-900">
                    <Icon name="Banknote" size={15} className="text-[var(--brand)]" />Across all this land: upkeep, revenue and who else owns open space
                  </h4>
                  <FactGroups facts={d.facts} />
                </div>
              )}
              {rows.some((a) => !a.section) && <AssetTable kind={k} rows={rows.filter((a) => !a.section)} />}
              {rows.filter((a) => a.facts && !a.section).map((a) => <BuildingFacts key={a.name} a={a} />)}
              {gap && <GapCard d={d} g={gap} />}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default async function AssetsPage() {
  const open = (await getView()) === "research";
  const data = getAssets();
  if (!data) {
    return (
      <>
        <FamilyHead family="money" at="/assets" className="pb-4" />
        <PageHeader title="Town assets" />
        <Empty>The assets list has not been built yet. Run <code>python -m towndigest.assets</code> in the worker.</Empty>
      </>
    );
  }
  const { departments: depts, totals, ledger } = data;
  // Town buildings first, then schools, then works yards and grounds.
  const order = ["facilities", "schools", "public-works", "parks"];
  const rank = (d: Department) => (order.indexOf(d.id) + 1 || order.length + 1);
  const sites = [...depts].sort((x, y) => rank(x) - rank(y)).flatMap((d) => d.assets.filter((a) => a.address && !a.section).map((a) => ({ a, d })));
  const allGaps = depts.flatMap((d) => d.gaps.map((g) => ({ d, g })));
  return (
    <>
      <FamilyHead family="money" at="/assets" className="pb-4" />
      <PageHeader
        title="Town assets"
        intro="The vehicles, equipment, buildings and land the town owns, by department: what it is, the year, and notes. Where a list isn't public yet, a dashed box says what is missing and how to get it."
      />

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Stat icon="Truck" value={totals.assets} label="Listed so far" note="Each one cites where it came from" />
        <Stat icon="PencilLine" value={totals.details_needed} label="Listed, details needed" note="A year, size or description is missing" />
        <Stat icon="CircleDashed" value={totals.gaps} label="Gaps to fill" note="Nothing public found yet, or only part" />
      </div>

      <div className="mb-8 rounded-lg border border-stone-200 bg-white px-4 py-3 text-sm text-stone-700">
        <span className="mr-3 inline-flex items-center gap-1.5"><StatusPill kind="open">Not listed yet</StatusPill> a placeholder for a list we haven&apos;t found or filled</span>
        <span className="inline-flex items-center gap-1.5"><StatusPill kind="open">Year needed</StatusPill> listed, but a detail is missing</span>
      </div>

      <Link href="/assets/golf" className="mb-8 flex items-start gap-3 rounded-lg border border-stone-200 bg-white px-4 py-3 hover:border-stone-300">
        <Icon name="Trees" size={20} className="mt-0.5 text-[var(--brand)]" />
        <span className="text-sm text-stone-600">
          <span className="block font-semibold text-stone-900">Town golf course →</span>
          How the town bought it, who runs it, what it brings in and what is planned.
        </span>
      </Link>

      {sites.length > 0 && (
        <div className="mb-10">
          <Section title="Town buildings and sites">
            <Sites rows={sites} />
            <p className="mt-2 text-xs text-stone-500">Size is the town&apos;s own figure where it gives one, otherwise the assessor&apos;s. The two often differ; each write-up shows both, with sources.</p>
          </Section>
        </div>
      )}

      <div className="space-y-10">
        <Section title="Where the gaps are">
          <ul className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
            {allGaps.map(({ d, g }) => (
              <li key={gapId(d, g.kind)} className="flex items-start gap-2">
                <Icon name={KIND[g.kind].icon} size={15} className="mt-0.5 text-[var(--brand)]" />
                <span>
                  <a href={`#${gapId(d, g.kind)}`} className="hover:underline">
                    <span className="font-medium">{d.name}:</span> {KIND[g.kind].plural.toLowerCase()}
                  </a>
                  {g.state === "partial" && <span className="ml-1 text-xs text-stone-500">(partly listed)</span>}
                </span>
              </li>
            ))}
          </ul>
        </Section>

        {depts.map((d) => <DepartmentSection key={d.id} d={d} open={open} />)}

        {ledger && (
          <Section title="What the audited books say the town owns">
            <Card>
              <dl className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
                {ledger.lines.map((l) => (
                  <div key={l.label} className="flex items-baseline justify-between gap-4 border-b border-stone-100 pb-1">
                    <dt className="text-stone-600">{l.label}</dt>
                    <dd className="font-medium tabular-nums text-stone-900">{usd(l.amount)}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-3 text-xs text-stone-500">{ledger.note} <CiteLink c={ledger.cite} /></p>
            </Card>
          </Section>
        )}
      </div>
    </>
  );
}
