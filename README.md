# Crosswind Drift: 40 Rings Over 256×256 Terrain, 12 Runways

Entry for the make.fun bounty [Make the best flight game](https://make.fun/c/best-flight-game-20261219-1200) ($100 pool, top 50). Free entry.

[![make.fun](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/c/best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/gevakenzie7/crosswind-drift-flight-game/rank.svg)](https://make.fun/c/best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/gevakenzie7/crosswind-drift-flight-game/reward.svg)](https://make.fun/c/best-flight-game-20261219-1200)


A chase-view flight game over a deterministic procedural island. One mechanism
drives everything: **crosswind changes with altitude band**. The sky is split
into six 150 m bands; each band has its own wind (4–34 kt, direction rotating
35° per band), and the drift it applies to the plane is

```
drift (m/s) = wind (kt) × 0.514 × band × 0.35
```

Climbing to clear a ridge also pushes you sideways, so every ring has to be
threaded while crabbing into the wind shown on the live band table.

## The numbers are real

- **256×256 terrain** — 65,536 cells (40 m each, 10,240 m × 10,240 m island),
  generated from seeded value noise; colour is altitude (water, shore, fields,
  forest, rock, snow), identical on every load.
- **40 rings** — radius 55 m, on a winding northbound course; the active ring
  is orange, the next two are visible ahead, all 40 are on the course map.
- **12 runways** — 620 m strips with flattened terrain; land on one for +250,
  take off again with Shift + ↑.

## Play

Open `game/index.html` in a browser (no network, no assets, no build step).

- Arrow keys / WASD — pitch and bank
- Shift / Ctrl — throttle
- Mouse — steers toward the pointer
- R — reset, P — pause

Score is 100–150 per ring (closer to centre scores more), +250 per new runway
landing. Miss a ring and the course moves on; hit terrain off-runway and the
flight ends.

## Proof

`main.ts` rebuilds the same world model in Node and writes `dossier.json`:
terrain census over all 65,536 cells, the 12 runways, the six wind bands, and
a deterministic autopilot flight (fixed dt, wind drift applied) that passes
40/40 rings. Two runs produce a byte-identical dossier.

```sh
node --experimental-strip-types main.ts
```
