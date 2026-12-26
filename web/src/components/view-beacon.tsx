"use client";

import { useEffect } from "react";

/** Tells the server a topic page was read (once per page load). Where the reader came from is sent as a path only. */
export function ViewBeacon({ topicId }: { topicId: string }) {
  useEffect(() => {
    if ("touring" in document.documentElement.dataset) return;   // the walkthrough opened it (components/tour.tsx), not a reader
    let from: string | null = null;
    try {
      const r = document.referrer ? new URL(document.referrer) : null;
      from = r && r.origin === location.origin ? r.pathname : null;
    } catch { /* no referrer */ }
    fetch("/api/view", { method: "POST", headers: { "content-type": "application/json" }, keepalive: true,
      body: JSON.stringify({ topic_id: topicId, from }) }).catch(() => {});
  }, [topicId]);
  return null;
}

/** On admin pages: mark this browser so its topic reads are never counted. */
export function NoViewMark() {
  useEffect(() => {
    if (!document.cookie.includes("noview=")) document.cookie = "noview=1; path=/; max-age=31536000; samesite=lax";
  }, []);
  return null;
}
