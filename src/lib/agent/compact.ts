/**
 * Tool results as compact JSON: no empty fields, no whitespace. Every byte is re-read on each later
 * step of the conversation. Only nested fields are dropped: an empty list or null as the whole
 * result still says "nothing found".
 */
export function compactJson(value: unknown): string {
  const out = JSON.stringify(value, (k, v) =>
    k !== "" && (v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0)) ? undefined : v,
  );
  return out ?? "null";
}
