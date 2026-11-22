/** Client configuration. VITE_SERVER_URL is the HTTP(S) origin of the game server. */
function resolveServerUrl(): string {
  const fromEnv = import.meta.env.VITE_SERVER_URL;
  if (fromEnv && fromEnv.length > 0) return fromEnv.replace(/\/+$/, '');
  return `${location.protocol}//${location.hostname}:2567`;
}

export const SERVER_HTTP_URL = resolveServerUrl();
/** Colyseus endpoint (ws:// or wss:// derived from the HTTP URL). */
export const SERVER_WS_URL = SERVER_HTTP_URL.replace(/^http/, 'ws');
