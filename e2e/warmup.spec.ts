import { db, dropPlaceholder, waitForValue } from './support/db';
import { expect, rules, test, uniqueName } from './support/fixtures';

test.describe('warm-up', () => {
  test('alone, nothing counts; the match starts when someone joins', async ({ players, rooms }) => {
    test.slow();
    const code = await rooms.seed(rules('ffa', { minutes: 3 }));
    // (Rooms in tests are made with warm-ups switched off.)
    await db.del(`rooms/${code}/game/warm`);
    const alice = await players.open(uniqueName('Alice'));
    await alice.gotoLobby();
    await alice.joinByCode(code);
    await dropPlaceholder(code);
    await alice.play();

    await waitForValue(`rooms/${code}/game/warm`, (w) => w === true, 30_000);
    await expect(alice.page.locator('#scorebar .clock')).toHaveText('Warm-up');
    // Long past the time limit, and it's still going.
    await db.put(`rooms/${code}/game/startedAt`, Date.now() - 60 * 60_000);
    await alice.page.waitForTimeout(3_000);
    expect(await db.get(`rooms/${code}/game/ended`)).toBeNull();

    const bob = await players.open(uniqueName('Bob'));
    await bob.gotoLobby();
    await bob.joinByCode(code);
    await bob.play();
    const game = await waitForValue(`rooms/${code}/game`, (g) => g?.round === 1, 30_000);
    expect(game.warm).toBeUndefined();
    expect(game.seed).toBe('CLASSIC');
    for (const p of [alice, bob]) await expect(p.page.locator('#scorebar .clock')).toHaveText(/^[23]:\d\d$/);
    await expect.poll(async () => (await alice.state()).alive).toBe(true);
  });
});
