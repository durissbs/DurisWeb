import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { AppError } from '../middleware/errorHandler.js';
import { isErrorWithCode } from '../utils/logger.js';

/**
 * Reads the public server command log written by DurisMUD's
 * scripts/command_audit.py: one `YYYY-MM-DD.jsonl` file per UTC day, every
 * line an entry chained to the one before it by SHA-256. See DurisMUD
 * docs/operations/SERVER_COMMAND_AUDIT.md for what is recorded.
 *
 * Files are only ever appended. A day is verified once and cached by inode,
 * size and mtime; a growing day is verified from where the last read stopped.
 */

const DAY_FILE = /^(\d{4}-\d{2}-\d{2})\.jsonl$/;
const HASH = /^[0-9a-f]{64}$/;
const GENESIS = '0'.repeat(64);
const KINDS = ['login', 'command', 'notice'] as const;
/** The publisher's longest line is about 9 KB; anything far longer is not an entry. */
const MAX_LINE_BYTES = 64 * 1024;
/** Days the publisher keeps; a dangling first link is accepted only at that edge. */
export const RETENTION_DAYS = 31;
const CACHED_DAYS = 3;
export const MAX_PAGE_ENTRIES = 500;

export type ServerCommandKind = (typeof KINDS)[number];

export interface ServerCommandEntry {
  seq: number;
  time: string;
  kind: ServerCommandKind;
  account: string;
  key: string;
  user: string;
  cwd: string;
  command: string;
  session: number;
  prev: string;
  hash: string;
}

export interface ServerCommandChain {
  /** True when every entry's hash, seq and link to the entry before it check out. */
  intact: boolean;
  /** The first line that fails; 1 when the link to earlier days fails. */
  brokenAtLine?: number;
  reason?: 'changed' | 'earlier-days-missing';
  /** True when no earlier day remains, so the first entry starts the kept chain. */
  startsChain: boolean;
}

export interface ServerCommandQuery {
  /** Only entries with a lower seq: the next page. */
  before?: number;
  limit: number;
  /** Case-insensitive text in the command or working directory. */
  text?: string;
  account?: string;
  key?: string;
  kind?: ServerCommandKind;
}

export interface ServerCommandPage {
  date: string;
  /** Matching entries, newest first. */
  entries: ServerCommandEntry[];
  /** Entries on the day. */
  total: number;
  /** Entries matching the filters. */
  matched: number;
  /** Pass as `before` for the next page; null when there is none. */
  nextBefore: number | null;
  accounts: string[];
  keys: string[];
  chain: ServerCommandChain;
}

export interface ServerCommandHead {
  seq: number;
  hash: string;
  time: string;
}

/** SHA-256 of the entry's canonical JSON (sorted keys, no spaces) without `hash`. */
export function serverCommandEntryHash(entry: ServerCommandEntry): string {
  const body = Object.fromEntries(
    Object.entries(entry)
      .filter(([name]) => name !== 'hash')
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
  return createHash('sha256').update(JSON.stringify(body), 'utf8').digest('hex');
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

function isHash(value: unknown): value is string {
  return isString(value) && HASH.test(value);
}

export function isServerCommandKind(value: unknown): value is ServerCommandKind {
  return KINDS.some((kind) => kind === value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Parses one line into an entry, or undefined when it is not a well-formed entry. */
export function parseServerCommandEntry(line: string): ServerCommandEntry | undefined {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (!isRecord(value) || Object.keys(value).length !== 11) return undefined;
  const { seq, time, kind, account, key, user, cwd, command, session, prev, hash } = value;
  if (
    !isInteger(seq) ||
    !isInteger(session) ||
    !isServerCommandKind(kind) ||
    !isHash(prev) ||
    !isHash(hash) ||
    !isString(time) ||
    !isString(account) ||
    !isString(key) ||
    !isString(user) ||
    !isString(cwd) ||
    !isString(command)
  )
    return undefined;
  return { seq, time, kind, account, key, user, cwd, command, session, prev, hash };
}

/** One file checked on its own; the link to the day before is checked per request. */
interface VerifiedDay {
  identity: string;
  /** Bytes of complete lines read so far. */
  offset: number;
  lines: number;
  entries: ServerCommandEntry[];
  first?: ServerCommandEntry;
  last?: ServerCommandEntry;
  brokenAtLine?: number;
}

const verifiedDays = new Map<string, VerifiedDay>();
const inFlight = new Map<string, Promise<VerifiedDay>>();

function notFound(error: unknown): boolean {
  return isErrorWithCode(error) && error.code === 'ENOENT';
}

function follows(entry: ServerCommandEntry, previous: ServerCommandEntry): boolean {
  return entry.prev === previous.hash && entry.seq === previous.seq + 1;
}

/** Adds one complete line (undefined: too long to be an entry) to a day being verified. */
function addLine(day: VerifiedDay, line: Buffer | undefined): void {
  day.lines += 1;
  const entry = line && parseServerCommandEntry(line.toString('utf8'));
  if (
    !entry ||
    (day.last && !follows(entry, day.last)) ||
    serverCommandEntryHash(entry) !== entry.hash
  )
    day.brokenAtLine ??= day.lines;
  if (entry) {
    day.entries.push(entry);
    day.first ??= entry;
    day.last = entry;
  }
}

/** Reads complete lines from day.offset onward as a stream, so a large file never blocks. */
async function readNewLines(file: string, day: VerifiedDay): Promise<void> {
  let pending: Buffer[] = [];
  let pendingBytes = 0;
  let position = day.offset;
  for await (const chunk of createReadStream(file, { start: day.offset })) {
    let data: Buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    let newline = data.indexOf(0x0a);
    while (newline !== -1) {
      const length = pendingBytes + newline;
      addLine(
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

async function verifyDay(file: string): Promise<VerifiedDay> {
  const info = await stat(file);
  const identity = `${info.ino}:${info.size}:${info.mtimeMs}`;
  const cached = verifiedDays.get(file);
  if (cached?.identity === identity) return cached;
  // Only appends are expected; another inode or a shorter file is read again whole.
  const day: VerifiedDay =
    cached && cached.identity.startsWith(`${info.ino}:`) && info.size >= cached.offset
      ? { ...cached, entries: [...cached.entries] }
      : { identity: '', offset: 0, lines: 0, entries: [] };
  await readNewLines(file, day);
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
function verifiedDay(file: string): Promise<VerifiedDay> {
  const running = inFlight.get(file);
  if (running) return running;
  const reading = verifyDay(file).finally(() => inFlight.delete(file));
  inFlight.set(file, reading);
  return reading;
}

/** The entry on the last complete line of a file, read from its end. */
async function lastEntry(file: string): Promise<ServerCommandEntry | undefined> {
  const handle = await open(file, 'r');
  try {
    const { size } = await handle.stat();
    const length = Math.min(size, MAX_LINE_BYTES + 1);
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, size - length);
    const text = buffer.toString('utf8');
    const end = text.lastIndexOf('\n');
    if (end === -1) return undefined;
    return parseServerCommandEntry(text.slice(text.lastIndexOf('\n', end - 1) + 1, end));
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
export async function listServerCommandDays(directory: string): Promise<string[]> {
  return (await dayFiles(directory)).reverse();
}

/** The newest entry, so anyone can record the chain head. */
export async function readServerCommandHead(directory: string): Promise<ServerCommandHead | null> {
  for (const date of await listServerCommandDays(directory)) {
    try {
      const entry = await lastEntry(dayFile(directory, date));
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
async function linkToEarlierDay(
  directory: string,
  date: string,
  earlier: string[],
  first: ServerCommandEntry | undefined,
): Promise<Pick<ServerCommandChain, 'startsChain' | 'reason'>> {
  for (const previousDate of [...earlier].reverse()) {
    let last: ServerCommandEntry | undefined;
    try {
      last = await lastEntry(dayFile(directory, previousDate));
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
  if (!first || first.prev === GENESIS || date <= daysBefore(today, RETENTION_DAYS - 1))
    return { startsChain: true };
  return { startsChain: true, reason: 'earlier-days-missing' };
}

/** One page of a day's entries, newest first, with the result of checking its hash chain. */
export async function readServerCommandDay(
  directory: string,
  date: string,
  query: ServerCommandQuery,
): Promise<ServerCommandPage> {
  const days = await dayFiles(directory);
  const index = days.indexOf(date);
  if (index === -1) throw new AppError('No server commands were logged on that day', 404);
  let day: VerifiedDay;
  try {
    day = await verifiedDay(dayFile(directory, date));
  } catch (error) {
    if (notFound(error)) throw new AppError('No server commands were logged on that day', 404);
    throw error;
  }
  const link = await linkToEarlierDay(directory, date, days.slice(0, index), day.first);
  const brokenAtLine = link.reason ? 1 : day.brokenAtLine;
  const reason = link.reason ?? (day.brokenAtLine === undefined ? undefined : 'changed');

  const text = query.text?.toLowerCase();
  const matching = day.entries.filter(
    (entry) =>
      (!query.account || entry.account === query.account) &&
      (!query.key || entry.key === query.key) &&
      (!query.kind || entry.kind === query.kind) &&
      (!text || `${entry.command}\n${entry.cwd}`.toLowerCase().includes(text)),
  );
  const older = matching
    .filter((entry) => query.before === undefined || entry.seq < query.before)
    .reverse();
  const entries = older.slice(0, query.limit);

  return {
    date,
    entries,
    total: day.entries.length,
    matched: matching.length,
    nextBefore: older.length > entries.length ? entries[entries.length - 1].seq : null,
    accounts: [...new Set(day.entries.map((entry) => entry.account).filter(Boolean))].sort(),
    keys: [...new Set(day.entries.map((entry) => entry.key).filter(Boolean))].sort(),
    chain: {
      intact: brokenAtLine === undefined,
      ...(brokenAtLine === undefined ? {} : { brokenAtLine, reason }),
      startsChain: link.startsChain,
    },
  };
}

/** Forgets verified days; for tests. */
export function resetServerCommandCacheForTests(): void {
  verifiedDays.clear();
  inFlight.clear();
}
