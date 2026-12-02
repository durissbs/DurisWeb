import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { AppError } from '../middleware/errorHandler.js';
import { isErrorWithCode } from '../utils/logger.js';

/**
 * Reads a hash-chained log published by DurisMUD as one `YYYY-MM-DD.jsonl`
 * file per UTC day, every line an entry whose `hash` is the SHA-256 of its
 * canonical JSON (sorted keys, no spaces, `hash` left out) and whose `prev` is
 * the hash of the entry before it. Used by the server command summaries and
 * the staff action log.
 *
 * Files are only ever appended. A day is verified once and cached by inode,
 * size and mtime; a growing day is verified from where the last read stopped.
 */

const DAY_FILE = /^(\d{4}-\d{2}-\d{2})\.jsonl$/;
const HASH = /^[0-9a-f]{64}$/;
const GENESIS = '0'.repeat(64);
/** The publishers' longest line is about 9 KB; anything far longer is not an entry. */
const MAX_LINE_BYTES = 64 * 1024;
const CACHED_DAYS = 6;

export interface ChainEntry {
  seq: number;
  time: string;
  prev: string;
  hash: string;
}

/** What a log's entries look like and how long its publisher keeps them. */
export interface ChainLog<T extends ChainEntry> {
  parse: (value: Record<string, unknown>) => T | undefined;
  /** Days the publisher keeps; a dangling first link is accepted only at that edge. */
  retentionDays: number;
}

export interface ChainState {
  /** True when every entry's hash, seq and link to the entry before it check out. */
  intact: boolean;
  /** The first line that fails; 1 when the link to earlier days fails. */
  brokenAtLine?: number;
  reason?: 'changed' | 'earlier-days-missing';
  /** True when no earlier day remains, so the first entry starts the kept chain. */
  startsChain: boolean;
}

export interface ChainHead {
  seq: number;
  hash: string;
  time: string;
}

/** SHA-256 of the entry's canonical JSON (sorted keys, no spaces) without `hash`. */
export function chainEntryHash(entry: object): string {
  const body = Object.fromEntries(
    Object.entries(entry)
      .filter(([name]) => name !== 'hash')
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
  return createHash('sha256').update(JSON.stringify(body), 'utf8').digest('hex');
}

export function isString(value: unknown): value is string {
  return typeof value === 'string';
}

export function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

export function isHash(value: unknown): value is string {
  return isString(value) && HASH.test(value);
}

export function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isString);
}

/** The fields every chained entry has. */
export function hasChainFields(value: Record<string, unknown>): boolean {
  return isInteger(value.seq) && isString(value.time) && isHash(value.prev) && isHash(value.hash);
}

/** Parses one line into an entry, or undefined when it is not a well-formed entry. */
export function parseChainLine<T extends ChainEntry>(
  log: ChainLog<T>,
  line: string,
): T | undefined {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  return log.parse(value as Record<string, unknown>);
}

/** One file checked on its own; the link to the day before is checked per request. */
interface VerifiedDay {
  identity: string;
  /** Bytes of complete lines read so far. */
  offset: number;
  lines: number;
  entries: ChainEntry[];
  first?: ChainEntry;
  last?: ChainEntry;
  brokenAtLine?: number;
}

const verifiedDays = new Map<string, VerifiedDay>();
const inFlight = new Map<string, Promise<VerifiedDay>>();

function notFound(error: unknown): boolean {
  return isErrorWithCode(error) && error.code === 'ENOENT';
}

function follows(entry: ChainEntry, previous: ChainEntry): boolean {
  return entry.prev === previous.hash && entry.seq === previous.seq + 1;
}

/** Adds one complete line (undefined: too long to be an entry) to a day being verified. */
function addLine<T extends ChainEntry>(log: ChainLog<T>, day: VerifiedDay, line?: Buffer): void {
  day.lines += 1;
  const entry = line && parseChainLine(log, line.toString('utf8'));
  if (!entry || (day.last && !follows(entry, day.last)) || chainEntryHash(entry) !== entry.hash)
    day.brokenAtLine ??= day.lines;
  if (entry) {
    day.entries.push(entry);
    day.first ??= entry;
    day.last = entry;
  }
}

/** Reads complete lines from day.offset onward as a stream, so a large file never blocks. */
async function readNewLines<T extends ChainEntry>(
  log: ChainLog<T>,
  file: string,
  day: VerifiedDay,
): Promise<void> {
  let pending: Buffer[] = [];
  let pendingBytes = 0;
  let position = day.offset;
  for await (const chunk of createReadStream(file, { start: day.offset })) {
    let data: Buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    let newline = data.indexOf(0x0a);
    while (newline !== -1) {
      const length = pendingBytes + newline;
      addLine(
        log,
        day,
        length <= MAX_LINE_BYTES
          ? Buffer.concat([...pending, data.subarray(0, newline)])
          : undefined,
      );
      position += length + 1;
      pending = [];
      pendingBytes = 0;
      data = data.subarray(newline + 1);
      newline = data.indexOf(0x0a);
    }
    // Keep at most one line's worth; an over-long line is only counted.
    pendingBytes += data.length;
    pending = pendingBytes <= MAX_LINE_BYTES ? [...pending, data] : [];
  }
  // A line still being written stays unread until it is complete.
  day.offset = position;
}

async function verifyDay<T extends ChainEntry>(
  log: ChainLog<T>,
  file: string,
): Promise<VerifiedDay> {
  const info = await stat(file);
  const identity = `${info.ino}:${info.size}:${info.mtimeMs}`;
  const cached = verifiedDays.get(file);
  if (cached?.identity === identity) return cached;
  // Only appends are expected; another inode or a shorter file is read again whole.
  const day: VerifiedDay =
    cached && cached.identity.startsWith(`${info.ino}:`) && info.size >= cached.offset
      ? { ...cached, entries: [...cached.entries] }
      : { identity: '', offset: 0, lines: 0, entries: [] };
  await readNewLines(log, file, day);
  day.identity = identity;
  verifiedDays.delete(file);
  verifiedDays.set(file, day);
  for (const oldest of verifiedDays.keys()) {
    if (verifiedDays.size <= CACHED_DAYS) break;
    verifiedDays.delete(oldest);
  }
  return day;
}

/** Verifies a day once, however many requests ask for it at the same time. */
function verifiedDay<T extends ChainEntry>(log: ChainLog<T>, file: string): Promise<VerifiedDay> {
  const running = inFlight.get(file);
  if (running) return running;
  const reading = verifyDay(log, file).finally(() => inFlight.delete(file));
  inFlight.set(file, reading);
  return reading;
}

/** The entry on the last complete line of a file, read from its end. */
async function lastEntry<T extends ChainEntry>(
  log: ChainLog<T>,
  file: string,
): Promise<T | undefined> {
  const handle = await open(file, 'r');
  try {
    const { size } = await handle.stat();
    const length = Math.min(size, MAX_LINE_BYTES + 1);
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, size - length);
    const text = buffer.toString('utf8');
    const end = text.lastIndexOf('\n');
    if (end === -1) return undefined;
    return parseChainLine(log, text.slice(text.lastIndexOf('\n', end - 1) + 1, end));
  } finally {
    await handle.close();
  }
}

async function dayFiles(directory: string): Promise<string[]> {
  try {
    const names = await readdir(directory);
    return names
      .map((name) => DAY_FILE.exec(name)?.[1])
      .filter((date): date is string => date !== undefined)
      .sort();
  } catch (error) {
    if (notFound(error)) return [];
    throw error;
  }
}

function dayFile(directory: string, date: string): string {
  return path.join(directory, `${date}.jsonl`);
}

/** Days that have a log file, newest first. */
export async function listChainDays(directory: string): Promise<string[]> {
  return (await dayFiles(directory)).reverse();
}

/** The newest entry, so anyone can record the chain head. */
export async function readChainHead<T extends ChainEntry>(
  log: ChainLog<T>,
  directory: string,
): Promise<ChainHead | null> {
  for (const date of await listChainDays(directory)) {
    try {
      const entry = await lastEntry(log, dayFile(directory, date));
      if (entry) return { seq: entry.seq, hash: entry.hash, time: entry.time };
    } catch (error) {
      if (!notFound(error)) throw error;
    }
  }
  return null;
}

function daysBefore(date: string, days: number): string {
  const moment = new Date(`${date}T00:00:00Z`);
  moment.setUTCDate(moment.getUTCDate() - days);
  return moment.toISOString().slice(0, 10);
}

/** How the day's first entry links to the newest earlier day still on disk. */
async function linkToEarlierDay<T extends ChainEntry>(
  log: ChainLog<T>,
  directory: string,
  date: string,
  earlier: string[],
  first: ChainEntry | undefined,
): Promise<Pick<ChainState, 'startsChain' | 'reason'>> {
  for (const previousDate of [...earlier].reverse()) {
    let last: ChainEntry | undefined;
    try {
      last = await lastEntry(log, dayFile(directory, previousDate));
    } catch (error) {
      if (notFound(error)) continue; // deleted by retention since the listing
      throw error;
    }
    return !first || (last && follows(first, last))
      ? { startsChain: false }
      : { startsChain: false, reason: 'changed' };
  }
  // No earlier day: the chain starts here, or earlier days were deleted. Only
  // the publisher's retention deletes days, and only at the window's edge.
  const today = new Date().toISOString().slice(0, 10);
  if (!first || first.prev === GENESIS || date <= daysBefore(today, log.retentionDays - 1))
    return { startsChain: true };
  return { startsChain: true, reason: 'earlier-days-missing' };
}

/** A day's well-formed entries, oldest first, with the result of checking its hash chain. */
export async function readChainDay<T extends ChainEntry>(
  log: ChainLog<T>,
  directory: string,
  date: string,
): Promise<{ entries: T[]; chain: ChainState }> {
  const days = await dayFiles(directory);
  const index = days.indexOf(date);
  if (index === -1) throw new AppError('Nothing was logged on that day', 404);
  let day: VerifiedDay;
  try {
    day = await verifiedDay(log, dayFile(directory, date));
  } catch (error) {
    if (notFound(error)) throw new AppError('Nothing was logged on that day', 404);
    throw error;
  }
  const link = await linkToEarlierDay(log, directory, date, days.slice(0, index), day.first);
  const brokenAtLine = link.reason ? 1 : day.brokenAtLine;
  const reason = link.reason ?? (day.brokenAtLine === undefined ? undefined : 'changed');
  return {
    entries: day.entries as T[],
    chain: {
      intact: brokenAtLine === undefined,
      ...(brokenAtLine === undefined ? {} : { brokenAtLine, reason }),
      startsChain: link.startsChain,
    },
  };
}

/** Newest first: the matching entries older than `before`, `limit` at a time. */
export function newestFirstPage<T extends ChainEntry>(
  matching: T[],
  before: number | undefined,
  limit: number,
): { entries: T[]; nextBefore: number | null } {
  const older = matching.filter((entry) => before === undefined || entry.seq < before).reverse();
  const entries = older.slice(0, limit);
  return {
    entries,
    nextBefore: older.length > entries.length ? entries[entries.length - 1].seq : null,
  };
}

/** Forgets verified days; for tests. */
export function resetChainCacheForTests(): void {
  verifiedDays.clear();
  inFlight.clear();
}
