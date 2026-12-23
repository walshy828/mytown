import fs from "node:fs";
import path from "node:path";
import { cache } from "react";

/**
 * Town elections and ballot questions, built by `python -m towndigest.elections` from towns/<slug>/elections.yaml into
 * web/content/elections/elections.json. Winners and pass/fail are worked out there.
 */
export type Contest = {
  office: string; term?: string | null; seats: number; page: number; candidates: { name: string; votes: number }[];
  others: number; blanks: number; total: number; winners: string[]; contested: boolean;
};
export type Article = {
  title: string; meeting: string; date: string; num: number; action: string | null; doc: number | null; page: number | null;
};
export type Question = {
  about?: string; article: Article | null; /** asks to pay a borrowing outside the Proposition 2½ limit */ exclusion?: boolean; basis?: { text: string; meeting: number };
  num: string | null; page: number; text: string; yes: number; no: number; blanks: number; total: number; passed: boolean;
};
export type Election = {
  date: string; kind: "annual" | "special"; doc: number; page: number | null; ballots_cast: number | null;
  registered_voters: number | null; contests: Contest[]; questions: Question[];
};

export const ACTION_LABEL: Record<string, string> = {
  passed: "passed", passed_amended: "passed, amended", failed: "failed", postponed_indefinitely: "postponed",
};
/** "Question 2", or what there is to call it when the ballot prints no number. */
export const questionName = (num: string | null) =>
  num === "Non-binding" ? "Non-binding question" : num ? `Question ${num}` : "Ballot question";

export const getElections = cache((): Election[] => {
  const file = path.join(process.cwd(), "content", "elections", "elections.json");
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")).elections as Election[]) : [];
});

/** One row per candidate and per question. A leading = + - @ is quoted off so a spreadsheet won't run it. */
export function electionsCsv(elections: Election[], origin: string): string {
  const cell = (v: string | number | null) => {
    if (v === null) return "";
    const s = typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const head = ["date", "election", "type", "office_or_question", "candidate_or_answer", "votes", "won_or_passed", "total_votes", "ballots_cast", "source_page", "town_meeting_article", "town_meeting_vote"];
  const rows = elections.flatMap((e) => {
    const src = (page: number) => `${origin}/documents/${e.doc}?page=${page}`;
    const q = e.questions.flatMap((x) => (["yes", "no", "blanks"] as const).map((a) =>
      [e.date, e.kind, "ballot question", `${questionName(x.num)}: ${x.text}`, a, x[a], a === "yes" ? (x.passed ? "passed" : "failed") : null, x.total, e.ballots_cast, src(x.page),
        x.article ? `${x.article.meeting} ${x.article.date}, article ${x.article.num}` : null,
        x.article?.action ? ACTION_LABEL[x.article.action] ?? x.article.action : null]));
    const c = e.contests.flatMap((x) => [
      ...x.candidates.map((p) => [e.date, e.kind, "office", x.office, p.name, p.votes, x.winners.includes(p.name) ? "won" : null, x.total, e.ballots_cast, src(x.page)]),
      [e.date, e.kind, "office", x.office, "(other write-ins)", x.others, null, x.total, e.ballots_cast, src(x.page)],
      [e.date, e.kind, "office", x.office, "(blank)", x.blanks, null, x.total, e.ballots_cast, src(x.page)],
    ]);
    return [...q, ...c];
  });
  return `\ufeff${[head.join(","), ...rows.map((r) => head.map((_, i) => cell(r[i] ?? null)).join(","))].join("\r\n")}\r\n`;
}
