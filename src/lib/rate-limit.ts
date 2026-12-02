/**
 * A small in-memory sliding-window limiter. The app runs as one Railway instance, so process memory is enough;
 * counts reset on a restart or redeploy, which is fine for slowing down email floods. With more than one
 * instance this would need a shared store (a Postgres table).
 */
export class RateLimiter {
  private hits = new Map<string, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly maxKeys = 10_000,
  ) {}

  /** Records a hit for `key` and says whether it's within the limit. Hits over the limit aren't counted. */
  take(key: string, now = Date.now()): boolean {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.delete(key); // re-insert so the Map stays ordered oldest-first
    this.hits.set(key, recent);
    if (this.hits.size > this.maxKeys) this.prune(now);
    return true;
  }

  private prune(now: number) {
    for (const [key, times] of this.hits) {
      if (times.every((t) => now - t >= this.windowMs)) this.hits.delete(key);
    }
    // Still too many live keys: drop the least recently used.
    for (const key of this.hits.keys()) {
      if (this.hits.size <= this.maxKeys) break;
      this.hits.delete(key);
    }
  }
}

/**
 * The client's IP behind Railway's proxy. Railway sets X-Real-IP; otherwise take the last X-Forwarded-For hop,
 * the one added by the proxy nearest us (earlier entries can be typed in by the client).
 */
export function clientIp(headers: Headers): string {
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real;
  const hops = (headers.get("x-forwarded-for") ?? "").split(",").map((h) => h.trim()).filter(Boolean);
  return hops.at(-1) ?? "unknown";
}

/** One sign-in email per address per minute, and a few per IP. */
const perEmail = new RateLimiter(1, 60_000);
const perIp = new RateLimiter(10, 15 * 60_000);

/** Whether to send a sign-in link now. Callers show the same "Check your email" screen either way. */
export function allowSignInEmail(email: string, headers: Headers): boolean {
  if (!perIp.take(`ip:${clientIp(headers)}`)) return false;
  return perEmail.take(`email:${email.toLowerCase()}`);
}
