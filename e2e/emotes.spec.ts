import { expect, rules, test, uniqueName } from './support/fixtures';
import type { Player } from './support/player';

const emoteSeen = (p: Player, id: string) => p.page.evaluate((who) => (window as any).game.test.remoteEmote(who) as string | null, id);
/** The wheel's four choices (it has no size of its own) */
const wheel = (p: Player) => p.page.locator('#emote-wheel');
const open = (p: Player) => expect(wheel(p).locator('.emote-slot').first()).toBeVisible();

test.describe('emotes', () => {
  test('hold the key, point at one, let go: the others see it, and moving ends it', async ({ duel }) => {
    const { alice, bob, aliceId } = await duel(rules('tdm'));
    const { keyboard } = alice.page;

    // The wheel, picked from with the mouse (which doesn't turn the view meanwhile).
    await keyboard.down('KeyT');
    await open(alice);
    const yaw = await alice.page.evaluate(() => (window as any).game.player.yaw as number);
    await alice.page.evaluate(() => document.dispatchEvent(new MouseEvent('mousemove', { movementX: 0, movementY: -60 })));
    await expect(wheel(alice).locator('.emote-slot.on')).toContainText('Wave');
    expect(await alice.page.evaluate(() => (window as any).game.player.yaw as number)).toBe(yaw);
    await Promise.all([
      expect.poll(() => emoteSeen(bob, aliceId), { intervals: [50] }).toBe('wave'),
      expect(alice.page.locator('#emoting')).toHaveText('👋'),
      keyboard.up('KeyT'),
    ]);
    await expect(wheel(alice)).toHaveCount(0);
    // It's over by itself.
    await expect.poll(() => emoteSeen(bob, aliceId)).toBeNull();
    await expect(alice.page.locator('#emoting')).toHaveCount(0);

    // Letting go in the middle does nothing; a number picks at once.
    await keyboard.down('KeyT');
    await open(alice);
    await keyboard.up('KeyT');
    await expect(wheel(alice)).toHaveCount(0);
    await expect(alice.page.locator('#emoting')).toHaveCount(0);
    await keyboard.down('KeyT');
    await Promise.all([
      expect.poll(() => emoteSeen(bob, aliceId), { intervals: [50] }).toBe('salute'),
      expect(alice.page.locator('#emoting')).toHaveText('🫡'),
      keyboard.press('Digit4'),
    ]);
    // Walking off ends it.
    await keyboard.up('KeyT');
    await keyboard.down('KeyW');
    await expect(alice.page.locator('#emoting')).toHaveCount(0, { timeout: 1_500 });
    await keyboard.up('KeyW');
  });

  test('on a touch screen the ☺ button opens it, and a tap picks', async ({ players, rooms }) => {
    const p = await players.open({ name: uniqueName('Waver'), touch: true });
    await p.page.addInitScript(() => localStorage.setItem('fps-touch-intro', '1'));
    const code = await rooms.seed(rules('ffa'));
    await p.gotoLobby();
    await p.joinByCode(code);
    await p.page.getByRole('button', { name: 'Tap to play' }).click();
    const button = p.page.getByRole('button', { name: 'Emotes' });
    await button.dispatchEvent('pointerdown');
    await open(p);
    await button.dispatchEvent('pointerdown');
    await expect(wheel(p)).toHaveCount(0);
    await button.dispatchEvent('pointerdown');
    await wheel(p).getByText('Cheer').dispatchEvent('pointerdown');
    await expect(p.page.locator('#emoting')).toHaveText('🙌');
    await expect(wheel(p)).toHaveCount(0);
  });
});
