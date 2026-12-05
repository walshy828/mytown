import Link from "next/link";
import { Suspense } from "react";
import { Badge, Empty, fmtDate, Loading, PageHeader } from "@/components/ui";
import { getTopics } from "@/lib/dashboard";

export const metadata = { title: "Topics" };

export default function TopicsPage() {
  return (
    <div>
      <PageHeader title="Topics"
        intro="The ongoing issues in town, each with its history across meetings. A topic is created when it comes up in a meeting summary." />
      <Suspense fallback={<Loading />}>
        <List />
      </Suspense>
    </div>
  );
}

async function List() {
  const topics = await getTopics();
  if (!topics.length) return <Empty>No topics yet. They appear as meetings get AI summaries.</Empty>;
  return (
    <ul className="grid gap-3 md:grid-cols-2">
      {topics.map((t) => (
        <li key={t.topic_id}>
          <Link href={`/topics/${t.topic_id}`} className="block h-full rounded-lg border border-stone-200 bg-white p-4 hover:border-stone-300">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium">{t.title}</p>
              {t.status !== "open" && <Badge>{t.status}</Badge>}
            </div>
            {t.what_it_is && <p className="mt-1 text-sm text-stone-600">{t.what_it_is}</p>}
            <p className="mt-2 text-xs text-stone-500">
              {t.meetings} meeting{t.meetings === 1 ? "" : "s"}
              {t.last_date ? ` · last discussed ${fmtDate(t.last_date, { month: "short", day: "numeric" })}` : ""}
            </p>
          </Link>
        </li>
      ))}
    </ul>
  );
}
