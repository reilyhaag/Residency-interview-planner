import type { NextConfig } from "next";

/**
 * Sent on every response. The CSP only covers framing, plugins and <base> (same as doctor-tracker): a script-src
 * policy needs per-request nonces for Next's inline scripts, and map tiles load from a configurable host.
 */
const securityHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  ...(process.env.NODE_ENV === "production"
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]
    : []),
];

const nextConfig: NextConfig = {
  // Pin the project root (a stray lockfile in the home directory confuses Turbopack).
  turbopack: { root: process.cwd() },
  poweredByHeader: false,
  // Next writes an AGENTS.md on `next dev` otherwise; doctor-tracker keeps its repo free of it too.
  agentRules: false,
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};

export default nextConfig;
