import { expect, rules, test, uniqueName } from './support/fixtures';
import type { Page } from '@playwright/test';
import { db, waitForValue } from './support/db';

/** A pretend controller the page reads like a real one */
const plugIn = (page: Page) => page.addInitScript(() => {
  const pad = { connected: true, mapping: 'standard', id: 'Xbox Wireless Controller', index: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) };
  (window as any).pad = pad;
  navigator.getGamepads = () => [pad as unknown as Gamepad, null, null, null];
});
const B = { a: 0, x: 2, rt: 7, view: 8, menu: 9, up: 12, down: 13 };
const set = (page: Page, button: number, down: boolean) => page.evaluate(([b, d]) => {
  (window as any).pad.buttons[b as number] = { pressed: d, touched: d, value: d ? 1 : 0 };
}, [button, down] as const);
const tap = async (page: Page, button: number) => {
  await set(page, button, true);
  await page.waitForTimeout(150);
  await set(page, button, false);
  await page.waitForTimeout(150);
};
const sticks = (page: Page, axes: number[]) => page.evaluate((a) => { (window as any).pad.axes = a; }, axes);

test.describe('controller', () => {
  test('starts, moves, looks, shoots, and pauses; prompts follow what is in use', async ({ players, rooms }) => {
    const code = await rooms.seed(rules('tdm'));
    const alice = await players.open(uniqueName('Alice'));
    await plugIn(alice.page);
    await alice.gotoLobby();
    await alice.joinByCode(code);
    await expect(alice.page.locator('#pause-overlay')).toBeVisible();

    await tap(alice.page, B.menu);
    await expect.poll(async () => (await alice.state()).locked).toBe(true);
    await expect(alice.page.locator('#pause-overlay')).toHaveCount(0);

    // The left stick walks forward; the right one turns right (yaw goes down).
    const before = await alice.state();
    await sticks(alice.page, [0, -1, 0, 0]);
    await expect.poll(async () => {
      const { pos } = await alice.state();
      return Math.hypot(pos[0]! - before.pos[0]!, pos[2]! - before.pos[2]!);
    }).toBeGreaterThan(0.5);
    await sticks(alice.page, [0, 0, 1, 0]);
    await expect.poll(async () => (await alice.state()).yaw).toBeLessThan(before.yaw - 0.3);
    await sticks(alice.page, [0, 0, 0, 0]);
    await expect.poll(async () => (await alice.state()).speed).toBeLessThan(0.1);

    // The trigger empties some of the magazine, X fills it.
    await set(alice.page, B.rt, true);
    await expect.poll(async () => (await alice.state()).ammo).toBeLessThan(28);
    await set(alice.page, B.rt, false);
    await tap(alice.page, B.x);
    await expect.poll(async () => (await alice.state()).ammo).toBe(30);

    // The scoreboard while it's held, the emote wheel by its button.
    await set(alice.page, B.view, true);
    await expect(alice.page.locator('#match-summary')).toBeVisible();
    await set(alice.page, B.view, false);
    await expect(alice.page.locator('#match-summary')).toHaveCount(0);
    await set(alice.page, B.down, true);
    await expect(alice.page.locator('.emote-slot').first()).toBeVisible();
    await sticks(alice.page, [0, 0, 0, -1]);
    await expect(alice.page.locator('.emote-slot.on')).toContainText('Wave');
    await sticks(alice.page, [0, 0, 0, 0]);
    await set(alice.page, B.down, false);
    await expect(alice.page.locator('#emoting')).toBeVisible();

    // Prompts name buttons, then keys again once the keyboard is touched.
    const reload = () => alice.page.locator('#abilities kbd, .slots kbd').first();
    await expect(reload()).toHaveText('LB');
    await alice.page.keyboard.press('KeyL');
    await expect(reload()).toHaveText('1');

    await tap(alice.page, B.menu);
    await expect(alice.page.locator('#pause-overlay')).toBeVisible();
    await alice.page.getByRole('tab', { name: 'Controls' }).click();
    await expect(alice.page.locator('.pause-frame')).toContainText('D-pad ↑');
    // Nothing gets through to the game while paused.
    const paused = await alice.state();
    await set(alice.page, B.rt, true);
    await sticks(alice.page, [0, -1, 1, 0]);
    await alice.page.waitForTimeout(500);
    expect(await alice.state()).toMatchObject({ ammo: paused.ammo, yaw: paused.yaw });
  });

  test('kills with it, and votes for the next map', async ({ duel }) => {
    const { code, alice, aliceId, bobId } = await duel(rules('ffa', { limit: 5 }));
    await alice.page.evaluate(() => {
      const pad = { connected: true, mapping: 'standard', id: 'DualSense', index: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
      (window as any).pad = pad;
      navigator.getGamepads = () => [pad as unknown as Gamepad];
    });
    await expect(alice.page.locator('#toasts')).toContainText('Options starts and pauses');
    await db.put(`rooms/${code}/players/${aliceId}/kills`, 4);
    await expect.poll(async () => (await alice.state()).kills).toBe(4);
    await set(alice.page, B.rt, true);
    await expect.poll(async () => {
      await alice.page.evaluate((id) => (window as any).game.test.aimAt(id, 'head'), bobId);
      return (await alice.state()).kills;
    }, { intervals: [50] }).toBe(5);
    await set(alice.page, B.rt, false);
    await waitForValue(`rooms/${code}/game/ended`, (e) => !!e?.choices);
    await tap(alice.page, B.up);
    await waitForValue(`rooms/${code}/game/ended/votes`, (v) => v?.[aliceId] === 1);
  });
});
