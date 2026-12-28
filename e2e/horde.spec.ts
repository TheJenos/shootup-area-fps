import { db, dropPlaceholder, serverNow, waitForValue } from './support/db';
import { expect, rules, test } from './support/fixtures';
import type { Player } from './support/player';

/*
 * Horde: everyone together against waves of zombie bots, which the room owner's computer brings on away
 * from the survivors. Clearing a wave starts the next after a break; whoever died during it is back. Out of
 * health with someone still standing, you go down first, and a teammate can get you up. Nobody left
 * standing ends the round.
 */

type Players = Record<string, { name: string; team?: string; color?: string; npc?: boolean; kind?: string; tough?: number; alive: boolean; x: number; y: number; z: number }>;
const zombiesIn = (p: Players | null) => Object.entries(p ?? {}).filter(([, v]) => v.npc);

/** Skip the rest of the break before the current wave */
async function startWave(code: string): Promise<number> {
  const rec = await waitForValue(`rooms/${code}/game/horde`, (v) => !!v, 30_000);
  await db.patch(`rooms/${code}/game/horde`, { at: serverNow() });
  return rec.wave as number;
}

/** Stand next to a living zombie until `done` (they hunt whoever is closest) */
async function goToZombies(p: Player, code: string, done: () => Promise<boolean>, timeout = 60_000): Promise<void> {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await done()) return;
    const players = await db.get<Players>(`rooms/${code}/players`);
    const z = zombiesIn(players).find(([, v]) => v.alive);
    if (z && (await p.state()).alive) await p.teleport(z[1].x + 1.2, z[1].y, z[1].z);
    await p.page.waitForTimeout(700);
  }
  throw new Error('Timed out waiting near the zombies');
}

/** Start the wave with a single zombie, and walk Bob into it until he's on the floor */
async function downBob(code: string, bob: Player): Promise<void> {
  await waitForValue(`rooms/${code}/game/horde`, (v) => !!v, 30_000);
  await db.patch(`rooms/${code}/game/horde`, { at: serverNow(), left: 1 });
  await waitForValue<Players>(`rooms/${code}/players`, (p) => zombiesIn(p).length >= 1, 30_000);
  await goToZombies(bob, code, async () => (await bob.state()).down);
}

test.describe('horde', () => {
  test('zombies come on for a wave; clearing it brings the next; everyone down ends the round', async ({ players, rooms }) => {
    test.setTimeout(150_000);
    const code = await rooms.seed(rules('hrd', { health: 25 }));
    const alice = await players.open('AliceHorde');
    await alice.gotoLobby();
    await alice.joinByCode(code);
    await db.patch(`lobby/${code}`, { hostId: await alice.id() });
    await dropPlaceholder(code);
    await alice.play();
    await alice.recordMessages();
    expect((await alice.state()).team).toBe('blue');

    expect(await startWave(code)).toBe(1);
    const first = await waitForValue<Players>(`rooms/${code}/players`, (p) => zombiesIn(p).length >= 2, 30_000);
    const [zid, zombie] = zombiesIn(first)[0]!;
    expect(zombie).toMatchObject({ team: 'red', color: '#7fd650', npc: true });
    // Not players: the lobby doesn't count them, the scoreboard doesn't list them.
    expect((await db.get<Record<string, string>>(`lobby/${code}/members`))?.[zid]).toBeUndefined();
    expect((await alice.hud()).scoreboard.some((r: { id: string }) => r.id === zid)).toBe(false);
    await expect(alice.page.locator('#scorebar-wrap.horde')).toContainText('Wave 1');

    // Down to the last one: kill one and the wave is cleared.
    await db.patch(`rooms/${code}/game/horde`, { left: 1 });
    const end = Date.now() + 40_000;
    while ((await db.get<number>(`rooms/${code}/game/horde/wave`)) === 1 && Date.now() < end) {
      const at = await alice.page.evaluate((id) => (window as any).game.test.remotePos(id) as [number, number, number] | null, zid);
      if (at) await alice.teleport(at[0] + 4, at[1], at[2]);
      await alice.shoot(zid, { part: 'head', shots: 2, timeout: 2_000 });
    }
    await waitForValue(`rooms/${code}/game/horde`, (h) => h?.wave === 2, 10_000);
    await expect.poll(() => alice.messages()).toContainEqual(expect.stringContaining('WAVE 1 CLEARED'));

    // Wave 2: Alice stands among them until they get her. With nobody left standing, the horde wins.
    await startWave(code);
    await goToZombies(alice, code, async () => !!(await db.get(`rooms/${code}/game/ended`)));
    const ended = await waitForValue(`rooms/${code}/game/ended`, (e) => !!e, 10_000);
    expect(ended).toMatchObject({ winner: 'red' });
    expect(await db.get(`rooms/${code}/game/hordeBest`)).toBe(2);
    await expect(alice.page.locator('#round-over')).toContainText('Overrun on wave 2');
  });

  test('going down: a teammate gets you up', async ({ duel }) => {
    test.setTimeout(150_000);
    const { code, alice, bob, bobId } = await duel(rules('hrd'), { positions: false });
    await downBob(code, bob);
    // On the floor, not dead: no shooting, and it doesn't count as a death.
    const down = await db.get<{ alive: boolean; down?: number; deaths: number }>(`rooms/${code}/players/${bobId}`);
    expect(down).toMatchObject({ alive: true, deaths: 0 });
    expect(down!.down).toBeGreaterThan(serverNow());
    await expect(bob.page.locator('#down-panel')).toContainText("You're down");
    expect(await bob.page.evaluate(() => (window as any).game.test.fire())).toBe(false);
    await expect.poll(async () => (await alice.hud()).horde.standing).toBe(1);

    // Alice kneels by him and holds the key.
    const at = (await bob.state()).pos;
    await alice.teleport(at[0] + 1, at[1], at[2]);
    await expect(alice.page.locator('#gun-prompt')).toContainText(`revive ${bob.name}`);
    await alice.page.keyboard.down('KeyE');
    await expect(bob.page.locator('#down-panel')).toContainText(`${alice.name} is getting you up`);
    await expect.poll(async () => (await bob.state()).down, { timeout: 20_000 }).toBe(false);
    await alice.page.keyboard.up('KeyE');
    const up = await bob.state();
    expect(up.alive).toBe(true);
    expect(up.hp).toBeGreaterThan(0);
    expect(up.hp).toBeLessThanOrEqual(40);
    await waitForValue(`rooms/${code}/players/${bobId}`, (p) => p?.down === undefined);
  });

  test('nobody comes: dead until the wave is cleared', async ({ duel }) => {
    test.setTimeout(150_000);
    const { code, alice, bob } = await duel(rules('hrd'), { positions: false });
    const home = (await alice.state()).pos;
    await downBob(code, bob);
    const { round } = (await alice.state()).game;
    // Alice doesn't help, so he bleeds out. (The zombie comes for her now: she keeps out of its reach.)
    const far = (await bob.state()).pos;
    await expect.poll(async () => {
      const zombie = zombiesIn(await db.get<Players>(`rooms/${code}/players`)).find(([, z]) => z.alive)?.[1];
      const [x, , z] = (await alice.state()).pos;
      if (zombie && Math.hypot(zombie.x - x, zombie.z - z) < 12) {
        const away = (p: number[]) => Math.hypot(zombie.x - p[0]!, zombie.z - p[2]!);
        const to = away(home) > away(far) ? home : far;
        await alice.teleport(to[0], to[1], to[2]);
      }
      return (await bob.state()).alive;
    }, { timeout: 60_000, intervals: [400] }).toBe(false);
    expect((await alice.state()).game.round).toBe(round);
    await expect.poll(async () => (await bob.hud()).death?.untilWave).toBe(true);
    await bob.page.waitForTimeout(2_000);
    expect((await bob.state()).alive).toBe(false);
    expect((await alice.state()).alive).toBe(true);

    // The wave cleared: Bob is back for the break.
    await db.patch(`rooms/${code}/game/horde`, { left: 0 });
    await waitForValue(`rooms/${code}/game/horde`, (h) => h?.wave === 2, 10_000);
    await expect.poll(async () => (await bob.state()).alive, { timeout: 10_000 }).toBe(true);
  });

  test('points buy things between waves, survive a refresh, and everyone ready starts the wave', async ({ duel }) => {
    test.setTimeout(120_000);
    const { code, alice, bob } = await duel(rules('hrd', { guns: true, abilities: true }), { positions: false });
    const rec = () => db.get<{ wave: number; at: number; left: number }>(`rooms/${code}/game/horde`);
    const shop = async (p: Player) => (await p.hud()).horde.shop as { points: number; armour: number; open: boolean };
    await startWave(code);

    // Not during a wave.
    await expect.poll(async () => (await shop(alice)).open).toBe(false);
    await alice.page.keyboard.press('KeyB');
    await expect(alice.page.locator('#toasts')).toContainText('between waves');
    await expect(alice.page.locator('#shop')).toHaveCount(0);

    // Cleared: points for everyone (60 for the first wave, and whatever we'd done). Give Alice some more to spend.
    await db.patch(`rooms/${code}/game/horde`, { left: 0 });
    await waitForValue(`rooms/${code}/game/horde`, (h) => h?.wave === 2, 10_000);
    // (Nobody killed the zombies already out, so they'd go on clawing at whoever is shopping.)
    for (const p of [alice, bob]) await p.page.evaluate(() => (window as any).game.bots.removeNpcs());
    await expect.poll(async () => zombiesIn(await db.get<Players>(`rooms/${code}/players`)).length).toBe(0);
    // (Plenty of time: the break itself is unit tested.)
    await db.patch(`rooms/${code}/game/horde`, { at: serverNow() + 90_000 });
    await expect.poll(async () => (await shop(bob)).points).toBe(60);
    await alice.page.evaluate(() => { (window as any).game.shop.extra += 200; });
    await expect.poll(async () => (await shop(alice)).points).toBe(260);
    await alice.page.keyboard.press('KeyB');
    const panel = alice.page.getByRole('dialog', { name: 'Shop' });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('button', { name: /Sniper/ })).toBeDisabled();
    await panel.getByRole('button', { name: /Armour/ }).click();
    await panel.getByRole('button', { name: /Medkit/ }).click();
    await expect(panel.getByRole('button', { name: /Armour/ })).toBeDisabled();
    await expect.poll(() => shop(alice)).toMatchObject({ points: 85, armour: 50 });
    await expect(alice.page.locator('#health')).toContainText('🦺 50');
    expect((await alice.hud()).slots.map((s: { type: string } | null) => s?.type)).toContain('medkit');

    // A refresh keeps them.
    await alice.page.reload();
    await alice.waitJoined();
    await expect.poll(() => shop(alice), { timeout: 20_000 }).toMatchObject({ points: 85, armour: 50 });
    await alice.play();

    // One of two ready isn't enough; both start the wave in a few seconds.
    for (const p of [alice, bob]) {
      const before = (await rec())!.at;
      await p.page.keyboard.press('KeyB');
      await p.page.getByRole('dialog', { name: 'Shop' }).getByRole('button', { name: /^Ready/ }).click();
      if (p === alice) {
        await expect.poll(async () => (await bob.hud()).horde.shop.ready).toMatchObject({ count: 1, of: 2 });
        await alice.page.waitForTimeout(1_000);
        expect((await rec())!.at).toBe(before);
      }
    }
    await expect.poll(async () => (await rec())!.at, { timeout: 10_000 }).toBeLessThan(serverNow() + 4_000);
    // It's on: the shop shuts.
    await expect.poll(async () => (await bob.hud()).horde.phase, { timeout: 10_000 }).toBe('live');
    await expect(bob.page.locator('#shop')).toHaveCount(0);
  });

  test('the fifth wave brings one boss: a new room owner brings it back, and once killed it stays dead', async ({ duel }) => {
    test.setTimeout(150_000);
    const { code, alice, aliceId, bob, bobId } = await duel(rules('hrd'), { positions: false });
    await waitForValue(`rooms/${code}/game/horde`, (v) => !!v, 30_000);
    await db.patch(`rooms/${code}/game/horde`, { at: serverNow(), wave: 5, left: 12 });
    const bosses = (p: Players | null) => zombiesIn(p).filter(([, z]) => z.kind === 'boss' && z.alive);
    const path = `rooms/${code}/players`;
    // Two sitting targets would lose this long before we're done.
    const heal = () => Promise.all([alice, bob].map((p) => p.page.evaluate(() => { (window as any).game.hp = 100; })));
    const first = bosses(await waitForValue<Players>(path, (p) => bosses(p).length === 1, 20_000))[0]!;
    expect(first[1].tough).toBeGreaterThan(10);
    await expect(bob.page.locator('.boss-bar')).toContainText('Behemoth');

    // The room changes hands: the new owner's zombies include the boss, still just the one.
    const ownerNow = (await db.get(`lobby/${code}/hostId`)) as string;
    await db.put(`lobby/${code}/hostId`, ownerNow === aliceId ? bobId : aliceId);
    await waitForValue<Players>(path, (p) => bosses(p).some(([id]) => id !== first[0]) && bosses(p).length === 1, 30_000);

    // It takes a lot of killing, and doesn't come back.
    const end = Date.now() + 40_000;
    for (;;) {
      const boss = bosses(await db.get<Players>(path))[0];
      if (!boss || Date.now() > end) break;
      await heal();
      await db.push(`rooms/${code}/events`, { type: 'blast', id: `t${Date.now()}`, p: [boss[1].x, boss[1].y, boss[1].z], hits: { [boss[0]]: 100 }, from: aliceId, t: serverNow() });
      await alice.page.waitForTimeout(100);
    }
    await waitForValue(`rooms/${code}/game/horde`, (h) => h?.boss === true, 10_000);
    for (let i = 0; i < 10; i++) {
      await heal();
      expect(bosses(await db.get<Players>(path))).toHaveLength(0);
      await alice.page.waitForTimeout(500);
    }
    await expect(bob.page.locator('.boss-bar')).toHaveCount(0);
  });
});
