const MINUTE = 60_000;

/**
 * Limits for the public forms that send mail. The counters live in memory, so
 * they start over with the server. The site runs as a single container.
 */
const rules = {
  // Several people can share one connection, for example a school.
  visitor: { max: 10, window: 10 * MINUTE },
  recipient: { max: 3, window: 60 * MINUTE },
  everyone: { max: 100, window: 60 * MINUTE },
};

const hits = new Map<string, number[]>();

/** Counts one submission and says whether it may go ahead. */
export function allowSubmission(headers: Headers, email: string, now = Date.now()): boolean {
  const visitor =
    headers.get("cf-connecting-ip") ??
    headers.get("x-forwarded-for")?.split(",")[0].trim() ??
    "unknown";
  const keys = [
    [`visitor:${visitor}`, rules.visitor],
    [`recipient:${email.trim().toLowerCase()}`, rules.recipient],
    ["everyone", rules.everyone],
  ] as const;

  for (const [key, times] of hits) {
    const recent = times.filter((time) => now - time < 60 * MINUTE);
    if (recent.length) hits.set(key, recent);
    else hits.delete(key);
  }

  const count = (key: string, window: number) =>
    (hits.get(key) ?? []).filter((time) => now - time < window).length;
  if (keys.some(([key, rule]) => count(key, rule.window) >= rule.max)) return false;

  for (const [key] of keys) hits.set(key, [...(hits.get(key) ?? []), now]);
  return true;
}
