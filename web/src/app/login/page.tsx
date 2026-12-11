import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getEditor } from "@/lib/auth";
import { sessionSecret } from "@/lib/session";
import { Loading } from "@/components/ui";
import { LoginForm } from "./form";

export const metadata = { title: "Editor sign-in", robots: { index: false } };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <Suspense fallback={<Loading />}>
      <Login searchParams={searchParams} />
    </Suspense>
  );
}

async function Login({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" && sp.next.startsWith("/") && !sp.next.startsWith("//") ? sp.next : "/admin";
  if (await getEditor()) redirect(next);
  return (
    <div className="mx-auto max-w-sm space-y-6 py-10">
      <div>
        <h1 className="font-display text-2xl font-semibold text-[var(--brand-ink)]">Editor sign-in</h1>
        <p className="mt-1 text-sm text-stone-600">For the people who run this site. Readers don&apos;t need an account.</p>
      </div>
      {sessionSecret() ? <LoginForm next={next} /> : (
        <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          Sign-in isn&apos;t set up yet: add <code>ADMIN_SESSION_SECRET</code> (32+ random characters) to the server&apos;s
          settings, then add an editor with <code>towndigest editors add</code>.
        </p>
      )}
    </div>
  );
}
