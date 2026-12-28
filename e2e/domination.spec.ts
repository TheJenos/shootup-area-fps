import { db, serverNow, waitForValue } from './support/db';
import { expect, rules, test } from './support/fixtures';

/*
 * Domination: three zones, taken by standing in them, each paying its team a point every few seconds.
 * The room owner's computer referees.
 */

type Zone = { owner?: string; by?: string; rate?: number };
type Dom = { zones: Record<'a' | 'b' | 'c', Zone>; paid: number };

test.describe('domination', () => {
  test('standing in a zone takes it and pays; the other team holds it up; the limit wins', async ({ duel }) => {
    test.setTimeout(120_000);
    const { code, alice, bob } = await duel(rules('dom', { limit: 50 }), { positions: false });
    const path = `rooms/${code}/game/dom`;
    await waitForValue<Dom>(path, (d) => !!d?.zones, 30_000);
    const zones = (await alice.state()).zones!;
    const team = (await alice.state()).team!;
    const enemy = (await bob.state()).team!;

    // Both in it: nobody gets it.
    await alice.teleport(zones.b.x, zones.b.y, zones.b.z);
    await bob.teleport(zones.b.x + 2, zones.b.y, zones.b.z);
    await expect(alice.page.locator('.zone-strip .zone.contested')).toHaveCount(1, { timeout: 15_000 });
    await alice.page.waitForTimeout(6_000);
    expect((await db.get<Dom>(path))!.zones.b.owner).toBeUndefined();

    // Bob leaves for A: one zone each.
    await bob.teleport(zones.a.x, zones.a.y, zones.a.z);
    await waitForValue<Dom>(path, (d) => d?.zones.b.owner === team && d.zones.a.owner === enemy, 30_000);
    await waitForValue<Record<string, number>>(`rooms/${code}/game/score`, (s) => (s?.[team] ?? 0) >= 1, 15_000);

    // Two to one from here: Alice's side gets to the limit first.
    await alice.teleport(zones.c.x, zones.c.y, zones.c.z);
    await waitForValue<Dom>(path, (d) => d?.zones.c.owner === team, 20_000);
    await db.put(`rooms/${code}/game/score`, { [team]: 48, [enemy]: 40 });
    const ended = await waitForValue(`rooms/${code}/game/ended`, (e) => !!e, 20_000);
    expect(ended).toMatchObject({ winner: team, reason: 'score' });
  });

  test('bots go for the zones, and they change hands', async ({ players, rooms }) => {
    test.setTimeout(150_000);
    const code = await rooms.seed(rules('dom'));
    let at = serverNow();
    for (const id of ['x1', 'x2', 'x3', 'x4', 'x5']) await db.put(`lobby/${code}/bots/${id}`, { skill: 'normal', at: at++ });
    const alice = await players.open('AliceDom');
    await alice.gotoLobby();
    await alice.joinByCode(code);
    await db.patch(`lobby/${code}`, { hostId: await alice.id() });
    await alice.play();
    const owners: Record<string, string | undefined> = {};
    let taken = 0;
    let retaken = 0;
    await expect.poll(async () => {
      const dom = await db.get<Dom>(`rooms/${code}/game/dom`);
      for (const [id, z] of Object.entries(dom?.zones ?? {})) {
        if (!z.owner || z.owner === owners[id]) continue;
        if (owners[id]) retaken++;
        owners[id] = z.owner;
        taken++;
      }
      return taken >= 3 && retaken >= 1;
    }, { timeout: 100_000, intervals: [400] }).toBe(true);
  });
});
