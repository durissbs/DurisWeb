import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { AppError } from '../middleware/errorHandler.js';
import { isErrorWithCode } from '../utils/logger.js';

/**
 * Reads the public server command log written by DurisMUD's
 * scripts/command_audit.py: one `YYYY-MM-DD.jsonl` file per UTC day, every
 * line an entry chained to the one before it by SHA-256. See DurisMUD
 * docs/operations/SERVER_COMMAND_AUDIT.md for what is recorded.
 */

const DAY_FILE = /^(\d{4}-\d{2}-\d{2})\.jsonl$/;
const HASH = /^[0-9a-f]{64}$/;
const KINDS = ['login', 'command', 'notice'] as const;
const MAX_DAY_BYTES = 32 * 1024 * 1024;
/** The page shows at most this many entries of one day, newest first. */
export const MAX_DAY_ENTRIES = 5000;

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
  /** True when every entry's hash and link to the entry before it check out. */
  intact: boolean;
  /** The first entry whose hash or link fails, or whose line cannot be read. */
  brokenAtLine?: number;
  /** True when no earlier day remains, so the first entry starts the kept chain. */
  startsChain: boolean;
}

export interface ServerCommandDay {
  date: string;
  /** Newest first, at most MAX_DAY_ENTRIES. */
  entries: ServerCommandEntry[];
  total: number;
  chain: ServerCommandChain;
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

function isKind(value: unknown): value is ServerCommandKind {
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
    !isKind(kind) ||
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

async function dayFiles(directory: string): Promise<string[]> {
  try {
    const names = await readdir(directory);
    return names
      .map((name) => DAY_FILE.exec(name)?.[1])
      .filter((date): date is string => date !== undefined)
      .sort();
  } catch (error) {
    if (isErrorWithCode(error) && error.code === 'ENOENT') return [];
    throw error;
  }
}

async function readDayLines(directory: string, date: string): Promise<string[]> {
  const file = path.join(directory, `${date}.jsonl`);
  if ((await stat(file)).size > MAX_DAY_BYTES)
    throw new Error('server command day file is too large');
  return (await readFile(file, 'utf8')).split('\n').filter((line) => line !== '');
}

/** Days that have a log file, newest first. */
export async function listServerCommandDays(directory: string): Promise<string[]> {
  return (await dayFiles(directory)).reverse();
}

/** One day's entries with the result of checking its hash chain. */
export async function readServerCommandDay(root: string, date: string): Promise<ServerCommandDay> {
  const days = await dayFiles(root);
  const index = days.indexOf(date);
  if (index === -1) throw new AppError('No server commands were logged on that day', 404);

  // The day before links in: its last entry is this day's first `prev`.
  let previous: string | undefined;
  if (index > 0) {
    const earlier = await readDayLines(root, days[index - 1]);
    previous = parseServerCommandEntry(earlier[earlier.length - 1] ?? '')?.hash;
  }

  const entries: ServerCommandEntry[] = [];
  let brokenAtLine: number | undefined;
  for (const [number, line] of (await readDayLines(root, date)).entries()) {
    const entry = parseServerCommandEntry(line);
    const linked = previous === undefined ? index === 0 : entry?.prev === previous;
    if (!entry || !linked || serverCommandEntryHash(entry) !== entry.hash)
      brokenAtLine ??= number + 1;
    if (entry) {
      entries.push(entry);
      previous = entry.hash;
    } else {
      previous = '';
    }
  }

  return {
    date,
    entries: entries.reverse().slice(0, MAX_DAY_ENTRIES),
    total: entries.length,
    chain: {
      intact: brokenAtLine === undefined,
      ...(brokenAtLine === undefined ? {} : { brokenAtLine }),
      startsChain: index === 0,
    },
  };
}
