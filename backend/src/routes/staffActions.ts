import { Router, Request, Response } from 'express';
import type { Router as RouterType } from 'express';
import rateLimit from 'express-rate-limit';
import { getBackendConfiguration } from '../config/environment.js';
import { AppError } from '../middleware/errorHandler.js';
import {
  isStaffActionCategory,
  listStaffActionDays,
  MAX_PAGE_ENTRIES,
  publishedUntil,
  readStaffActionDay,
  readStaffActionHead,
  type StaffActionQuery,
} from '../services/staffActionLog.js';
import { sendRouteError } from '../utils/routeError.js';
import { validateDateString } from '../utils/validation.js';
import { optionalInteger, optionalText } from './serverCommands.js';

const router: RouterType = Router();
router.use(
  rateLimit({
    windowMs: 60_000,
    limit: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many staff action requests, please slow down' },
  }),
);

const UNAVAILABLE = { error: 'The staff action log is not available' };
const DEFAULT_PAGE_ENTRIES = 200;

function parseQuery(query: Request['query']): StaffActionQuery {
  const category = optionalText(query.category, 'category', 10);
  if (category !== undefined && !isStaffActionCategory(category))
    throw new AppError('category must be lookup, watch, change, move, admin or other', 400);
  return {
    before: optionalInteger(query.before, 'before', 1, Number.MAX_SAFE_INTEGER),
    limit: optionalInteger(query.limit, 'limit', 1, MAX_PAGE_ENTRIES) ?? DEFAULT_PAGE_ENTRIES,
    staff: optionalText(query.staff, 'staff', 40),
    target: optionalText(query.target, 'target', 40),
    category,
  };
}

/** The log's directory and the newest moment published, or null when the log is off. */
function published(): { directory: string; until: string; delayHours: number } | null {
  const configuration = getBackendConfiguration();
  if (!configuration.staffActionLogDirectory) return null;
  return {
    directory: configuration.staffActionLogDirectory,
    until: publishedUntil(new Date(), configuration.staffActionDelayHours),
    delayHours: configuration.staffActionDelayHours,
  };
}

/**
 * GET /api/public/staff-actions
 * Days with published staff actions, newest first, the newest published entry
 * (the chain head) and the publication delay in hours.
 */
router.get('/', async (_req: Request, res: Response) => {
  res.set('Cache-Control', 'no-store');
  const log = published();
  if (!log) return res.status(503).json(UNAVAILABLE);
  try {
    const [days, head] = await Promise.all([
      listStaffActionDays(log.directory, log.until),
      readStaffActionHead(log.directory, log.until),
    ]);
    return res.json({ days, head, delayHours: log.delayHours });
  } catch (error) {
    return sendRouteError(res, error, 'Failed to list staff action days', 'staff action days');
  }
});

/**
 * GET /api/public/staff-actions/:date?before=&limit=&staff=&target=&category=
 * One page of a UTC day's published staff actions, newest first, with the hash chain check.
 */
router.get('/:date', async (req: Request, res: Response) => {
  res.set('Cache-Control', 'no-store');
  const log = published();
  if (!log) return res.status(503).json(UNAVAILABLE);
  try {
    const date = String(req.params.date);
    if (!validateDateString(date) || new Date(date).toISOString().slice(0, 10) !== date)
      throw new AppError('invalid date format, use YYYY-MM-DD', 400);
    if (date > log.until.slice(0, 10)) throw new AppError('Nothing was logged on that day', 404);
    return res.json(
      await readStaffActionDay(log.directory, date, log.until, parseQuery(req.query)),
    );
  } catch (error) {
    return sendRouteError(res, error, 'Failed to read staff actions', 'staff action day');
  }
});

export default router;
