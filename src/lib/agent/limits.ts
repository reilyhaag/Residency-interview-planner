/**
 * After this long without a message, the next one starts a fresh conversation. The prompt cache is
 * long gone by then, so carrying yesterday's whole transcript would re-bill all of it at full price.
 */
export const STALE_AFTER_MS = 6 * 3600_000;
