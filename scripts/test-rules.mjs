/*
 * Checks database.rules.json against the Realtime Database emulator: loads the rules into a
 * namespace of its own, then makes writes the game makes (which must be allowed) and writes a
 * cheater would try (which must be refused). Run inside the emulator:
 *
 *   npm run test:rules
 *
 * No dependencies: it talks to the emulator's REST API.
 */

import { readFile } from 'node:fs/promises';

const HOST = process.env.FIREBASE_DATABASE_EMULATOR_HOST ?? '127.0.0.1:9000';
const NS = 'rules-test';
const base = `http://${HOST}`;

const rules = await readFile(new URL('../database.rules.json', import.meta.url), 'utf8');
JSON.parse(rules); // fail early on broken JSON

async function admin(method, path, body) {
  const res = await fetch(`${base}/${path}?ns=${NS}`, {
    method,
    headers: { Authorization: 'Bearer owner' },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
}

/** An unauthenticated client write, like the game's. True if the rules allowed it. */
async function write(path, value) {
  const res = await fetch(`${base}/${path}.json?ns=${NS}`, { method: 'PUT', body: JSON.stringify(value) });
  return res.ok;
}

await admin('PUT', '.settings/rules.json', rules);
await admin('DELETE', '.json');

const entry = (over = {}) => {
  const e = { name: 'Tester', kills: 5, deaths: 2, captures: 1, wins: 1, rounds: 1, ...over };
  return { ...e, score: over.score ?? e.kills * 10 + e.captures * 30 + e.wins * 50 };
};

const ffaRules = {
  base: 'ffa', name: 'Free-for-all', short: 'FFA', loadout: 'standard', guns: true, abilities: true, ammo: true,
  limit: 25, minutes: 8, health: 100, headshotsOnly: false, respawn: 3, speed: 1, gravity: 1,
};

/** [description, path, value, should it be allowed?] run in order (later ones build on earlier ones) */
const cases = [
  ['global: first round', 'leaderboard/d_player0001', entry(), true],
  ['global: next round', 'leaderboard/d_player0001', entry({ kills: 9, deaths: 4, wins: 2, rounds: 2 }), true],
  ['global: score not matching the formula', 'leaderboard/d_player0001', entry({ kills: 10, deaths: 4, wins: 2, rounds: 3, score: 9999 }), false],
  ['global: more than 100 kills in a round', 'leaderboard/d_player0001', entry({ kills: 200, deaths: 4, wins: 2, rounds: 3 }), false],
  ['global: two rounds at once', 'leaderboard/d_player0001', entry({ kills: 10, deaths: 4, wins: 2, rounds: 4 }), false],
  ['global: kills going down', 'leaderboard/d_player0001', entry({ kills: 1, deaths: 4, wins: 2, rounds: 3 }), false],
  ['global: bad profile id', 'leaderboard/hacker', entry(), false],
  ['global: unknown field', 'leaderboard/p_browser001', { ...entry(), admin: true }, false],
  ['server: first round', 'guildboard/123456789012345678/d_player0001', entry(), true],
  ['server: bad server id', 'guildboard/not-a-server/d_player0001', entry(), false],
  ['server: score not matching the formula', 'guildboard/123456789012345678/d_player0002', entry({ score: 5000 }), false],
  ['lobby: room with a map spec', 'lobby/ROOM1', { name: 'Room', createdAt: 1, seed: 'ABC123', size: 'l', gen: 2, host: 'Tester', mode: 'ffa' }, true],
  ['lobby: unknown map size', 'lobby/ROOM1/size', 'xl', false],
  ['lobby: generator version not a number', 'lobby/ROOM1/gen', '2', false],
  ['lobby: seed too long', 'lobby/ROOM1/seed', 'ABCDEFGHIJKLMNOPQ', false],
  ['lobby: an asymmetric map', 'lobby/ROOM1/asym', true, true],
  ['lobby: asym not a boolean', 'lobby/ROOM1/asym', 'yes', false],
  ['lobby: a Domination room', 'lobby/ROOM2', { name: 'Zones', createdAt: 1, host: 'Tester', mode: 'dom', rules: { ...ffaRules, base: 'dom', name: 'Domination', short: 'DOM', limit: 150 } }, true],
  ['lobby: a made-up mode', 'lobby/ROOM3', { name: 'Room', createdAt: 1, host: 'Tester', mode: 'koth' }, false],
  ['lobby: rules with bots', 'lobby/ROOM1/rules', { ...ffaRules, bots: 6, botSkill: 'hard' }, true],
  ['lobby: too many bots', 'lobby/ROOM1/rules/bots', 50, false],
  ['lobby: expert bots', 'lobby/ROOM1/rules/botSkill', 'expert', true],
  ['lobby: unknown bot skill', 'lobby/ROOM1/rules/botSkill', 'godlike', false],
  ['lobby: a bot member', 'lobby/ROOM1/members/b_ABCD2345', 'BOT Ava', true],
  ['lobby: a bot on the list', 'lobby/ROOM1/bots/s_abc', { base: 'Kai', skill: 'expert', team: 'red', at: 1 }, true],
  ['lobby: a bot with no level', 'lobby/ROOM1/bots/s_def', { base: 'Kai', at: 1 }, false],
  ['lobby: a bot on a made-up team', 'lobby/ROOM1/bots/s_abc/team', 'green', false],
  ['lobby: a bot with a long name', 'lobby/ROOM1/bots/s_abc/base', 'Bartholomew', false],
  ['game: round on a map', 'rooms/ROOM1/game', { round: 0, seed: 'ABC123', size: 'm', gen: 2, mapHash: 123456 }, true],
  ['game: unknown map size', 'rooms/ROOM1/game/size', 'huge', false],
  ['game: map fingerprint not a number', 'rooms/ROOM1/game/mapHash', 'abc', false],
  ['game: an asymmetric map', 'rooms/ROOM1/game/asym', true, true],
  ['game: asym not a boolean', 'rooms/ROOM1/game/asym', 1, false],
  ['profile: first challenge done', 'profiles/p_browser001', { bonus: 100, day: '2026-12-28', got: { heads: 5, kills: 3 }, done: { heads: true }, look: 'camo.gold.sand' }, true],
  ['profile: the next', 'profiles/p_browser001', { bonus: 300, day: '2026-12-29', got: { rounds: 1 }, look: 'camo.gold.sand' }, true],
  ['profile: more points than a day has', 'profiles/p_browser001/bonus', 5000, false],
  ['profile: points going down', 'profiles/p_browser001/bonus', 0, false],
  ['profile: a new look', 'profiles/p_browser001/look', 'plain.stock.black', true],
  ['profile: a look the size of a book', 'profiles/p_browser001/look', 'x'.repeat(200), false],
  ['profile: bad id', 'profiles/hacker', { bonus: 0 }, false],
  ['profile: unknown field', 'profiles/p_browser001/admin', true, false],
  ['unknown top-level path', 'admin/flag', true, false],
];

let failed = 0;
for (const [name, path, value, allowed] of cases) {
  const ok = (await write(path, value)) === allowed;
  if (!ok) failed++;
  console.log(`${ok ? '✓' : '✗'} ${name} (${allowed ? 'allowed' : 'refused'} expected)`);
}

await admin('DELETE', '.json');
if (failed) {
  console.error(`\n${failed} of ${cases.length} rule checks failed`);
  process.exit(1);
}
console.log(`\nAll ${cases.length} rule checks passed`);
