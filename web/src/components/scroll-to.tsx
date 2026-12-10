"use client";
import { useEffect } from "react";

/** Scroll to an element once it exists. Pages that stream in (Suspense) miss the browser's own #anchor jump. */
export function ScrollTo({ id }: { id: string }) {
  useEffect(() => {
    document.getElementById(id)?.scrollIntoView({ block: "center" });
  }, [id]);
  return null;
}
