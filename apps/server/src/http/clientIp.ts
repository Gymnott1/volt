/**
 * Resolves the real client IP. When the server runs behind N trusted reverse proxies
 * (TRUST_PROXY = N), the client address is the N-th entry from the right of X-Forwarded-For;
 * anything further left is client-controlled and ignored. With no proxies, the socket address wins.
 */
import type { IncomingHttpHeaders } from 'node:http';

export function resolveClientIp(
  socketIp: string | string[] | undefined,
  headers: IncomingHttpHeaders,
  trustProxy: number,
): string {
  const direct = (Array.isArray(socketIp) ? socketIp[0] : socketIp) ?? 'unknown';
  if (trustProxy <= 0) return normalise(direct);
  const raw = headers['x-forwarded-for'];
  const list = (Array.isArray(raw) ? raw.join(',') : (raw ?? ''))
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  // The socket peer is the last proxy; XFF holds the earlier hops (client first).
  const chain = [...list, direct];
  const idx = chain.length - 1 - trustProxy;
  return normalise(chain[Math.max(0, idx)] ?? direct);
}

function normalise(ip: string): string {
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
}
