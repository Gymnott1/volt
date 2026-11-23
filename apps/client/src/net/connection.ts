/** Colyseus connection: joins the arena with the guest JWT (sent as a Bearer token). */
import { ROOM_NAME } from '@street-arena/shared';
import { Client, type Room } from 'colyseus.js';
import { SERVER_WS_URL } from '../config';
import type { ArenaStateView } from './stateTypes';

export type ArenaRoom = Room<ArenaStateView>;

export async function joinArena(token: string): Promise<ArenaRoom> {
  const client = new Client(SERVER_WS_URL);
  client.auth.token = token;
  return client.joinOrCreate<ArenaStateView>(ROOM_NAME);
}

/** Rejoins the same match after a dropped connection (the server keeps the spot for a while). */
export async function reconnectArena(reconnectionToken: string): Promise<ArenaRoom> {
  const client = new Client(SERVER_WS_URL);
  return client.reconnect<ArenaStateView>(reconnectionToken);
}
