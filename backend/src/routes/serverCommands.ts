import { Router, Request, Response } from 'express';
import type { Router as RouterType } from 'express';
import rateLimit from 'express-rate-limit';
import { getBackendConfiguration } from '../config/environment.js';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import {
  isServerCommandKind,
  listServerCommandDays,
  MAX_PAGE_ENTRIES,
  readServerCommandDay,
  readServerCommandHead,
  type ServerCommandQuery,
} from '../services/serverCommandLog.js';
import { sendRouteError } from '../utils/routeError.js';
import { validateDateString } from '../utils/validation.js';

const router: RouterType = Router();
router.use(
  rateLimit({
    windowMs: 60_000,
    limit: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many server command requests, please slow down' },
  }),
);

// Only signed-in accounts granted view_server_commands (and Overlords) may read the log.
router.use(requireAuth, requirePermission('view_server_commands'));

const UNAVAILABLE = { error: 'The server command log is not available' };
const DEFAULT_PAGE_ENTRIES = 200;

/** An optional query string of at most `max` characters; anything else is refused. */
function optionalText(value: unknown, name: string, max: number): string | undefined {
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string' || value.length > max)
    throw new AppError(`${name} must be text of at most ${max} characters`, 400);
  return value;
}

function optionalInteger(value: unknown, name: string, min: number, max: number) {
  if (value === undefined || value === '') return undefined;
  const number = typeof value === 'string' && /^\d{1,16}$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(number) || number < min || number > max)
    throw new AppError(`${name} must be a whole number from ${min} to ${max}`, 400);
  return number;
}

function parseQuery(query: Request['query']): ServerCommandQuery {
  const kind = optionalText(query.kind, 'kind', 10);
  if (kind !== undefined && !isServerCommandKind(kind))
    throw new AppError('kind must be login, command or notice', 400);
  return {
    before: optionalInteger(query.before, 'before', 1, Number.MAX_SAFE_INTEGER),
    limit: optionalInteger(query.limit, 'limit', 1, MAX_PAGE_ENTRIES) ?? DEFAULT_PAGE_ENTRIES,
    text: optionalText(query.q, 'q', 200),
    account: optionalText(query.account, 'account', 100),
    key: optionalText(query.key, 'key', 100),
    kind,
  };
}

/**
 * GET /api/admin/server-commands
 * Days with logged server commands, newest first, and the newest entry (the chain head).
 */
router.get('/', async (_req: Request, res: Response) => {
  res.set('Cache-Control', 'no-store');
  const directory = getBackendConfiguration().serverCommandLogDirectory;
  if (!directory) return res.status(503).json(UNAVAILABLE);
  try {
    const [days, head] = await Promise.all([
      listServerCommandDays(directory),
      readServerCommandHead(directory),
    ]);
    return res.json({ days, head });
  } catch (error) {
    return sendRouteError(res, error, 'Failed to list server command days', 'server command days');
  }
});

/**
 * GET /api/admin/server-commands/:date?before=&limit=&q=&account=&key=&kind=
 * One page of a UTC day's matching commands, newest first, with the hash chain check.
 */
router.get('/:date', async (req: Request, res: Response) => {
  res.set('Cache-Control', 'no-store');
  const directory = getBackendConfiguration().serverCommandLogDirectory;
  if (!directory) return res.status(503).json(UNAVAILABLE);
  try {
    const date = String(req.params.date);
    if (!validateDateString(date) || new Date(date).toISOString().slice(0, 10) !== date)
      throw new AppError('invalid date format, use YYYY-MM-DD', 400);
    return res.json(await readServerCommandDay(directory, date, parseQuery(req.query)));
  } catch (error) {
    return sendRouteError(res, error, 'Failed to read server commands', 'server command day');
  }
});

export default router;
