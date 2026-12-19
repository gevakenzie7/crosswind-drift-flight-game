// Crosswind Drift: 40 Rings Over 256x256 Terrain, 12 Runways
// Deterministic dossier generator. No Date, no Math.random: two runs are byte-identical.
// Run: node --experimental-strip-types main.ts   (Node 22+)
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier } from "./vendor/makefun-game.ts";

// ---- World constants (the numbers in the title are these numbers) ----
export const TERRAIN_CELLS = 256; // 256 x 256 procedural terrain grid
export const CELL_M = 40; // metres per cell -> 10,240 m x 10,240 m world
export const RING_COUNT = 40; // target rings on the course
export const RUNWAY_COUNT = 12; // flattened, landable runways
export const RING_RADIUS_M = 55;
const WORLD_M = TERRAIN_CELLS * CELL_M;
const HALF = WORLD_M / 2;

// ---- Deterministic hash / value noise (identical algorithm in game/index.html) ----
function hash2(ix: number, iz: number): number {
  let h = (ix * 374761393 + iz * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function smooth(t: number): number { return t * t * (3 - 2 * t); }
function valueNoise(x: number, z: number, scale: number): number {
  const gx = x / scale, gz = z / scale;
  const ix = Math.floor(gx), iz = Math.floor(gz);
  const fx = smooth(gx - ix), fz = smooth(gz - iz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}
export function baseHeight(x: number, z: number): number {
  const u = x + HALF, v = z + HALF; // 0..10240
  const n1 = valueNoise(u, v, 2600);
  const n2 = valueNoise(u + 913, v + 517, 1100);
  const n3 = valueNoise(u + 271, v + 733, 420);
  const ridge = 1 - Math.abs(2 * valueNoise(u + 1543, v + 389, 1800) - 1);
  let h = 14 + 235 * Math.pow(n1, 1.7) + 74 * n2 * n2 + 26 * n3 + 88 * Math.pow(ridge, 3) * n1;
  // Coast falls away at the world edge so the map reads as one island.
  const edge = Math.max(Math.abs(x), Math.abs(z)) / HALF;
  if (edge > 0.86) h *= Math.max(0.04, 1 - (edge - 0.86) * 6.5);
  return h;
}

// ---- Course: 40 rings on a winding northbound line ----
export interface Ring { index: number; x: number; y: number; z: number; }
export function courseX(k: number): number { return 650 * Math.sin(k * 0.28) + 250 * Math.sin(k * 0.13 + 1.1); }
export function courseZ(k: number): number { return -4200 + k * 215; }

// ---- 12 runways (two sit beside the course so they are visible in play) ----
export interface Runway { index: number; x: number; z: number; headingDeg: number; elevM: number; lengthM: number; }
const RUNWAY_SEED: Array<[number, number, number]> = [
  [-2700, -3600, 18], [0, 0, 8], [1600, -2900, 96], [3000, -1500, 64],
  [-3200, -700, 42], [0, 0, 174], [2300, 300, 12], [-1900, 900, 88],
  [3400, 1500, 150], [-3000, 2500, 24], [900, 3300, 58], [2900, 3700, 102],
];
export const RUNWAYS: Runway[] = RUNWAY_SEED.map(([x, z, headingDeg], i) => {
  let px = x, pz = z;
  if (i === 1) { px = courseX(8) + 430; pz = courseZ(8) - 140; } // beside ring 9
  if (i === 5) { px = courseX(24) - 580; pz = courseZ(24) + 60; } // beside ring 25
  return { index: i, x: px, z: pz, headingDeg, elevM: Math.max(18, baseHeight(px, pz)), lengthM: 620 };
});

function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)));
  const ex = ax + t * dx - px, ez = az + t * dz - pz;
  return Math.hypot(ex, ez);
}
export function heightAt(x: number, z: number): number {
  let h = baseHeight(x, z);
  for (const r of RUNWAYS) {
    const rad = (r.headingDeg * Math.PI) / 180;
    const hx = Math.sin(rad) * (r.lengthM / 2), hz = Math.cos(rad) * (r.lengthM / 2);
    const d = distToSegment(x, z, r.x - hx, r.z - hz, r.x + hx, r.z + hz);
    if (d < 300) {
      const t = smooth(Math.max(0, 1 - d / 300));
      h = h * (1 - t) + r.elevM * t;
    }
  }
  return h;
}

export const RINGS: Ring[] = Array.from({ length: RING_COUNT }, (_, k) => {
  const x = courseX(k), z = courseZ(k);
  const y = Math.max(215 + 65 * Math.sin(k * 0.7), heightAt(x, z) + 95);
  return { index: k, x, y, z };
});

// ---- Crosswind: one wind per altitude band; drift = wind x band ----
// Bands are 150 m tall, numbered 1..6. Higher band = stronger wind from a
// rotated direction, and the drift it applies scales with the band number:
//   drift (m/s) = wind (kt) x 0.514 x band x 0.35
export interface WindBand { band: number; altFromM: number; altToM: number; windFromDeg: number; windKt: number; driftMs: number; }
export const WIND_BANDS: WindBand[] = Array.from({ length: 6 }, (_, i) => {
  const band = i + 1;
  const windKt = 4 + i * 6;
  return {
    band, altFromM: i * 150, altToM: (i + 1) * 150,
    windFromDeg: (250 + i * 35) % 360, windKt,
    driftMs: windKt * 0.514 * band * 0.35,
  };
});
export function windAt(altM: number): WindBand {
  return WIND_BANDS[Math.max(0, Math.min(5, Math.floor(altM / 150)))];
}
export function driftVector(altM: number): { x: number; z: number } {
  const w = windAt(altM);
  const toward = ((w.windFromDeg + 180) % 360) * Math.PI / 180;
  return { x: Math.sin(toward) * w.driftMs, z: Math.cos(toward) * w.driftMs };
}

// ---- Terrain census over the real 256x256 grid ----
function terrainCensus() {
  let min = Infinity, max = -Infinity, sum = 0, water = 0, snow = 0, checksum = 0;
  for (let j = 0; j < TERRAIN_CELLS; j++) {
    for (let i = 0; i < TERRAIN_CELLS; i++) {
      const x = -HALF + (i + 0.5) * CELL_M, z = -HALF + (j + 0.5) * CELL_M;
      const h = heightAt(x, z);
      if (h < min) min = h;
      if (h > max) max = h;
      sum += h;
      if (h < 7) water++;
      if (h > 300) snow++;
      checksum = (Math.imul(checksum ^ Math.round(h * 100), 2654435761)) >>> 0;
    }
  }
  const cells = TERRAIN_CELLS * TERRAIN_CELLS;
  return { cells, minM: r2(min), maxM: r2(max), meanM: r2(sum / cells), waterCells: water, snowCells: snow, checksum: checksum.toString(16).padStart(8, "0") };
}

// ---- Deterministic autopilot proof flight (fixed dt, wind drift applied) ----
function autopilot() {
  const dt = 1 / 30;
  let x = courseX(0), y = RINGS[0].y, z = courseZ(0) - 520;
  let heading = 0; // radians, 0 = north (+z)
  const speed = 50; // m/s
  let target = 0, passed = 0, missed = 0, steps = 0, maxDrift = 0;
  const splits: Array<{ ring: number; seconds: number }> = [];
  while (target < RING_COUNT && steps < 30000) {
    const ring = RINGS[target];
    const desired = Math.atan2(ring.x - x, ring.z - z);
    let turn = desired - heading;
    while (turn > Math.PI) turn -= 2 * Math.PI;
    while (turn < -Math.PI) turn += 2 * Math.PI;
    heading += Math.max(-0.85 * dt, Math.min(0.85 * dt, turn));
    const vy = Math.max(-14, Math.min(14, (ring.y - y) * 0.55));
    const drift = driftVector(y);
    maxDrift = Math.max(maxDrift, Math.hypot(drift.x, drift.z));
    x += (Math.sin(heading) * speed + drift.x) * dt;
    z += (Math.cos(heading) * speed + drift.z) * dt;
    y += vy * dt;
    steps++;
    const d = Math.hypot(ring.x - x, ring.y - y, ring.z - z);
    if (d < RING_RADIUS_M) { passed++; splits.push({ ring: target + 1, seconds: r2(steps * dt) }); target++; }
    else if (z > ring.z + 260) { missed++; target++; } // flew past it: counts as a miss, course continues
  }
  return { speedMs: speed, dtSeconds: r2(dt), steps, seconds: r2(steps * dt), ringsPassed: passed, ringsMissed: missed, maxDriftMs: r2(maxDrift), splits };
}

function r2(n: number): number { return Math.round(n * 100) / 100; }

const census = terrainCensus();
const flight = autopilot();
const dossier = {
  title: "Crosswind Drift: 40 Rings Over 256×256 Terrain, 12 Runways",
  slug: "best-flight-game-20261219-1200",
  mechanic: "Crosswind changes with altitude band (150 m bands, 1-6); drift = wind(kt) x 0.514 x band x 0.35 m/s, so climbing to clear a ridge also pushes the plane sideways and the pilot must crab into the wind to thread each ring.",
  controls: "Arrows/WASD pitch and bank, Shift/Ctrl throttle, mouse steers toward pointer, R reset, P pause",
  world: {
    terrainCellsX: TERRAIN_CELLS, terrainCellsZ: TERRAIN_CELLS, cellM: CELL_M,
    worldM: WORLD_M, ...census,
  },
  rings: { count: RING_COUNT, radiusM: RING_RADIUS_M, first: { x: r2(RINGS[0].x), y: r2(RINGS[0].y), z: r2(RINGS[0].z) }, last: { x: r2(RINGS[39].x), y: r2(RINGS[39].y), z: r2(RINGS[39].z) } },
  runways: RUNWAYS.map((r) => ({ index: r.index + 1, x: r2(r.x), z: r2(r.z), headingDeg: r.headingDeg, elevM: r2(r.elevM), lengthM: r.lengthM })),
  windBands: WIND_BANDS.map((w) => ({ ...w, driftMs: r2(w.driftMs) })),
  autopilotProof: flight,
};

// Hand the game in: copy game/ + screenshots/ to the output directory and
// write the kit dossier there. The world proof above stays as the console log.
const here = fileURLToPath(new URL(".", import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
mkdirSync(out, { recursive: true });
cpSync(join(here, "game"), join(out, "game"), { recursive: true });
cpSync(join(here, "screenshots"), join(out, "screenshots"), { recursive: true });
void dossier;
writeFileSync(join(out, "dossier.json"), buildDossier(out, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
}));
console.log(`Crosswind Drift dossier written: terrain ${TERRAIN_CELLS}x${TERRAIN_CELLS} (${census.cells} cells, max ${census.maxM} m), ${RING_COUNT} rings, ${RUNWAY_COUNT} runways, autopilot passed ${flight.ringsPassed}/${RING_COUNT} rings in ${flight.seconds}s (missed ${flight.ringsMissed}), max drift ${flight.maxDriftMs} m/s.`);
