import { More } from "@/components/more";
import { LineChart } from "@/components/line-chart";
import { Section } from "@/components/ui";
import { Icon } from "@/components/visual";
import {
  DESE_DATASETS, HOME, reasonLabel, schoolYear, studentsFinding, type StudentsDoing, type YearPt,
} from "@/lib/state-data";

const SCHOOLS = ["Woodward", "Finn", "Neary", "Trottier"];
const pts = (p: YearPt[]) => p.map((x) => ({ label: schoolYear(x.year), value: x.value }));
const at = (p: YearPt[] | undefined, y: number) => p?.find((x) => x.year === y)?.value;
const f1 = (n: number | undefined) => (n === undefined ? "—" : `${n.toFixed(1)}%`);

function Source({ items }: { items: (keyof typeof DESE_DATASETS)[] }) {
  return (
    <p className="mt-3 text-xs text-stone-500">
      Source: {items.map((k, i) => (
        <span key={k}>{i ? "; " : ""}<a className="underline" href={DESE_DATASETS[k].url} target="_blank" rel="noreferrer">{DESE_DATASETS[k].name}</a></span>
      ))}. Years are school years, so 2025-26 means the year ending June 2026.
    </p>
  );
}

/** "How students are doing": absence, who the students are, spending against the state minimum, where residents enroll. */
export function StudentsDoingSection({ d, research }: { d: StudentsDoing; research: boolean }) {
  const finding = studentsFinding(d);
  const abs = d.absence.get(HOME) ?? [];
  const absYears = [...new Set([...d.absence.values()].flat().map((p) => p.year))].sort((a, b) => a - b).slice(-6);
  const groupYears = [...new Set([...d.firstLang, ...d.el, ...d.swd, ...d.lowIncome, ...d.highNeeds].map((p) => p.year))].sort((a, b) => a - b).slice(-6);
  const nssNow = d.nss.pct.at(-1);
  const rows = d.resident?.rows ?? [];
  const shownRows = research ? rows : rows.slice(0, 5);

  return (
    <Section id="doing" title="How students are doing">
      {finding && <p className="mb-4 max-w-3xl text-base leading-relaxed text-stone-800">{finding}</p>}

      <div className="grid gap-6 lg:grid-cols-2">
        {abs.length > 1 && (
          <LineChart title="Students who miss a lot of school" subtitle="Share of Southborough students absent 10% or more of the school year" points={pts(abs)} fmt="pct" zeroBased
            source={research ? DESE_DATASETS.absence.name : undefined}
            help={{ what: "Chronic absence means missing 10% or more of the days a student was enrolled, about 18 days in a 180-day year, for any reason, excused or not. This is the share of the district's students who did.", why: "Students who miss that much fall behind more often, and the state tracks it as an early warning. Many districts saw it jump after 2020.", lean: "up-bad", upMeans: "more students missing school", downMeans: "fewer students missing school" }} />
        )}
        {d.firstLang.length > 1 && (
          <LineChart title="First language not English vs. English learners" subtitle="Share of Southborough students" fmt="pct"
            points={pts(d.firstLang)} secondary={d.el.length > 1 ? { name: "English learners", points: pts(d.el), gap: "students already fluent in English" } : undefined}
            source={research ? DESE_DATASETS.populations.name : undefined}
            help={{ what: "The upper line is students whose first language is not English. The lower line is the part of them the state counts as English learners, who are still being taught English. The shaded gap is students who grew up speaking another language and are already fluent in English.", why: "English learners need extra teaching staff and services, so this share shapes part of the school budget.", lean: "neutral" }} />
        )}
      </div>

      {rows.length > 0 && d.resident && (
        <div className="mt-6 rounded-lg border border-stone-200 bg-white p-4">
          <p className="flex items-center gap-1.5 font-medium text-stone-900"><Icon name="School" size={16} className="text-[var(--brand)]" />Where Southborough&apos;s public school students enroll</p>
          <p className="text-sm text-stone-500">{schoolYear(d.resident.year)}: {d.resident.total.toLocaleString("en-US")} students who live in town. Private and home-schooled students are not counted.</p>
          <ResidentTable rows={shownRows} />
          {!research && rows.length > 5 && (
            <More count={rows.length - 5} noun="enrollment lines" label={`Show ${rows.length - 5} more`}>
              <ResidentTable rows={rows.slice(5)} />
            </More>
          )}
          {research && <Source items={["resident"]} />}
        </div>
      )}

      {research && (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          {d.swd.length > 1 && (
            <LineChart title="Students with disabilities" subtitle="Share of Southborough students" points={pts(d.swd)} fmt="pct" source={DESE_DATASETS.populations.name}
              help={{ what: "Students who have an individualized education program (IEP) for a disability, as a share of all students.", why: "Special education is among the fastest-growing school costs, and tuition for out-of-district placements can be very high per child.", lean: "neutral" }} />
          )}
          {d.nss.pct.length > 1 && (
            <LineChart title="Spending against the state's required minimum" subtitle="Net school spending as a percent of the required minimum" points={pts(d.nss.pct)} fmt="pct" source={DESE_DATASETS.nss.name}
              help={{ what: "The state sets a minimum each district must spend on its schools each year, based on its enrollment and wealth. 100% means spending exactly the minimum; 150% means spending half again as much. Net school spending counts the district's budget plus school costs that sit in the town budget, such as employee benefits.", why: "It shows how much more than the legal floor the town chooses to put into its schools.", lean: "neutral" }} />
          )}
        </div>
      )}

      {nssNow && (
        <p className="mt-4 max-w-3xl text-sm text-stone-700">
          <span className="font-medium">Net school spending against the state minimum.</span> The state sets a minimum each district must spend on its schools; 100% means exactly the minimum.
          Southborough spent {nssNow.value.toFixed(0)}% of it in {schoolYear(nssNow.year)}
          {d.nss.actual.at(-1) && d.nss.required.at(-1) ? <> ({`$${Math.round(d.nss.actual.at(-1)!.value).toLocaleString("en-US")}`} spent against {`$${Math.round(d.nss.required.at(-1)!.value).toLocaleString("en-US")}`} required)</> : null}.
          {" "}The state publishes this a few years late, so the latest year is older than the rest of this page.
        </p>
      )}

      {research && absYears.length > 0 && (
        <div className="mt-6 overflow-x-auto rounded-lg border border-stone-200 bg-white p-4">
          <p className="font-medium text-stone-900">Chronic absence, district and each K-8 school</p>
          <table className="mt-2 w-full text-sm tabular-nums">
            <thead><tr className="border-b border-stone-200 text-left text-xs text-stone-500"><th className="py-1.5 pr-3 font-medium">School</th>{absYears.map((y) => <th key={y} className="pr-3 font-medium">{schoolYear(y)}</th>)}</tr></thead>
            <tbody>
              {[[HOME, "District (PreK-8)"], ...SCHOOLS.map((s) => [s, s])].filter(([k]) => d.absence.has(k)).map(([k, label]) => (
                <tr key={k} className="border-b border-stone-100"><td className="py-1.5 pr-3">{label}</td>{absYears.map((y) => <td key={y} className="pr-3">{f1(at(d.absence.get(k), y))}</td>)}</tr>
              ))}
            </tbody>
          </table>
          <Source items={["absence"]} />
        </div>
      )}

      {research && groupYears.length > 0 && (
        <div className="mt-6 overflow-x-auto rounded-lg border border-stone-200 bg-white p-4">
          <p className="font-medium text-stone-900">Who the students are, share of all Southborough students</p>
          <table className="mt-2 w-full text-sm tabular-nums">
            <thead><tr className="border-b border-stone-200 text-left text-xs text-stone-500"><th className="py-1.5 pr-3 font-medium">Group</th>{groupYears.map((y) => <th key={y} className="pr-3 font-medium">{schoolYear(y)}</th>)}</tr></thead>
            <tbody>
              {([["First language not English", d.firstLang], ["English learners", d.el], ["Students with disabilities", d.swd],
                ["Low income", d.lowIncome], ["High needs", d.highNeeds]] as [string, YearPt[]][]).filter(([, p]) => p.length).map(([label, p]) => (
                <tr key={label} className="border-b border-stone-100"><td className="py-1.5 pr-3">{label}</td>{groupYears.map((y) => <td key={y} className="pr-3">{f1(at(p, y))}</td>)}</tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-stone-500">&quot;High needs&quot; is the state&apos;s combined count of students with disabilities, English learners and low-income students (each student once). Low-income figures start in 2022 because the state changed how it counts them.</p>
          <Source items={["populations"]} />
        </div>
      )}
    </Section>
  );
}

function ResidentTable({ rows }: { rows: { reason: string; district: string; count: number }[] }) {
  return (
    <table className="mt-3 w-full text-sm tabular-nums">
      <thead><tr className="border-b border-stone-200 text-left text-xs text-stone-500"><th className="py-1.5 pr-3 font-medium">How they enroll</th><th className="pr-3 font-medium">District or school</th><th className="text-right font-medium">Students</th></tr></thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className={`border-b border-stone-100 ${r.district === HOME ? "bg-sky-50" : ""}`}>
            <td className="py-1.5 pr-3">{reasonLabel(r.reason)}</td><td className="pr-3">{r.district === "Northboro-Southboro" ? "Algonquin (Northboro-Southboro regional, 9-12)" : r.district}</td>
            <td className="text-right">{r.count.toLocaleString("en-US")}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
