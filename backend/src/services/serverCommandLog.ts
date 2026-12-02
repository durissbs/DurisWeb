import {
  chainEntryHash,
  hasChainFields,
  isInteger,
  isString,
  isStringList,
  listChainDays,
  newestFirstPage,
  parseChainLine,
  readChainDay,
  readChainHead,
  resetChainCacheForTests,
  type ChainHead,
  type ChainLog,
  type ChainState,
} from './hashChainLog.js';

/**
 * Reads the public server command log written by DurisMUD's
 * scripts/command_audit.py. Each entry says who logged in, when, whether as
 * root, and what kind of command ran (categories, flags, tables written),
 * never the command text: see DurisMUD docs/operations/SERVER_COMMAND_AUDIT.md.
 * `commit` is the SHA-256 of the private full entry, for auditors.
 *
 * Files from before summaries (entries with a `command` field) are not
 * entries here: the publisher moves them out of the public directory.
 */

const KINDS = ['login', 'command', 'notice'] as const;
export const RETENTION_DAYS = 31;
export const MAX_PAGE_ENTRIES = 500;

export type ServerCommandKind = (typeof KINDS)[number];

export interface ServerCommandEntry {
  v: 2;
  seq: number;
  time: string;
  kind: ServerCommandKind;
  /** Public name of the SSH key used to log in. */
  who: string;
  /** The command ran as root (for example after sudo). */
  as_root: boolean;
  categories: string[];
  flags: string[];
  /** Database tables a command wrote. */
  tables: string[];
  /** The text of a notice. */
  note: string;
  /** SHA-256 of the private full entry; empty for notices. */
  commit: string;
  session: number;
  prev: string;
  hash: string;
}

export type ServerCommandChain = ChainState;

export interface ServerCommandQuery {
  /** Only entries with a lower seq: the next page. */
  before?: number;
  limit: number;
  who?: string;
  kind?: ServerCommandKind;
  category?: string;
  flag?: string;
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
  /** The day's key names, for the filter menu. */
  whos: string[];
  chain: ServerCommandChain;
}

export function isServerCommandKind(value: unknown): value is ServerCommandKind {
  return KINDS.some((kind) => kind === value);
}

const SERVER_COMMANDS: ChainLog<ServerCommandEntry> = {
  retentionDays: RETENTION_DAYS,
  parse(value) {
    if (Object.keys(value).length !== 14 || value.v !== 2 || !hasChainFields(value))
      return undefined;
    const { kind, who, as_root, categories, flags, tables, note, commit, session } = value;
    if (
      !isServerCommandKind(kind) ||
      !isString(who) ||
      typeof as_root !== 'boolean' ||
      !isStringList(categories) ||
      !isStringList(flags) ||
      !isStringList(tables) ||
      !isString(note) ||
      !isString(commit) ||
      !isInteger(session)
    )
      return undefined;
    return value as unknown as ServerCommandEntry;
  },
};

export function serverCommandEntryHash(entry: ServerCommandEntry): string {
  return chainEntryHash(entry);
}

/** Parses one line into an entry, or undefined when it is not a well-formed entry. */
export function parseServerCommandEntry(line: string): ServerCommandEntry | undefined {
  return parseChainLine(SERVER_COMMANDS, line);
}

/** Days that have a log file, newest first. */
export function listServerCommandDays(directory: string): Promise<string[]> {
  return listChainDays(directory);
}

/** The newest entry, so anyone can record the chain head. */
export function readServerCommandHead(directory: string): Promise<ChainHead | null> {
  return readChainHead(SERVER_COMMANDS, directory);
}

/** One page of a day's entries, newest first, with the result of checking its hash chain. */
export async function readServerCommandDay(
  directory: string,
  date: string,
  query: ServerCommandQuery,
): Promise<ServerCommandPage> {
  const day = await readChainDay(SERVER_COMMANDS, directory, date);
  const matching = day.entries.filter(
    (entry) =>
      (!query.who || entry.who === query.who) &&
      (!query.kind || entry.kind === query.kind) &&
      (!query.category || entry.categories.includes(query.category)) &&
      (!query.flag || entry.flags.includes(query.flag)),
  );
  return {
    date,
    ...newestFirstPage(matching, query.before, query.limit),
    total: day.entries.length,
    matched: matching.length,
    whos: [...new Set(day.entries.map((entry) => entry.who).filter(Boolean))].sort(),
    chain: day.chain,
  };
}

/** Forgets verified days; for tests. */
export function resetServerCommandCacheForTests(): void {
  resetChainCacheForTests();
}
