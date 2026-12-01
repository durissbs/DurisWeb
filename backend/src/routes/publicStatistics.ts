import { Router, Request, Response } from 'express';
import type { Router as RouterType } from 'express';
import rateLimit from 'express-rate-limit';
import {
  FACTION_OVERLAP_DAYS,
  type FactionOverlapDays,
  getFactionActivity,
  getAvailableDates,
  getFactionOverlap,
  getPlayerActivity,
  PublicStatisticsUnavailableError,
} from '../services/publicStatisticsService.js';
import logger from '../utils/logger.js';
import { validateDateString } from '../utils/validation.js';

const router: RouterType = Router();
const historicalLimiter = rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many historical statistics requests, please slow down' },
});
const overlapLimiter = rateLimit({
  windowMs: 60_000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many overlap requests, please slow down' },
});

/**
 * GET /api/public/statistics/faction-activity
 * get faction activity for a specific date (must be at least 1 day old)
 */
router.get('/faction-activity', historicalLimiter, async (req: Request, res: Response) => {
  try {
    const { date } = req.query;

    if (!date || typeof date !== 'string') {
      return res.status(400).json({ error: 'date parameter required (YYYY-MM-DD)' });
    }

    // validate date format
    if (!validateDateString(date) || new Date(date).toISOString().slice(0, 10) !== date) {
      return res.status(400).json({ error: 'invalid date format, use YYYY-MM-DD' });
    }

    const data = await getFactionActivity(date);
    return res.json({ data, date });
  } catch (error) {
    if (error instanceof PublicStatisticsUnavailableError) {
      return res.status(503).json({ error: 'faction activity temporarily unavailable' });
    }
    logger.error('get faction activity error:', error);
    return res.status(500).json({ error: 'failed to get faction activity' });
  }
});

/**
 * GET /api/public/statistics/faction-overlap
 * when goods and evils are online together, by UTC hour, over published days
 */
router.get('/faction-overlap', overlapLimiter, async (req: Request, res: Response) => {
  try {
    const { days } = req.query;
    let windowDays: FactionOverlapDays = 14;
    if (days !== undefined) {
      const match =
        typeof days === 'string' && /^\d{1,2}$/.test(days)
          ? FACTION_OVERLAP_DAYS.find((allowed) => allowed === Number(days))
          : undefined;
      if (match === undefined) {
        return res
          .status(400)
          .json({ error: `days must be one of ${FACTION_OVERLAP_DAYS.join(', ')}` });
      }
      windowDays = match;
    }

    const overlap = await getFactionOverlap(windowDays);
    return res.json(overlap);
  } catch (error) {
    if (error instanceof PublicStatisticsUnavailableError) {
      return res.status(503).json({ error: 'faction overlap temporarily unavailable' });
    }
    logger.error('Faction overlap unavailable');
    return res.status(500).json({ error: 'failed to get faction overlap' });
  }
});

/**
 * GET /api/public/statistics/available-dates
 * get list of dates that have statistics data
 */
router.get('/available-dates', historicalLimiter, async (_req: Request, res: Response) => {
  try {
    const dates = await getAvailableDates();
    return res.json({ dates });
  } catch (error) {
    if (error instanceof PublicStatisticsUnavailableError) {
      return res.status(503).json({ error: 'available dates temporarily unavailable' });
    }
    logger.error('get available dates error:', error);
    return res.status(500).json({ error: 'failed to get available dates' });
  }
});

/** Public historical dashboard. All periods use the existing complete-day cutoff. */
router.get('/player-activity', overlapLimiter, async (req: Request, res: Response) => {
  res.set('Cache-Control', 'no-store');
  const days = req.query.days ?? '30';
  const windowDays =
    typeof days === 'string'
      ? FACTION_OVERLAP_DAYS.find((allowed) => String(allowed) === days)
      : undefined;
  if (windowDays === undefined) {
    return res.status(400).json({ error: 'days must be one of 7, 14, 30' });
  }
  try {
    return res.json(await getPlayerActivity(windowDays));
  } catch (error) {
    if (error instanceof PublicStatisticsUnavailableError) {
      return res.status(503).json({ error: 'player activity temporarily unavailable' });
    }
    logger.error('Public player activity unavailable');
    return res.status(500).json({ error: 'failed to get player activity' });
  }
});

export default router;
