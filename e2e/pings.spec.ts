import { db } from './support/db';
import { expect, rules, test } from './support/fixtures';
import { DUEL, type Player } from './support/player';

interface PingView { from: string; kind: string; p: [number, number, number]; item?: string }
const pings = async (p: Player) => ((await p.state()) as unknown as { pings: PingView[] }).pings;

test.describe('pings', () => {
  test('teammates see what you mark: a spot, then an item', async ({ duel }) => {
    // (Horde: everyone is on the same side. Its first wave is put off, so nobody gets in the way.)
    const { code, alice, bob, aliceId } = await duel(rules('hrd'), { positions: false });
    await expect.poll(() => db.get(`rooms/${code}/game/horde/wave`)).toBe(1);
    await db.patch(`rooms/${code}/game/horde`, { at: Date.now() + 600_000 });

    // Somewhere with nothing in the way (DUEL's open lane), marking the floor 6 m ahead: nearer than 2.5 m gets no marker.
    await alice.teleport(...DUEL.a, DUEL.aYaw);
    const { pos } = await alice.state();
    const ahead = 6;
    await alice.face(pos[0] + ahead, pos[1], pos[2]);
    await alice.page.keyboard.press('KeyG');
    // (Read as it goes up: on a slow machine it's gone again by the time the next check runs.)
    let seen: PingView | undefined;
    await Promise.all([
      expect.poll(async () => (seen ??= (await pings(bob))[0])).toMatchObject({ from: aliceId, kind: 'go' }),
      ...[alice, bob].map((p) => expect(p.page.locator('#objective-markers .objective')).toContainText('Here')),
    ]);
    // The same place for both, where Alice was looking.
    expect(Math.hypot(seen!.p[0] - pos[0] - ahead, seen!.p[2] - pos[2])).toBeLessThan(1.5);

    // Something lying on the floor, with the mouse this time: it replaces her last one.
    await db.put(`rooms/${code}/pickups/pinged`, { type: 'medkit', x: pos[0] + ahead, z: pos[2] });
    await expect.poll(async () => {
      await alice.face(pos[0] + ahead, pos[1] + 0.5, pos[2]);
      await alice.page.mouse.click(400, 200, { button: 'middle' });
      return (await pings(alice))[0]?.item;
    }, { timeout: 20_000, intervals: [2_000] }).toBe('medkit');
    await Promise.all([
      expect.poll(async () => (await pings(bob)).map((p) => p.item)).toEqual(['medkit']),
      expect(bob.page.locator('#objective-markers .objective')).toContainText('Medkit'),
    ]);

    // They don't stay up.
    await expect.poll(() => pings(bob), { timeout: 12_000 }).toEqual([]);
    await expect(bob.page.locator('#objective-markers .objective')).toHaveCount(0);
  });

  test('an enemy is marked as one, and never sees it', async ({ duel }) => {
    const { alice, bob, bobId } = await duel(rules('tdm'));
    await alice.page.evaluate((id) => (window as any).game.test.aimAt(id), bobId);
    await alice.page.keyboard.press('KeyG');
    await expect.poll(async () => (await pings(alice)).map((p) => p.kind)).toEqual(['enemy']);
    await bob.page.waitForTimeout(1500);
    expect(await pings(bob)).toEqual([]);
  });

  test('there is nobody to mark things for in free-for-all', async ({ duel }) => {
    const { alice } = await duel(rules('ffa'));
    await alice.page.keyboard.press('KeyG');
    await alice.page.waitForTimeout(300);
    expect(await pings(alice)).toEqual([]);
  });
});

test.describe('team colours', () => {
  test('the easier pair is only how this player sees them: the records keep the standard ones', async ({ duel }) => {
    const { code, alice, aliceId, bobId } = await duel(rules('tdm'));
    await alice.openPauseMenu();
    await alice.page.getByRole('button', { name: /Settings/ }).click();
    await alice.page.getByRole('tab', { name: /Accessibility/ }).click();
    await alice.page.getByRole('radio', { name: 'Orange / sky' }).click();
    await alice.page.getByRole('button', { name: 'Done' }).click();
    const red = alice.page.locator('#scorebar .team.red');
    await expect.poll(() => red.evaluate((el) => getComputedStyle(el).borderBottomColor)).toBe('rgb(255, 154, 31)');
    const colors = [await db.get(`rooms/${code}/players/${aliceId}/color`), await db.get(`rooms/${code}/players/${bobId}/color`)];
    expect(colors.sort()).toEqual(['#3d8bff', '#ff4d4d']);
    await expect.poll(() => alice.page.evaluate(() => JSON.parse(localStorage.getItem('fps-settings')!).teamColors)).toBe('friendly');
  });
});
