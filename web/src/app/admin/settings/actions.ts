"use server";

import { refresh } from "next/cache";
import { FLAGS, setFlag, type FlagKey } from "@/lib/settings";

export async function saveFlag(form: FormData) {
  const key = String(form.get("key"));
  if (!(key in FLAGS)) return;
  await setFlag(key as FlagKey, form.get("on") === "true");
  refresh();
}
