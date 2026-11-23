/**
 * Share links + a small toast for short confirmations. Uses the native share sheet when the
 * browser has one (phones), otherwise copies the link to the clipboard.
 */
import { byId } from './dom';

let toastTimer = 0;

/** Shows a short message at the bottom of the screen. */
export function toast(message: string, ms = 2600): void {
  const t = byId<HTMLDivElement>('toast');
  t.textContent = message;
  t.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove('show'), ms);
}

/** Room ids are short Colyseus ids; anything else in a link is ignored. */
export const ROOM_ID = /^[A-Za-z0-9_-]{4,32}$/;

/** Link to the game (optionally straight into a running match). */
export function inviteLink(roomId?: string): string {
  const url = new URL(location.pathname, location.origin);
  if (roomId && ROOM_ID.test(roomId)) url.searchParams.set('room', roomId);
  return url.toString();
}

/** Link into a running match that also starts hunting `code` (only while that code is open). */
export function targetLink(roomId: string, code: string): string {
  const url = new URL(inviteLink(roomId));
  if (/^[A-Z2-9]{5}$/.test(code)) url.searchParams.set('hunt', code);
  return url.toString();
}

/** Hunt code from a target link (?hunt=…), if valid. */
export function huntCodeFromUrl(): string | null {
  const c = new URLSearchParams(location.search).get('hunt');
  return c && /^[A-Z2-9]{5}$/.test(c) ? c : null;
}

/** Room id from the page URL (?room=…), if valid. */
export function roomFromUrl(): string | null {
  const r = new URLSearchParams(location.search).get('room');
  return r && ROOM_ID.test(r) ? r : null;
}

/** Removes ?room=… / ?hunt=… so later rejoins don't target an old match. */
export function clearRoomFromUrl(): void {
  const q = new URLSearchParams(location.search);
  if (!q.has('room') && !q.has('hunt')) return;
  history.replaceState(null, '', location.pathname);
}

export async function shareLink(url: string, text: string): Promise<void> {
  const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
  if (nav.share) {
    try {
      await nav.share({ title: 'Volt District', text, url });
      return;
    } catch {
      // cancelled or not allowed — fall back to copying
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast('Link copied — send it to your friends');
  } catch {
    toast(url, 8000); // last resort: show it so it can be copied by hand
  }
}
