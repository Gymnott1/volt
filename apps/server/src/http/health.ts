import { Router } from 'express';

export interface HealthInfo {
  rooms: () => number;
  players: () => number;
}

export function healthRouter(info: HealthInfo): Router {
  const r = Router();
  r.get('/health', (_req, res) => {
    res.json({
      ok: true,
      uptime: Math.round(process.uptime()),
      rooms: info.rooms(),
      players: info.players(),
    });
  });
  return r;
}
