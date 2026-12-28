import { describe, expect, it } from 'vitest';
import { PING_LIFE, PING_MAX, PING_WINDOW, PingBoard, PingLimit, itemOnRay, validPing } from '../pings';
import type { PingEvent } from '../../types';

describe('pings', () => {
  it('keeps one per player, their latest, until it runs out', () => {
    const board = new PingBoard();
    board.add('a', 'go', [1, 0, 1], 0);
    board.add('b', 'enemy', [2, 0, 2], 1000);
    board.add('a', 'item', [3, 0, 3], 2000, 'medkit');
    expect(board.live(2000).map((p) => [p.from, p.kind])).toEqual([['a', 'item'], ['b', 'enemy']]);
    expect(board.live(1000 + PING_LIFE * 1000).map((p) => p.from)).toEqual(['a']);
    board.remove('a');
    expect(board.live(2000)).toEqual([]);
  });

  it('holds back a player who keeps pinging, not the others', () => {
    const limit = new PingLimit();
    for (let i = 0; i < PING_MAX; i++) expect(limit.allow('a', i)).toBe(true);
    expect(limit.allow('a', 10)).toBe(false);
    expect(limit.allow('b', 10)).toBe(true);
    // (The one refused didn't count.)
    expect(limit.allow('a', PING_WINDOW * 1000)).toBe(true);
  });

  it('refuses pings that make no sense', () => {
    const ok: PingEvent = { type: 'ping', k: 'go', p: [1, 2, 3] };
    expect(validPing(ok)).toBe(true);
    expect(validPing({ ...ok, k: 'toString' as never })).toBe(false);
    expect(validPing({ ...ok, p: [1, NaN, 3] })).toBe(false);
    expect(validPing({ ...ok, p: [1, 2] as never })).toBe(false);
    expect(validPing({ ...ok, p: undefined as never })).toBe(false);
  });

  it('picks what is being aimed at, not what is behind the wall or off to the side', () => {
    const from = { x: 0, y: 1.6, z: 0 };
    const dir = { x: 0, y: 0, z: -1 };
    const near = { id: 'near', x: 0.3, y: 1.3, z: -10 };
    const side = { id: 'side', x: 3, y: 1.6, z: -10 };
    const behind = { id: 'behind', x: 0, y: 1.6, z: 5 };
    const far = { id: 'far', x: 0, y: 1.6, z: -40 };
    expect(itemOnRay([side, near, behind, far], from, dir, 30)?.id).toBe('near');
    expect(itemOnRay([side, behind, far], from, dir, 30)).toBeNull();
  });
});
