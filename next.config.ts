import type { NextConfig } from "next";

/**
 * Sent on every response. Pages also get a full nonce-based policy from src/proxy.ts (lib/csp.ts); this one covers
 * everything else (API routes, assets) with framing, plugins and <base>.
 */
const securityHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Nothing in the app uses the camera, microphone, location, payments or USB; photos come from a file picker.
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()" },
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
