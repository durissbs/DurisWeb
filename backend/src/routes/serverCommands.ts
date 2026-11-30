import { Router, Request, Response } from 'express';
import type { Router as RouterType } from 'express';
import rateLimit from 'express-rate-limit';
import { getBackendConfiguration } from '../config/environment.js';
import { AppError } from '../middleware/errorHandler.js';
import { listServerCommandDays, readServerCommandDay } from '../services/serverCommandLog.js';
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

const UNAVAILABLE = { error: 'The server command log is not available' };

/**
 * GET /api/public/server-commands
 * Days with logged server commands, newest first.
 */
router.get('/', async (_req: Request, res: Response) => {
  res.set('Cache-Control', 'no-store');
  const directory = getBackendConfiguration().serverCommandLogDirectory;
  if (!directory) return res.status(503).json(UNAVAILABLE);
  try {
    return res.json({ days: await listServerCommandDays(directory) });
  } catch (error) {
    return sendRouteError(res, error, 'Failed to list server command days', 'server command days');
  }
});

/**
 * GET /api/public/server-commands/:date
 * One UTC day's commands, newest first, with the hash chain check.
 */
router.get('/:date', async (req: Request, res: Response) => {
  res.set('Cache-Control', 'no-store');
  const directory = getBackendConfiguration().serverCommandLogDirectory;
  if (!directory) return res.status(503).json(UNAVAILABLE);
  try {
    const date = String(req.params.date);
    if (!validateDateString(date) || new Date(date).toISOString().slice(0, 10) !== date)
      throw new AppError('invalid date format, use YYYY-MM-DD', 400);
    return res.json(await readServerCommandDay(directory, date));
  } catch (error) {
    return sendRouteError(res, error, 'Failed to read server commands', 'server command day');
  }
});

export default router;
