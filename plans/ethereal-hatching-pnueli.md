# Arena FPS: new 3D models

## What changed while building (28 December 2026)

- **No Meshy.** The user asked for a free or local way: everything was made on this Mac with TripoSG (MIT). No cost, no account.
- **Cover is built in code** (`scripts/model-shapes.mjs`) after the concept pictures: generated crates and barrels came out crumpled, even at 1,000 triangles. The low concrete wall keeps its box.
- **Triangles:** items 700 to 1,400 (not 500), cover 200 to 760. Files: items 330 KB, cover 107 KB, zombies 465 KB, bodies 290 KB; 1.2 MB together.
- **The medkit is green** with a white cross: a red cross is a protected emblem, and red looked brown in the pickup's glow.

## Context

You asked for model ideas and chose all four groups (zombies, items and gadgets, map props, player characters), made with AI, for up to about 2 MB of extra download.

Today every zombie is the soldier tinted green, pickups and gadgets are plain boxes and spheres, and crates, barrels and containers are textured boxes. Players all share one body.

The goal is for each of these to be recognisable at a glance, without changing how anything plays: **hitboxes, map layouts, collisions and team colours stay as they are.**

## The ideas

| Group | Models | Limit (triangles each) | File and size limit |
|---|---|---|---|
| **Zombies** | Walker (torn clothes; the runner shares it), Brute (huge arms and shoulders), Spitter (swollen throat and belly), Boss (bone plates, horns) | 4,000 | `zombies.glb`, 600 KB |
| **Items** | Medkit, ammo box, shield cell, speed injector, dash thruster, lifesteal vial, cloak device, scanner, folding wall, frag, smoke, flashbang, molotov | 500 | `items.glb`, 300 KB (with gadgets) |
| **Gadgets** | Turret (base and turning head as two parts), mine, bomb case | 1,000 | same file |
| **Map props** | Barrel, crate, shipping container, sandbags, concrete barrier, pallets | 800 | `cover.glb`, 400 KB |
| **Player bodies** | Scout (light, hood and goggles), Heavy (thick vest, full helmet); the current soldier stays the default | 5,000 | `bodies.glb`, 500 KB |

The limits add up to 1.8 MB. The build fails if a file goes over its limit.

## How the models get made

**Recommended service: Meshy.** Its API lets you set the triangle count and ask for a T-pose, which matches our skeleton's rest pose. Paid output is yours with commercial use included.

- **Trial on the free plan ($0):** 100 credits a month and 10 downloads, made with its "Lite" model. Output is CC BY 4.0, so anything we kept would need a credit.
- **Then one month of Pro ($20 on 28 December, shown as a sale price; 1,000 credits):** needed for API access. About 28 models at roughly 15 credits each is about 420 credits, leaving room for around one retry each. The 15 is my reading of their price list; the first paid model confirms it.

No generator is connected here, and this Mac has only about 3 GB free, too little to run one locally.

**Steps for each model**
1. **Concept picture:** made locally with the image model already on this Mac. Plain background, one object, chunky low-poly shapes and flat colours. Characters are in a T-pose, with each area (uniform, gear, skin, visor) in its own strong colour.
2. **Generate:** picture to textured GLB, saved in `assets-src/generated/` (already ignored by git).
3. **Clean up** with a new `scripts/build-models.mjs`, modelled on `scripts/build-props.mjs`: reduce triangles, set size, facing and origin, turn the texture into flat colours, drop the texture, compress, check limits.
4. **Look at it** in the game before accepting it. Two failed tries means using a free CC0 model instead (Quaternius Zombie Apocalypse Kit for zombies) or keeping today's shape.

The API key goes in `.env.local` (ignored by git) as `MESHY_API_KEY`, **never** with a `VITE_` prefix, which would put it in the public site. Prompts describe only the object: no names or project details.

## Stages

### 1. Trial: one item and one zombie

Medkit and Walker, through the whole process. The Walker tests the only real technical risk: fitting a generated body to our skeleton.

**Fitting bodies:** we don't use the service's own rig. The clean-up script lines the new body up with the soldier's T-pose and copies bone weights from the nearest points on the soldier's surface, using the skeleton in `Soldier.glb`. Walking, arm poses, death physics and hitboxes then keep working unchanged.

**Go on only if** the Walker walks, crouches, reaches, swings and falls without tearing, and both look clearly better than now. I'll show you screenshots, and **you decide before paying for Pro.** If bodies fail but items work, stages 2 and 3 still go ahead, and zombies come from the CC0 kit.

### 2. Items and gadgets
- New `src/game/itemModels.ts`: loads `items.glb` once, following `loadGunModels()` in `src/game/guns.ts`, and hands out copies.
- Use it in `src/game/pickups.ts` (`iconMesh`, `ammoMesh`), `grenades.ts` (thrown items), `fieldfx.ts` (turret and mine; keep the `head` and `muzzle` points) and `bombsites.ts`.
- Pickups keep their coloured ring and beam, so people still find them the way they do now.

### 3. Map props
- **Only the drawing changes.** Boxes, collisions and bullets stay the same, so there's no `GENERATOR_VERSION` bump and old map codes still work.
- Add an optional `look` to `MapBox` (`src/game/mapgen/types.ts`), set by `crate`, `barrels`, `container`, `sandbags`, `lowWall` and `pallets` in `mapgen/objects.ts`. It uses no random numbers and stays out of the map hash.
- `addVisual()` in `src/game/world.ts` draws the model stretched to its box and tinted with the box's colour. Models must fill the box, so nobody gets shot through a gap or hits an invisible edge.
- Repeated props are instanced, as in `src/game/props.ts`.

### 4. Zombies
- `src/game/character.ts` gains `loadZombies()`, called only for Horde and Infection.
- `src/game/remotePlayer.ts` attaches each body to the existing skeleton and shows the right one in `setKind()` and `setColor()`. That covers bodies reused for another kind and Infection players who turn mid-round.
- Keep the glowing eyes, each kind's tint and the size in `ZOMBIE_KINDS`. Infection uses the Walker.

### 5. Player bodies
- Uniform, gear, skin and visor stay separate materials with the current names, so team colours, uniform patterns, helmet colours and the cloak keep working.
- Add `body` as a fourth part of the look in `src/game/looks.ts` ("pattern.finish.helmet.body"). Older saved looks read as the soldier. It fits the database's 40-character limit, so no rules deploy.
- Unlock by level: Scout at 9, Heavy at 16. Add the choice to `ProfilePanel.tsx` and `LookPreview.tsx`.
- Bodies must have similar outlines, because everyone's hitbox is identical. Check the gun grip in `gunHold.ts` for each.

### Every stage
- If a file fails to load, today's shapes are used and the game still starts.
- Update `public/credits.html` and the README's assets section.

## Verification

1. **Build check:** size and triangle limits, expected model names, no textures, every body point weighted to a real bone.
2. **Unit tests:** look strings (old and new), stand-in shapes when a file is missing, `look` boxes keep the same size. Typecheck and tests run in parallel.
3. **Maps:** `npm run test:maps` must pass with `golden.json` **unchanged**.
4. **Screenshots** before and after at 1280, 1920 and 2560 wide plus a phone: every item, every prop in each biome, each zombie walking, attacking and dead, each body holding all four guns in both teams' colours and in the colour-blind palette.
5. **Speed:** frame time with 14 zombies, and on a full map with props, no worse than now beyond normal variation.
6. **Browser tests for what changed:** `horde`, `combat`, `snd`, `killcam`, `profile`. I'll offer the full suite (about 15 minutes) at the end rather than run it each time.

## Needs you

- **Stage 1:** a free Meshy account. You upload the two pictures I prepare and download the results.
- **After stage 1:** decide on Pro. If yes, add the key to `.env.local`. I'll tell you the credit cost before each batch.

**First step once approved:** the two concept pictures and the clean-up script.
