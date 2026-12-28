import { expireClock, waitForValue } from './support/db';
import { expect, rules, test } from './support/fixtures';
import type { Player } from './support/player';

const vote = (p: Player, i: number) => p.page.evaluate((n) => (window as any).game.voteMap(n), i);

test.describe('voting for the next map', () => {
  test('the most votes wins, and playing the same map again really starts over', async ({ duel }) => {
    test.slow();
    const { code, alice, bob, aliceId, bobId } = await duel(rules('ffa', { minutes: 3 }));
    await expireClock(code, 3);
    const ended = await waitForValue(`rooms/${code}/game/ended`, (e) => !!e);
    expect(ended.choices).toHaveLength(3);
    expect(ended.choices[2]).toBe('CLASSIC');
    // Nobody has voted: the first new map.
    expect(ended.nextSeed).toBe(ended.choices[0]);

    const options = (p: Player) => p.page.locator('.map-vote .option');
    await expect(options(alice)).toHaveCount(3);
    await expect(options(alice).nth(2)).toContainText('Same map again');

    // The number keys vote. One each: level, so the earlier of the two.
    await Promise.all([alice.page.keyboard.press('Digit3'), vote(bob, 1)]);
    await waitForValue(`rooms/${code}/game/ended`, (e) => e?.votes?.[aliceId] === 2 && e?.votes?.[bobId] === 1 && e?.nextSeed === ended.choices[1]);
    await expect(options(alice).nth(2)).toHaveClass(/mine/);

    // Bob comes round.
    await vote(bob, 2);
    await waitForValue(`rooms/${code}/game/ended`, (e) => e?.nextSeed === 'CLASSIC');
    await expect(options(alice).nth(2)).toContainText('2 votes');

    const next = await waitForValue(`rooms/${code}/game`, (g) => g?.round === 1, 30_000);
    expect(next.seed).toBe('CLASSIC');
    expect(next.ended).toBeUndefined();
    for (const p of [alice, bob]) {
      await expect(p.page.locator('#round-over')).toHaveCount(0);
      await expect(p.page.locator('#scorebar .clock')).toHaveText(/^[23]:\d\d$/);
      expect(await p.state()).toMatchObject({ mapSeed: 'CLASSIC', alive: true, kills: 0 });
    }
  });

  test('a vote outlives the room owner leaving', async ({ duel }) => {
    test.slow();
    const { code, alice, bob, aliceId, bobId } = await duel(rules('ffa', { minutes: 3 }));
    const hostId = await waitForValue(`lobby/${code}/hostId`, (id) => id === aliceId || id === bobId);
    const [owner, other] = hostId === aliceId ? [alice, bob] : [bob, alice];
    await expireClock(code, 3);
    const ended = await waitForValue(`rooms/${code}/game/ended`, (e) => !!e);
    await vote(other, 1);
    await waitForValue(`rooms/${code}/game/ended`, (e) => e?.nextSeed === ended.choices[1]);
    await owner.close();
    const next = await waitForValue(`rooms/${code}/game`, (g) => g?.round === 1, 30_000);
    expect(next.seed).toBe(ended.choices[1]);
  });
});
