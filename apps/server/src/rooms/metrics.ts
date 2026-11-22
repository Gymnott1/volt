/** Process-wide room registry for health/monitoring output. */
export interface MonitoredRoom {
  roomId: string;
  humanCount: number;
  maxTickMs: number;
}

export const roomMetrics = {
  rooms: new Set<MonitoredRoom>(),
  totalPlayers(): number {
    let n = 0;
    for (const r of this.rooms) n += r.humanCount;
    return n;
  },
};
