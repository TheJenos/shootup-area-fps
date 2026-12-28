# Arena FPS: next roadmap

## Context

You asked for ideas to improve the game, picked all four themes (Horde upgrade, squad play, Domination, progression), asked for a full roadmap, and said you play a mix of modes. The shooting, maps, bots and graphics are in good shape. What's thin is playing *together* (no way to point at things, choose the next map or save a teammate) and reasons to come back.

The audience is friends and Discord servers, so feel, robustness and first-run experience come before anti-cheat.

**How it's ordered:** things that help every mode first, then Horde, then the new mode, then progression. Each milestone is playable on its own, so you can stop or reorder after any of them.

| # | Milestone | What players notice | Database rules deploy |
|---|---|---|---|
| 1 | Pings and comfort | Point things out; colour-blind colours; gentler flashbang | no |
| 2 | Map vote and warm-up | Choose the next map; fresh start when a friend joins | no |
| 3 | Horde: downed and revive | Save each other instead of sitting out | no |
| 4 | Horde: special zombies | Brute, spitter, boss every 5 waves | no |
| 5 | Domination | New mode with three zones | **yes** |
| 6 | Emotes and leg damage | Wave, salute; leg shots hurt less | no |
| 7 | Horde: points and shop | Spend kills between waves | no |
| 8 | Progression | Levels, daily challenges, looks | **yes** |
| 9 | Discord and gamepad | Avatars, invite button, controller | no |

## Rules for every milestone

- **Keep `src/game/game.ts` from growing** (5,602 lines). Rules go in a pure file with unit tests, like `horde.ts`, `infection.ts` and `snd.ts`. Wiring goes in a small controller with a narrow `XxxApi` interface, like `BotHostApi` in `src/game/bot/botHost.ts`.
- **Netcode stays as it is.** Each client owns its own player. The room owner referees through `net.mutateGame`, with `round` guards as in `refereeHorde()`. One-off actions are events (`OutgoingEvent` in `src/types.ts`, `net.sendEvent`).
- **Every action needs three inputs:** a rebindable key (`ACTIONS` and `DEFAULT_BINDINGS` in `src/game/settings.ts`), a touch button (`src/ui/TouchControls.tsx`) and a hint (`src/game/hints.ts`). If a player's saved bindings already use a new default key, leave the new action unbound.
- **Bots must cope** with each new mechanic. They get scripted goals; no retraining is planned.

---

## 1. Pings and comfort

**Pings.** Middle-click or `G` marks what you're aiming at for teammates, for about 6 s.
- New `src/game/pings.ts` (pure): type (`go`, `enemy`, `item`), expiry, one live ping per player, at most 3 in 5 s.
- New event `ping {p, k}`. Receivers show it only when `isAlly(from)`; in free-for-all the action is off.
- Draw with `src/game/objectiveMarkers.ts` (already has edge arrows and distance) and `src/game/minimap.ts`. Add a positional sound.
- An `enemy` ping feeds teammate bots' `known` list in `GoalInput` (`src/game/bot/objective.ts`), so they respond.

**Comfort** (`settings.ts`, `src/ui/SettingsPanel.tsx`)
- **Team colours:** Standard or Colour-blind friendly (orange and sky blue). Change `TEAM_INFO` in `src/game/modes.ts` in place, as `setFlagBases` does, then recolour what's already built. Search for hard-coded copies of the two hex values, including CSS.
- **Soft flashbang:** fades to dark grey instead of white, same duration, so it's no advantage. On by default when reduced motion is on. Applied where `hud.update({ flash })` is set and in its CSS.
- **Phones:** vibrate on being hit, a kill and dying (with a switch), and keep the screen awake during a match, asking again on `visibilitychange`. Both do nothing where unsupported.

## 2. Map vote and warm-up

**Map vote.** The results screen offers three choices: same map, or one of two new ones.
- `RoundEnd` gains `choices` (3 seeds) and `votes` (player id → index). `finishRound()` fills in `choices`.
- Each vote is a `mutateGame` that also sets **`nextSeed` to the current leader**, so `requestNextRound()` and everything after it keep working. Ties go to the earlier choice. With no votes the first new map wins, as today.
- Voting closes 3 s before the round changes, and only then does the next map start building. Raise `RESULTS_TIME` from 6 to 9 s so there's time when there's no MVP replay.
- Cards use `src/ui/MapPreview.tsx`. Keys `1`–`3` vote while the mouse is captured; tap on touch.
- Check that "same map" really resets: the round changes but the seed doesn't.

**Warm-up.** When you're the only one in the room, bots included, the clock is held and nothing counts.
- Pure `shouldWarmUp(mode, participants)`; Horde is excluded because it works solo.
- `game.warm` is set by the owner. When a second participant joins, the owner starts a new round on the same seed, clearing scores and the clock.
- **Risk:** many e2e specs seed a one-player room and then add a second. Seed `warm: false` in `e2e/support/db.ts` to opt out, and add one spec for warm-up itself.

## 3. Horde: downed and revive

At zero health in a live wave you go **down** instead of dying: you can crawl and look, but not shoot. A teammate holds `E` for 3 s to bring you back at 40% health. After 25 s you die and sit out the wave, as now.

- Pure rules in new `src/game/downed.ts`: `canGoDown(standing)`, bleed-out time, revive time and range.
- The player record gains `down` (server time you bleed out) and stays `alive: true`, so the body remains.
- In `takeDamage()`, branch before `die()`. Deaths, dropped loot and the kill event happen only on real death.
- **Nobody else standing means no downed state**, so solo play is unchanged. `Survivors.alive` must count only those standing, so `refereeCall` still ends the round when everyone is down.
- Reviving reuses the S&D hold-to-act code (`this.channel`). It sends a `revive` event and the downed player's own client applies it.
- `waveCleared()` also lifts anyone who's down.
- Zombies ignore downed players (filter before `pickPrey` in `src/game/bot/zombie.ts`), otherwise a revive is hopeless.
- Bots go down too, and the nearest standing bot goes to revive (`holdsRole` in `objective.ts`; hold handled in `botHost.ts`).
- Show a world marker with the time left, a lying pose in `src/game/remotePlayer.ts`, a red vignette, and a downed state in the scoreboard.

## 4. Horde: special zombies

| Kind | From wave | Behaviour |
|---|---|---|
| Brute | 4 | Slow, 1.25× size, about 4× health, heavy claws |
| Spitter | 6 | Keeps its distance, lobs acid that leaves a small pool |
| Boss | 5, 10, 15… | One per wave, 1.5× size, health grows with player count |

- `HordeZombie` in `src/game/horde.ts` gains `kind`, `toughness` and `scale`; `zombieFor()` decides the mix. Cap spitters at 3 alive.
- **Health:** records can't exceed 200 (`MAX_RECORD_HP`, enforced by the database rules). Keep that, and divide incoming damage by `toughness` in `BotHost.hurt()`. Health bars stay correct and no rules deploy is needed.
- The player record gains `kind`, sent on every `bringOn()`, because bodies are reused as different zombies.
- Scale the model and hitboxes together in `remotePlayer.ts`, the matching `hitPlayer()` in `src/game/bot/hitscan.ts`, and the kill cam. Keep the physics capsule normal-sized so big ones still fit the map's routes.
- Acid reuses the molotov path (`ThrownEvent`, `pendingThrown`, `setOff`, `fieldfx.ts`) with a new `spit` type, green, with lower damage.
- `HordeRecord` gains `boss: true` once it has spawned, so a change of room owner doesn't bring a second.
- HUD: a boss health bar and an announcement. Add a growl per kind in `src/game/audio.ts`.

## 5. Domination

Two teams fight over zones A, B and C. Each held zone pays 1 point every 5 s; first to 150 wins, 10-minute limit. Holding two of three wins in just over 6 minutes.

- **Zones** (new `src/game/domination.ts`, pure): points at 25%, 50% and 75% of the length of the `main` route in `MapData.layout.routes`. The classic map has no layout, so space them between the two flags. Derived from existing map data like `bombSites()` in `snd.ts`, so **no `GENERATOR_VERSION` bump**.
- **Capturing:** 5 s for one player, and faster with two or more. Both teams present pauses it.
- **Record** `game/dom`: per zone the owner, capturing team, progress, rate and time of last change. Write only when that changes; clients work out progress in between. A `paidAt` time stops double pay when the room owner changes.
- **Register the mode** by following every place that names `'hrd'`: `GameMode` in `types.ts`, `MODES` in `modes.ts`, presets, validation and goal text in `rules.ts`, `ModeEditor`, `ModeGrid`, `ModePicker`, `MapPreview`, `MatchSummary`, Discord presence in `game.ts`, and `e2e/support/db.ts`.
- **Database rules:** add `dom` to both the lobby `mode` and `rules.base` checks, with cases in `scripts/test-rules.mjs`. **Deploy the rules before the client**, or creating a Domination room is refused.
- **Showing it:** zone rings like the bomb sites (`src/game/bombsites.ts`), objective markers, minimap letters and an A/B/C strip in the HUD.
- **Bots:** `domGoal()` in `objective.ts`. Spread out with `holdsRole`, prefer the nearest zone that isn't ours, and leave one defender when ahead.
- **Map check:** add to `scripts/check-maps.ts` that all three zones are reachable, on open floor, and roughly equally far from both spawns.

## 6. Emotes and leg damage

- **Emotes:** hold `T` for a wheel of wave, salute, cheer and point. A new `emote` event; poses are layered on bones in `remotePlayer.ts` using the existing `posed` restore list. Moving or shooting cancels it. Others see it; you see a small icon.
- **Leg damage:** 0.75× below the hips for guns. New `src/game/hitModel.ts` works from the height of the hit, shared by `weapon.ts` and `bot/hitscan.ts`, so it needs no new hitboxes and works while crouching. Headshots don't change.
- Arms are left out: there's no separate arm hitbox, and 0.9× would be hard to notice.
- Run `npm run eval:bots` before and after to confirm bot levels still rank correctly.

## 7. Horde: points and shop

- Earn points for damage, kills, revives and clearing waves. Kept by each client and saved through `src/game/session.ts`, so a reconnect keeps them. Reset each round.
- During the break, `B` opens a panel (built from `MenuShell.tsx` pieces) with guns, abilities, armour and faster revive. Raise `BREAK` from 12 to 20 s, with a "ready" vote to skip.
- The free heal and ammo refill between waves stays; the shop is extra, not a tax.
- Prices and earnings are pure functions in new `src/game/shop.ts`. Bots don't shop.
- Built after milestones 3 and 4 so prices are tuned against the real difficulty.

## 8. Progression

- **Levels** come from the existing leaderboard score plus bonus points from challenges, so current players start with the level they've earned.
- **Daily challenges:** three a day, the same for everyone, picked from a pool using the UTC date as the seed (server time). Examples: 5 headshots, 2 captures, revive a teammate, reach wave 8. Counted from the existing round `stats` and `moments.ts`.
- **Looks:** uniform patterns, gun finishes and helmet colours unlocked by level. Cosmetic only. **Team colour stays the dominant colour**, and zombies never get looks. The player record carries a small `look` id set, applied in `character.ts` and `guns.ts`.
- **Storage:** new `profiles/{profileId}` holding `bonus`, `day`, `done` and `look`. It's separate because leaderboard entries reject extra fields. Uses the ids in `src/net/leaderboard.ts`. Rules cap how much one write can add.
- New pure `src/game/progress.ts` and `src/net/profile.ts`. Shown in the lobby, with the level on the scoreboard and gains on the results screen.
- Client-reported, like the leaderboard: fine among friends, not cheat-proof.

## 9. Discord and gamepad

- **Avatars** on the scoreboard and kill feed. `connectDiscord()` already receives the user; keep the avatar hash and fall back to the colour dot. This makes a player's Discord id visible to others in the room.
- **Invite button** in the Discord lobby and pause menu, hidden when unavailable.
- **Gamepad:** new `src/game/gamepad.ts`, read once per frame and fed into the same actions as keyboard and touch, with dead zone, look curve and light aim slowdown. Covers playing and pausing; menus stay mouse, touch or keyboard.
- **Check first** in Discord's current docs: image loading from its CDN, the invite command's requirements, and whether the Activity frame permits gamepad and wake lock.

## Left out

Designed bomb sites (3.12 in the older roadmap), matchmaking, server-side anti-cheat and retraining the bots. None of them helps a group of friends as much as the above.

---

## Verification

**Every milestone**
1. `npm run typecheck` and `npm test`, run in parallel. Each new pure file gets unit tests in `src/game/__tests__/`. `gear.test.ts` "lob a grenade" already fails now and then because of random spawns.
2. A real match on the emulator (`npm run emulator` and `npm run dev:emu`) with two browser windows and bots. Console must be clean.
3. Screenshots at 1280, 1920 and 2560 wide, plus a phone size.
4. Only the e2e specs that cover the change. The full suite takes about 15 minutes, so I'll offer it rather than run it each time.

**By milestone**

| # | Extra checks |
|---|---|
| 1 | Ping reaches a teammate and not an enemy; both palettes in every team mode; `settings`, `touch` specs |
| 2 | Two voters, a tie, no votes, owner leaving mid-vote; `round-clock`, `ffa-scoring`, `room-owner` specs |
| 3 | Revive, bleed-out, everyone down, solo, wave cleared while down; `horde`, `snd` specs |
| 4 | Boss wave with an owner change; frame time with 14 zombies; `horde`, `killcam` specs |
| 5 | `npm run test:rules`, `npm run test:maps`; an all-bot match where zones change hands; new `domination` spec |
| 6 | `npm run eval:bots` before and after; `combat` spec |
| 7 | Reconnect keeps points; can't buy outside the break; `horde` spec |
| 8 | `npm run test:rules`; day rollover; existing players keep their score; `leaderboard` spec |
| 9 | Inside a real Discord Activity (needs you); `discord`, `touch` specs |

**Needs you:** `npm run deploy:rules` before releasing milestones 5 and 8, trying Horde balance with real people after 4 and 7, and testing in Discord for 9. I'll commit only when you ask.

**First step once approved:** milestone 1, starting with pings.
