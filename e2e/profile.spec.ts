import { db, waitForValue } from './support/db';
import { expect, rules, test, uniqueName } from './support/fixtures';
import { DUEL } from './support/player';

const entry = (name: string, kills: number) => ({ name, kills, deaths: 0, captures: 0, wins: 0, rounds: 1, score: kills * 10 });

test.describe('levels, challenges and looks', () => {
  test('a look is picked in the lobby, seen by others, and a finished round adds to the level', async ({ players, rooms }) => {
    const profile = `p_e2elook${process.pid % 10000}${Date.now() % 100000}`;
    try {
      // 2,000 points: level 8 (100 for the first level, 50 more each time).
      await db.put(`leaderboard/${profile}`, entry('Looker', 200));
      const alice = await players.open(uniqueName('Alice'));
      await alice.context.addInitScript((id) => localStorage.setItem('fps-profile', id), profile);
      await alice.gotoLobby();
      await expect(alice.page.locator('.lobby-profile')).toContainText('Level 8');
      await alice.page.getByRole('tab', { name: 'Profile' }).click();
      const panel = alice.page.locator('#panel-profile');
      await expect(panel).toContainText('Level 8');
      await expect(panel.locator('.challenges li')).toHaveCount(3);
      await expect(panel.getByRole('button', { name: /^Tiger/ })).toBeDisabled();
      await panel.getByRole('button', { name: 'Camo' }).click();
      await panel.getByRole('button', { name: 'Desert' }).click();
      await expect(panel.getByRole('button', { name: 'Desert' })).toHaveAttribute('aria-pressed', 'true');
      await waitForValue(`profiles/${profile}/look`, (l) => l === 'camo.desert.black');

      // In a match, Bob sees it, and the level.
      const code = await rooms.seed(rules('ffa', { limit: 5, respawn: 1 }));
      const bob = await players.open(uniqueName('Bob'));
      await alice.page.getByRole('tab', { name: 'Rooms' }).click();
      await alice.joinByCode(code);
      await bob.gotoLobby();
      await bob.joinByCode(code);
      await Promise.all([alice.play(), bob.play()]);
      const aliceId = await alice.id();
      await waitForValue(`rooms/${code}/players/${aliceId}`, (p) => p?.lv === 8 && p?.look === 'camo.desert.black');
      await expect.poll(() => bob.page.evaluate((id) => (window as any).game.remotes.get(id)?.lookNow, aliceId)).toBe('camo.desert.black');
      await bob.page.keyboard.down('Tab');
      await expect(bob.page.locator('#match-summary tr', { hasText: alice.name }).locator('.badge.level')).toHaveText('8');
      await bob.page.keyboard.up('Tab');

      // The round ends: 5 kills and a win are 100 points, and any challenge finished is 100 more.
      await alice.teleport(...DUEL.a, DUEL.aYaw);
      await bob.teleport(...DUEL.b, DUEL.bYaw);
      await alice.waitForRemote(bob, DUEL.b);
      await db.put(`rooms/${code}/players/${aliceId}/kills`, 4);
      await expect.poll(async () => (await alice.state()).kills).toBe(4);
      await alice.kill(bob);
      await waitForValue(`rooms/${code}/game/ended`, (e) => !!e);
      const gains = await alice.page.waitForFunction(() => (window as any).game.hud.get().gains).then((h) => h.jsonValue());
      expect(gains).toMatchObject({ from: 8, points: 100 + 100 * gains.finished.length });
      const saved = await waitForValue(`profiles/${profile}`, (p) => !!p?.day);
      expect(saved).toMatchObject({ look: 'camo.desert.black', bonus: 100 * gains.finished.length });
    } finally {
      await Promise.all([db.del(`leaderboard/${profile}`), db.del(`profiles/${profile}`)]);
    }
  });
});
