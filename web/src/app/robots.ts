import type { MetadataRoute } from "next";

/** Keep crawlers out of the editors' pages, the JSON routes, and searches (each one is a database query). */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", disallow: ["/admin", "/login", "/api/", "/search", "/source"] } };
}
