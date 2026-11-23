/** HTTP API client (guest auth, leaderboard, me). */
import type {
  GuestResponse,
  LeaderboardPeriod,
  LeaderboardResponse,
  MeResponse,
  ReportRequest,
  ReportResponse,
} from '@street-arena/shared';
import { SERVER_HTTP_URL } from '../config';

const TOKEN_KEY = 'street-arena.token';
const NAME_KEY = 'street-arena.name';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

function safeStorageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // storage unavailable (private mode) — the session still works, it just won't persist
  }
}

export function getStoredToken(): string | null {
  return safeStorageGet(TOKEN_KEY);
}

export function getStoredName(): string {
  return safeStorageGet(NAME_KEY) ?? '';
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  if (init.body) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  let res: Response;
  try {
    res = await fetch(`${SERVER_HTTP_URL}${path}`, { ...init, headers });
  } catch {
    throw new ApiError('Cannot reach the game server.', 0);
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const obj = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
    const msg = typeof obj.error === 'string' ? obj.error : `Request failed (${res.status}).`;
    throw new ApiError(msg, res.status, typeof obj.code === 'string' ? obj.code : undefined);
  }
  return body as T;
}

/** Creates or refreshes the guest account and stores the token for next time. */
export async function loginGuest(
  name: string,
  age?: { birthDate: string },
  look?: { skin: number; accent: number; paint: number; gear: number },
): Promise<GuestResponse> {
  const out = await request<GuestResponse>('/api/guest', {
    method: 'POST',
    body: JSON.stringify({ name, ...(age ?? {}), ...(look ? { look } : {}) }),
  });
  safeStorageSet(TOKEN_KEY, out.token);
  safeStorageSet(NAME_KEY, out.name);
  return out;
}

export function fetchLeaderboard(period: LeaderboardPeriod): Promise<LeaderboardResponse> {
  return request<LeaderboardResponse>(`/api/leaderboard?period=${period}`);
}

export function fetchMe(): Promise<MeResponse> {
  return request<MeResponse>('/api/me');
}

export function sendReport(report: ReportRequest): Promise<ReportResponse> {
  return request<ReportResponse>('/api/reports', { method: 'POST', body: JSON.stringify(report) });
}

/** Forgets this device's account (the next Play creates a new guest). */
export function signOutDevice(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(NAME_KEY);
  } catch {
    // storage unavailable — nothing stored anyway
  }
}
