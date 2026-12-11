"use client";

import { useActionState } from "react";
import { Icon } from "@/components/visual";
import { login } from "./actions";

const input = "mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm";

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(login, null);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="next" value={next} />
      <label className="block text-sm font-medium text-stone-700">Email
        <input name="email" type="email" autoComplete="username" required className={input} />
      </label>
      <label className="block text-sm font-medium text-stone-700">Password
        <input name="password" type="password" autoComplete="current-password" required className={input} />
      </label>
      {state && <p role="alert" className="flex items-center gap-1.5 text-sm text-red-700"><Icon name="TriangleAlert" size={14} />{state.message}</p>}
      <button disabled={pending} className="inline-flex items-center gap-1.5 rounded-md bg-[var(--brand)] px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
        <Icon name="LogIn" size={15} />{pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
