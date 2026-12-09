import type { RowDataPacket } from 'mysql2';
import { pool } from '../db/connection.js';
import { getPvpDelayMinutes } from './pvpVisibility.js';

export const MIN_ENCOUNTER_DELAY_MINUTES = 30;

export interface PvpEncounterParticipant {
  name: string;
  side: number;
  level: number;
}

export interface PvpEncounter {
  id: string;
  closedAt: string;
  durationSeconds: number;
  room: string;
  participants: PvpEncounterParticipant[];
}

interface EncounterRow extends RowDataPacket {
  id: string;
  closed_at: string;
  duration_seconds: number;
  room_name: string;
  participants: string | unknown;
}

function parseParticipants(value: unknown): PvpEncounterParticipant[] | null {
  const parsed: unknown = typeof value === 'string' ? JSON.parse(value) : value;
  if (!Array.isArray(parsed) || parsed.length < 2 || parsed.length > 64) return null;
  const result: PvpEncounterParticipant[] = [];
  for (const item of parsed) {
    if (
      typeof item !== 'object' ||
      item === null ||
      typeof item.name !== 'string' ||
      !Number.isInteger(item.side) ||
      !Number.isInteger(item.level)
    ) {
      return null;
    }
    // Explicit allowlist: no private snapshots, IDs or accounts in the public feed.
    result.push({ name: item.name, side: item.side, level: item.level });
  }
  return result;
}

export async function listPvpEncounters(page: number, limit: number) {
  const configuredDelay = await getPvpDelayMinutes();
  const delay = Math.max(
    MIN_ENCOUNTER_DELAY_MINUTES,
    Number.isFinite(configuredDelay) ? configuredDelay : MIN_ENCOUNTER_DELAY_MINUTES,
  );
  const offset = (page - 1) * limit;
  const [rows] = await pool.query<EncounterRow[]>(
    `SELECT LOWER(HEX(id)) AS id,
            DATE_FORMAT(closed_at, '%Y-%m-%dT%H:%i:%s.%fZ') AS closed_at,
            duration_seconds, room_name, participants
       FROM pvp_encounter
      WHERE closed_at <= DATE_SUB(UTC_TIMESTAMP(6), INTERVAL ? MINUTE)
      ORDER BY closed_at DESC, id DESC
      LIMIT ? OFFSET ?`,
    [delay, limit + 1, offset],
  );
  const data: PvpEncounter[] = [];
  for (const row of rows.slice(0, limit)) {
    try {
      const participants = parseParticipants(row.participants);
      if (participants) {
        data.push({
          id: row.id,
          closedAt: row.closed_at,
          durationSeconds: row.duration_seconds,
          room: row.room_name,
          participants,
        });
      }
    } catch {
      // Malformed snapshots are not published.
    }
  }
  return { data, hasMore: rows.length > limit };
}
