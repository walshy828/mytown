import fs from "node:fs";
import type { NextConfig } from "next";
import { DEPARTMENTS } from "./src/lib/org";

/** A board's annual-report page is now part of its own page (docs/menus-and-boards-design.md §6). Same rule as `bodyHref` in lib/boards.ts. */
const boards: { slug: string; history: string | null }[] = JSON.parse(fs.readFileSync("content/government/boards.json", "utf8")).boards;
const departments = new Set(DEPARTMENTS.map((t) => t.id));
const moved = boards.filter((b) => b.history && !departments.has(b.history));

const dev = process.env.NODE_ENV === "development";
/**
 * What pages may load and who may frame them. Inline scripts stay allowed because pages are prerendered (a nonce would
 * turn that off). The outside hosts are the YouTube player and its still pictures (components/meeting-video.tsx).
 */
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://www.youtube.com${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data: https://i.ytimg.com",
  `connect-src 'self'${dev ? " ws:" : ""}`,
  "frame-src https://www.youtube.com https://www.youtube-nocookie.com",
  "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },   // YouTube's player needs the origin
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
        { key: "Strict-Transport-Security", value: "max-age=31536000" },   // browsers ignore it over plain http
      ] },
      // Uploaded pictures set a stricter policy of their own (app/api/upload).
      { source: "/((?!api/upload/).*)", headers: [{ key: "Content-Security-Policy", value: CSP }] },
    ];
  },
  output: "standalone",          // small Docker image (see web/Dockerfile)
  cacheComponents: true,
  partialPrefetching: true,
  // The Decisions page is retired (docs/headlines-and-navigation-design.md). Redirects live here, not in a page: a page
  // reading searchParams outside <Suspense> can't be prerendered. Query strings pass through (?q=, ?cal=grid).
  async redirects() {
    return [
      { source: "/decisions", has: [{ type: "query", key: "q" }], destination: "/headlines", permanent: true },
      { source: "/decisions", destination: "/calendar", permanent: true },
      // The goals page is retired (nearly every topic matched a goal); the Board's page links its goals document.
      { source: "/goals", destination: "/boards/select-board", permanent: false },
      ...["government", "departments"].flatMap((at) => moved.map((b) => ({ source: `/${at}/${b.history}`, destination: `/boards/${b.slug}#reports`, permanent: false }))),
      // Departments were /government until December 2026.
      { source: "/government", destination: "/departments", permanent: false },
      { source: "/government/:id", destination: "/departments/:id", permanent: false },
      { source: "/boards", has: [{ type: "query" as const, key: "show", value: "(elected|appointed|ad_hoc)" }], destination: "/who-serves#seats", permanent: false },
    ];
  },
  experimental: {
    // Admin uploads Databank exports through a Server Action (default limit 1 MB).
    serverActions: { bodySizeLimit: "25mb" },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
