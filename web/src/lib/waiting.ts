import "server-only";
import { INFLATION } from "./borrowing";
import { amountOf } from "./borrowing-shared";
import { getMoneyPlan } from "./money-plan";
import { compare } from "./waiting-shared";

/** The link a topic page shows to /borrowing/waiting, when its project is one the page can try. */
export function waitingPageForTopic(topicId: string): { href: string; label: string; note: string }[] {
  const plan = getMoneyPlan(), w = plan?.capital.waiting, p = plan?.capital.proposed.projects.find((x) => x.topic === topicId && w?.projects.includes(x.id));
  if (!p || !w) return [];
  const href = `/borrowing/waiting?project=${p.id}`, label = "Build now, or wait? See what waiting costs";
  if (p.id !== w.opens.project) return [{ href, label, note: "Change how long the town waits and how fast building prices rise." }];
  const years = w.opens.later - w.opens.now, cost = amountOf(p), growth = w.price.find((x) => x.id === w.start.price)!.pct;
  const say = (id: string) => { const s = w.share.find((x) => x.id === id)!.pct, d = compare({ cost, years, growth, share: s }, INFLATION).diff; return `$${(Math.abs(d) / 1e6).toFixed(1)}M ${d > 0 ? "more" : "less"} if the state pays ${s}%`; };
  return [{ href, label, note: `Waiting ${years} years for state money could cost the town ${say("draft")}, or ${say("last")}, with prices up ${growth}% a year. Our estimate.` }];
}
