/**
 * Ticket priorities exist in several vocabularies in this repository:
 *
 * - the public ticket form and API default to MEDIUM;
 * - the admin ticket form writes STANDARD;
 * - older records use NORMAL.
 *
 * The dashboard reports one MEDIUM bucket so those ordinary tickets are not
 * hidden. Unknown values are ignored rather than guessed into a severity.
 */

export const PRIORITY_BUCKETS = ["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const;

export type PriorityBucket = (typeof PRIORITY_BUCKETS)[number];

export type PriorityCounts = Record<PriorityBucket, number>;

const ALIASES: Record<string, PriorityBucket> = {
  CRITICAL: "CRITICAL",
  HIGH: "HIGH",
  MEDIUM: "MEDIUM",
  NORMAL: "MEDIUM",
  STANDARD: "MEDIUM",
  LOW: "LOW",
};

export function priorityBucket(value: string): PriorityBucket | null {
  return ALIASES[value.trim().toUpperCase()] ?? null;
}

export function countPriorities(rows: Array<{ priority: string; count: number }>): PriorityCounts {
  const counts = Object.fromEntries(PRIORITY_BUCKETS.map((bucket) => [bucket, 0])) as PriorityCounts;
  for (const row of rows) {
    const bucket = priorityBucket(row.priority);
    if (bucket) counts[bucket] += Number.isFinite(row.count) ? row.count : 0;
  }
  return counts;
}
