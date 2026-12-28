import { db } from './support/db';
import { expect, rules, test } from './support/fixtures';

/*
 * Inside Discord the game runs in an Activity iframe, talking to Discord's client through
 * postMessage. That handshake can't happen outside Discord, so this only checks that the
 * Discord lobby takes over (and doesn't fall back to the browser lobby) when launched as one.
 */
test('launched as a Discord Activity, it waits for Discord', async ({ players }) => {
  const p = await players.open('Discordian');
  await p.page.goto('/?frame_id=e2e&instance_id=e2e&platform=desktop');
  await expect(p.page.locator('#lobby')).toBeVisible();
  await expect(p.page.locator('#lobby')).toContainText(/Connecting to Discord|Could not connect to Discord/);
  await expect(p.page.getByLabel('Your name')).toHaveCount(0);
  await expect(p.page.getByRole('tab', { name: 'Create room' })).toHaveCount(0);
});

test('Discord pictures show on the scoreboard; one that will not load, or is not from Discord, is a colour dot', async ({ duel }) => {
  const { code, alice, bob, bobId } = await duel(rules('tdm'));
  const good = `123456789012345678/${'a'.repeat(32)}`;
  const gone = `123456789012345679/${'b'.repeat(32)}`;
  const asked: string[] = [];
  await alice.page.route('https://cdn.discordapp.com/**', async (route) => {
    asked.push(route.request().url());
    if (route.request().url().includes('b'.repeat(32))) await route.abort();
    else await route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#5865f2"/></svg>' });
  });
  const row = (name: string) => alice.page.locator('#match-summary tr', { hasText: name });
  const board = async (av: string) => {
    await db.put(`rooms/${code}/players/${bobId}/av`, av);
    await alice.page.waitForTimeout(400);
    await alice.page.keyboard.up('Tab');
    await alice.page.keyboard.down('Tab');
  };
  await board(good);
  await expect(row(bob.name).locator('img.face')).toBeVisible();
  await expect(row(alice.name).locator('img')).toHaveCount(0);
  await expect(row(alice.name).locator('.dot')).toBeVisible();
  await board(gone);
  await expect(row(bob.name).locator('.dot')).toBeVisible();
  const before = asked.length;
  await board('https://example.com/spy.png');
  await expect(row(bob.name).locator('.dot')).toBeVisible();
  await expect(row(bob.name).locator('img')).toHaveCount(0);
  expect(asked).toHaveLength(before);
});
