import type { NextFunction, Request, Response } from 'express';
import path from 'node:path';

export function blockLegacyLoginExport(req: Request, res: Response, next: NextFunction): void {
  let normalized: string;
  try {
    normalized = path.posix.normalize('/' + decodeURIComponent(req.path)).toLowerCase();
  } catch {
    res.status(400).end();
    return;
  }
  if (normalized === '/stats' || normalized.startsWith('/stats/')) {
    res.set('Cache-Control', 'no-store').status(404).end();
    return;
  }
  next();
}
