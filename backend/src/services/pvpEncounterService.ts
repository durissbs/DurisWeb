import type { RowDataPacket } from 'mysql2';
import { pool } from '../db/connection.js';
import { AppError } from '../middleware/errorHandler.js';
import { getPvpDelayMinutes } from './pvpVisibility.js';
import { isErrorWithCode } from '../utils/logger.js';

export const MIN_ENCOUNTER_DELAY_MINUTES = 30;
export type EncounterKind = 'all' | 'fatal' | 'nonfatal';

interface EncounterRow extends RowDataPacket {
  id: string;
  closed_at: string;
  duration_seconds: number;
  room_name: string;
  fatal: number;
  participants: unknown;
}

interface EncounterCursor {
  closedAt: string;
  id: string;
}

export function parseEncounterCursor(raw: unknown): EncounterCursor | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string' || raw.length > 100) {
    throw new AppError('Invalid encounter cursor', 400);
  }
  const [closedAt, id, extra] = raw.split('|');
  if (
    extra !== undefined ||
    !closedAt ||
    !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{6}$/.test(closedAt) ||
    !Number.isFinite(Date.parse(closedAt.replace(' ', 'T') + 'Z')) ||
    !id ||
    !/^[a-f0-9]{32}$/.test(id)
  ) {
    throw new AppError('Invalid encounter cursor', 400);
  }
  return { closedAt, id };
}

interface Participant {
  name: string;
  side: number;
  level: number;
}

function participantsOf(value: unknown): Participant[] {
  const parsed: unknown = typeof value === 'string' ? JSON.parse(value) : value;
  if (!Array.isArray(parsed) || parsed.length < 2 || parsed.length > 64) {
    throw new Error('Invalid encounter participant count');
  }
  const names = new Set<string>();
  const sides = new Set<number>();
  const result: Participant[] = [];
  for (const item of parsed) {
    if (
      !item ||
      typeof item.name !== 'string' ||
      !item.name ||
      names.has(item.name.toLowerCase()) ||
      (item.side !== 1 && item.side !== 2) ||
      !Number.isInteger(item.level) ||
      item.level < 1 ||
      item.level > 56
    ) {
      throw new Error('Invalid encounter participant');
    }
    names.add(item.name.toLowerCase());
    sides.add(item.side);
    result.push({ name: item.name, side: item.side, level: item.level });
  }
  if (sides.size !== 2) throw new Error('Invalid encounter factions');
  return result;
}

export async function listPvpEncounters(
  limit: number,
  kind: EncounterKind,
  cursor?: EncounterCursor,
) {
  const configured = await getPvpDelayMinutes();
  const delay = Math.max(
    MIN_ENCOUNTER_DELAY_MINUTES,
    Number.isFinite(configured) ? Math.ceil(configured) : MIN_ENCOUNTER_DELAY_MINUTES,
  );
  const conditions = [
    'e.closed_at <= DATE_SUB(UTC_TIMESTAMP(6), INTERVAL ? MINUTE)',
    'e.committed_at <= DATE_SUB(UTC_TIMESTAMP(6), INTERVAL ? MINUTE)',
    'e.fatal IN (0,1)',
    'e.participant_count BETWEEN 2 AND 64',
  ];
  const params: Array<string | number> = [delay, delay];
  if (kind !== 'all') {
    conditions.push('e.fatal = ?');
    params.push(kind === 'fatal' ? 1 : 0);
  }
  if (cursor) {
    conditions.push('(e.closed_at < ? OR (e.closed_at = ? AND e.id < UNHEX(?)))');
    params.push(cursor.closedAt, cursor.closedAt, cursor.id);
  }
  // Require complete, currently resolvable participants of both factions before
  // pagination; erased/deactivated characters never leak through stored names.
  const validParticipants = `(SELECT COUNT(*) FROM pvp_encounter_participant p
    JOIN player_data pd ON pd.pid=p.pid AND pd.active=1
    WHERE p.encounter_id=e.id AND p.side IN (1,2) AND p.level BETWEEN 1 AND 56)`;
  conditions.push(`${validParticipants}=e.participant_count`);
  conditions.push(`(SELECT COUNT(DISTINCT p.side) FROM pvp_encounter_participant p
    WHERE p.encounter_id=e.id AND p.side IN (1,2))=2`);
  let rows: EncounterRow[];
  try {
    [rows] = await pool.query<EncounterRow[]>(
      `SELECT LOWER(HEX(e.id)) AS id,
              DATE_FORMAT(e.closed_at,'%Y-%m-%d %H:%i:%s.%f') AS closed_at,
              e.duration_seconds,e.room_name,e.fatal,
              (SELECT JSON_ARRAYAGG(JSON_OBJECT('name',pd.name,'side',p.side,'level',p.level))
                 FROM pvp_encounter_participant p JOIN player_data pd ON pd.pid=p.pid
                WHERE p.encounter_id=e.id AND pd.active=1) AS participants
         FROM pvp_encounter e JOIN season_reset_state s
           ON s.state_id=1 AND s.reset_status='active' AND s.season_epoch=e.season_epoch
        WHERE ${conditions.join(' AND ')}
        ORDER BY e.closed_at DESC,e.id DESC LIMIT ?`,
      [...params, limit + 1],
    );
  } catch (error) {
    if (isErrorWithCode(error) && ['ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR'].includes(error.code)) {
      return { available: false, data: [], nextCursor: null };
    }
    throw error;
  }
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    available: true,
    data: page.map((row) => ({
      id: row.id,
      closedAt: row.closed_at.replace(' ', 'T') + 'Z',
      durationSeconds: row.duration_seconds,
      room: row.room_name,
      fatal: row.fatal === 1,
      participants: participantsOf(row.participants),
    })),
    nextCursor: rows.length > limit && last ? `${last.closed_at}|${last.id}` : null,
  };
}
