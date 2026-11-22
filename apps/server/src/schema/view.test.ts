/**
 * The `players` map must be filtered per client (StateView): a player removed from a client's
 * view disappears on that client and none of its later changes (positions!) reach it.
 */
import { Decoder, Encoder, StateView } from '@colyseus/schema';
import { describe, expect, it } from 'vitest';
import { ArenaState, PlayerState } from './ArenaState.js';

function player(id: string, x: number): PlayerState {
  const p = new PlayerState();
  p.id = id;
  p.x = x;
  return p;
}

describe('ArenaState per-client visibility', () => {
  it('only sends the players in the view, and removes them when they hide', () => {
    const state = new ArenaState();
    const enc = new Encoder(state);
    const a = player('a', 1);
    const b = player('b', 2);
    state.players.set('a', a);
    state.players.set('b', b);
    const view = new StateView();
    view.add(a);
    view.add(b);

    const dec = new Decoder(new ArenaState());
    const it0 = { offset: 0 };
    const full = enc.encodeAll(it0);
    dec.decode(enc.encodeAllView(view, full.byteLength, it0));
    enc.discardChanges();
    const remote = (): ArenaState => dec.state as ArenaState;
    const patch = (): void => {
      const it = { offset: 0 };
      const shared = enc.encode(it);
      dec.decode(enc.encodeView(view, shared.byteLength, it));
      enc.discardChanges();
    };
    expect([...remote().players.keys()].sort()).toEqual(['a', 'b']);

    view.remove(b);
    patch();
    expect(remote().players.has('b')).toBe(false);

    b.x = 25; // hidden player moves: nothing reaches this client
    patch();
    expect(remote().players.has('b')).toBe(false);

    view.add(b);
    patch();
    expect(remote().players.get('b')?.x).toBe(25);
  });

  it('a player never in the view is never sent', () => {
    const state = new ArenaState();
    const enc = new Encoder(state);
    state.players.set('a', player('a', 1));
    const secret = player('s', 9);
    state.players.set('s', secret);
    const view = new StateView();
    const a = state.players.get('a');
    if (a) view.add(a);
    const dec = new Decoder(new ArenaState());
    const it = { offset: 0 };
    const full = enc.encodeAll(it);
    dec.decode(enc.encodeAllView(view, full.byteLength, it));
    expect((dec.state as ArenaState).players.has('s')).toBe(false);
    expect((dec.state as ArenaState).players.has('a')).toBe(true);
  });
});
