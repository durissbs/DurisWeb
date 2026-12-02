import {
  chainEntryHash,
  hasChainFields,
  isString,
  listChainDays,
  newestFirstPage,
  parseChainLine,
  readChainDay,
  resetChainCacheForTests,
  type ChainHead,
  type ChainLog,
  type ChainState,
} from './hashChainLog.js';

/**
 * Reads the public staff action log the game writes to
 * logs/staff-actions/YYYY-MM-DD.jsonl: which staff character ran which
 * command, its category, the player it was used on and, where allowed, its
 * arguments. Lookups name the player but never what was found. See DurisMUD
 * docs/operations/STAFF_ACTION_LOG.md.
 *
 * Entries are shown only once they are older than the publication delay, so
 * the log cannot tell anyone in real time that a player is online or being
 * looked at. Entries inside the delay are left out of every count and the
 * chain head, but still count for the chain check.
 */

const CATEGORIES = ['lookup', 'watch', 'change', 'move', 'admin', 'other'] as const;
export const RETENTION_DAYS = 90;
export const MAX_PAGE_ENTRIES = 500;

export type StaffActionCategory = (typeof CATEGORIES)[number];

export interface StaffActionEntry {
  v: 1;
  seq: number;
  time: string;
  staff: string;
  command: string;
  category: StaffActionCategory;
  /** The player the command was used on, or empty. */
  target: string;
  /** The arguments as typed, for categories that show them; otherwise empty. */
  args: string;
  /** Why a player was watched (snoop ... silent <reason>). */
  reason: string;
  prev: string;
  hash: string;
}

export interface StaffActionQuery {
  before?: number;
  limit: number;
  staff?: string;
  /** A player's name: the entries used on them. */
  target?: string;
  category?: StaffActionCategory;
}

export interface StaffActionPage {
  date: string;
  /** Matching published entries, newest first. */
  entries: StaffActionEntry[];
  /** Published entries on the day. */
  total: number;
  matched: number;
  nextBefore: number | null;
  /** The day's staff names, for the filter menu. */
  staff: string[];
  chain: ChainState;
}

export function isStaffActionCategory(value: unknown): value is StaffActionCategory {
  return CATEGORIES.some((category) => category === value);
}

const STAFF_ACTIONS: ChainLog<StaffActionEntry> = {
  retentionDays: RETENTION_DAYS,
  parse(value) {
    if (Object.keys(value).length !== 11 || value.v !== 1 || !hasChainFields(value))
      return undefined;
    const { staff, command, category, target, args, reason } = value;
    if (
      !isString(staff) ||
      !isString(command) ||
      !isStaffActionCategory(category) ||
      !isString(target) ||
      !isString(args) ||
      !isString(reason)
    )
      return undefined;
    return value as unknown as StaffActionEntry;
  },
};

export function staffActionEntryHash(entry: StaffActionEntry): string {
  return chainEntryHash(entry);
}

export function parseStaffActionEntry(line: string): StaffActionEntry | undefined {
  return parseChainLine(STAFF_ACTIONS, line);
}

/** `YYYY-MM-DDTHH:MM:SSZ` of the newest moment whose entries are published. */
export function publishedUntil(now: Date, delayHours: number): string {
  return new Date(now.getTime() - delayHours * 3_600_000).toISOString().slice(0, 19) + 'Z';
}

/** Days with published entries, newest first. */
export async function listStaffActionDays(directory: string, until: string): Promise<string[]> {
  const lastDay = until.slice(0, 10);
  return (await listChainDays(directory)).filter((date) => date <= lastDay);
}

/** The newest published entry, so anyone can record the chain head. */
export async function readStaffActionHead(
  directory: string,
  until: string,
): Promise<ChainHead | null> {
  for (const date of await listStaffActionDays(directory, until)) {
    const { entries } = await readChainDay(STAFF_ACTIONS, directory, date);
    const newest = entries.filter((entry) => entry.time <= until).at(-1);
    if (newest) return { seq: newest.seq, hash: newest.hash, time: newest.time };
  }
  return null;
}

/** One page of a day's published entries, newest first, with its hash chain check. */
export async function readStaffActionDay(
  directory: string,
  date: string,
  until: string,
  query: StaffActionQuery,
): Promise<StaffActionPage> {
  const day = await readChainDay(STAFF_ACTIONS, directory, date);
  const published = day.entries.filter((entry) => entry.time <= until);
  const target = query.target?.toLowerCase();
  const matching = published.filter(
    (entry) =>
      (!query.staff || entry.staff === query.staff) &&
      (!target || entry.target.toLowerCase() === target) &&
      (!query.category || entry.category === query.category),
  );
  return {
    date,
    ...newestFirstPage(matching, query.before, query.limit),
    total: published.length,
    matched: matching.length,
    staff: [...new Set(published.map((entry) => entry.staff))].sort(),
    chain: day.chain,
  };
}

export function resetStaffActionCacheForTests(): void {
  resetChainCacheForTests();
}
