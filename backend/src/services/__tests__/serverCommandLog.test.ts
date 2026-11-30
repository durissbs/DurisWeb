import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import {
  listServerCommandDays,
  parseServerCommandEntry,
  readServerCommandDay,
  serverCommandEntryHash,
} from '../serverCommandLog.js';

// Written by DurisMUD's scripts/command_audit.py, so these hashes prove the two
// sides compute the same canonical JSON (non-ASCII text, newline, tab, quotes).
const DAY_ONE = [
  '{"seq": 1, "time": "2025-11-30T00:00:10Z", "kind": "login", "account": "durissbs", "key": "aibot", "user": "", "cwd": "", "command": "", "session": 7, "prev": "0000000000000000000000000000000000000000000000000000000000000000", "hash": "e43f8435e66f9af19a375198b1b04fe5f0bc4cca5ee2ab8b4073710b1f6917a0"}',
  '{"seq": 2, "time": "2025-11-30T00:00:20Z", "kind": "command", "account": "durissbs", "key": "aibot", "user": "durissbs", "cwd": "/home/durissbs", "command": "cat > notes <<EOF\\nhéllo\\t\\"quoted\\" \\\\ back\\nEOF", "session": 7, "prev": "e43f8435e66f9af19a375198b1b04fe5f0bc4cca5ee2ab8b4073710b1f6917a0", "hash": "a84cab4bcb4e203c83362602f11ea3a642eb01b46d28a57a4f4eef0e2cee93d3"}',
];
const DAY_TWO = [
  '{"seq": 3, "time": "2025-12-01T00:00:05Z", "kind": "notice", "account": "", "key": "", "user": "", "cwd": "", "command": "The server booted.", "session": 0, "prev": "a84cab4bcb4e203c83362602f11ea3a642eb01b46d28a57a4f4eef0e2cee93d3", "hash": "662ea800537960fc8daee404317b3feedcc3c4f265cb3049e89aef33e0ee3aea"}',
  '{"seq": 4, "time": "2025-12-01T00:00:30Z", "kind": "command", "account": "adamr", "key": "adamr", "user": "root", "cwd": "/root", "command": "mysql -p[secret:269f89f191ad] duris", "session": 8, "prev": "662ea800537960fc8daee404317b3feedcc3c4f265cb3049e89aef33e0ee3aea", "hash": "22c7bfad12188baaa3a47082ef774756061befec81debbbe0e86097ddf24664a"}',
];

let directory: string;

async function writeDay(date: string, lines: string[]): Promise<void> {
  await writeFile(path.join(directory, `${date}.jsonl`), lines.join('\n') + '\n');
}

beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), 'durisweb-server-commands-'));
  await writeDay('2025-11-30', DAY_ONE);
  await writeDay('2025-12-01', DAY_TWO);
  await writeFile(path.join(directory, 'notes.txt'), 'not a day');
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('server command log', () => {
  it('lists days newest first and ignores other files', async () => {
    expect(await listServerCommandDays(directory)).toEqual(['2025-12-01', '2025-11-30']);
  });

  it('lists no days when the log directory does not exist yet', async () => {
    expect(await listServerCommandDays(path.join(directory, 'missing'))).toEqual([]);
  });

  it('matches the hashes the DurisMUD publisher wrote', () => {
    for (const line of [...DAY_ONE, ...DAY_TWO]) {
      const entry = parseServerCommandEntry(line);
      expect(entry).toBeDefined();
      expect(entry && serverCommandEntryHash(entry)).toBe(entry?.hash);
    }
  });

  it('returns a day newest first with an intact chain linked to the day before', async () => {
    const day = await readServerCommandDay(directory, '2025-12-01');
    expect(day.entries.map((entry) => entry.seq)).toEqual([4, 3]);
    expect(day.entries[0].command).toBe('mysql -p[secret:269f89f191ad] duris');
    expect(day.total).toBe(2);
    expect(day.chain).toEqual({ intact: true, startsChain: false });
  });

  it('treats the oldest kept day as the start of the chain', async () => {
    await rm(path.join(directory, '2025-11-30.jsonl'));
    const day = await readServerCommandDay(directory, '2025-12-01');
    expect(day.chain).toEqual({ intact: true, startsChain: true });
  });

  it('reports an edited entry', async () => {
    await writeDay('2025-12-01', [
      DAY_TWO[0],
      DAY_TWO[1].replace('adamr", "user', 'someone", "user'),
    ]);
    const day = await readServerCommandDay(directory, '2025-12-01');
    expect(day.chain).toEqual({ intact: false, brokenAtLine: 2, startsChain: false });
  });

  it('reports a removed entry, including the last entry of the day before', async () => {
    await writeDay('2025-11-30', [DAY_ONE[0]]);
    expect((await readServerCommandDay(directory, '2025-12-01')).chain).toEqual({
      intact: false,
      brokenAtLine: 1,
      startsChain: false,
    });
    await writeDay('2025-12-01', [DAY_TWO[1]]);
    expect((await readServerCommandDay(directory, '2025-12-01')).chain.brokenAtLine).toBe(1);
  });

  it('reports and skips a line that is not an entry', async () => {
    await writeDay('2025-11-30', [DAY_ONE[0], '{"seq": "oops"}', DAY_ONE[1]]);
    const day = await readServerCommandDay(directory, '2025-11-30');
    expect(day.entries.map((entry) => entry.seq)).toEqual([2, 1]);
    expect(day.chain).toEqual({ intact: false, brokenAtLine: 2, startsChain: true });
  });

  it('answers 404 for a day without a file', async () => {
    await expect(readServerCommandDay(directory, '2025-12-02')).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});
