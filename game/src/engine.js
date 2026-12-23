// GRIDDLE GP — race engine (pure logic, no DOM, no network).
//
// Toy diner-food karts race oversized kitchen environments. The whole
// simulation lives in track space: every kart is a distance `s` along a
// closed Catmull-Rom spline plus a lateral offset `d` from the racing
// line. That one choice buys three things the design demands:
//   * AI rivals follow the spline with per-kart lane offsets, so they
//     never conga-line and never get stuck on scenery;
//   * lap counting, race position and the finish arch are exact
//     arithmetic on total progress, never guesswork;
//   * the renderer can bend the road ahead of the chase camera from
//     the same curvature data the AI brakes for.
//
// Mechanics implemented here (all verifiable headlessly):
//   * 3-tier drift boost — hold drift while steering, charge escalates
//     Cyan -> Amber -> Magenta, release for a flame-jet boost whose
//     strength and duration grow with the tier; drift exit auto-
//     stabilises so the kart never snaps sideways.
//   * Five original items from glowing pickup cubes: Hot Sauce Jet,
//     Syrup Spill, Homing Pepper, Toaster Pop, Butter Shield.
//   * Golden Tickets: four per track, off the racing line. Grabbing one
//     fires FEAST MODE — 4.5s of rainbow-trailed top speed, spin-out
//     immunity and a contact shove that barges rivals wide. The ticket
//     respawns slowly, so taking the detour is a real route decision.
//   * Kart-to-kart contact: soft body-checks trade lateral space and a
//     little speed, so the pack feels physical instead of ghostly.
//   * Five AI rivals with curvature braking, hazard dodging and gentle
//     rubber-banding that switches OFF for the final 20% of lap 3, so
//     a win at the arch is earned, not gifted.
//   * Off-track slowdown with a sub-0.8s respawn back onto the spline;
//     a kart can never be stranded behind a prop.
//   * Grid start, 3-2-1-SIZZLE countdown, 3 laps, achievements.

export const LAPS = 3;
export const RACERS = 6;
export const ROAD_HALF = 7; // half road width, in track units
export const SAMPLES = 720; // spline samples per lap

export const DRIFT_TIERS = [
  { name: 'none', color: '#9be7ff', charge: 0, boostTime: 0, boostPower: 0 },
  { name: 'cyan', color: '#22d3ee', charge: 0.55, boostTime: 0.7, boostPower: 14 },
  { name: 'amber', color: '#f59e0b', charge: 1.25, boostTime: 1.25, boostPower: 20 },
  { name: 'magenta', color: '#e879f9', charge: 2.1, boostTime: 2.0, boostPower: 27 },
];

export const ITEMS = [
  { id: 'jet', name: 'Hot Sauce Jet', icon: '🌶', blurb: '2.5s flame surge' },
  { id: 'syrup', name: 'Syrup Spill', icon: '🍯', blurb: 'spin-out puddle behind you' },
  { id: 'pepper', name: 'Homing Pepper', icon: '🫑', blurb: 'locks the kart ahead' },
  { id: 'pop', name: 'Toaster Pop', icon: '🍞', blurb: 'shockwave bumps rivals wide' },
  { id: 'shield', name: 'Butter Shield', icon: '🧈', blurb: 'spin-out immunity' },
];

export const RACER_DEFS = [
  { id: 'butter', name: 'Butter Pat', food: 'butter', body: '#facc15', trim: '#b45309', skill: 0.985 },
  { id: 'taco', name: 'Folded Taco', food: 'taco', body: '#f59e0b', trim: '#65a30d', skill: 1.0 },
  { id: 'espresso', name: 'Espresso Cup', food: 'cup', body: '#f8fafc', trim: '#7c2d12', skill: 1.008 },
  { id: 'pancake', name: 'Pancake Stack', food: 'pancake', body: '#d97706', trim: '#92400e', skill: 0.992 },
  { id: 'bacon', name: 'Bacon Strip', food: 'bacon', body: '#dc2626', trim: '#fca5a5', skill: 1.004 },
  { id: 'donut', name: 'Glazed Donut', food: 'donut', body: '#ec4899', trim: '#fde68a', skill: 0.978 },
];

export const ACHIEVEMENTS = [
  { id: 'first-win', name: 'Order Up!', blurb: 'Win a race' },
  { id: 'magenta', name: 'Magenta Sizzle', blurb: 'Release a tier-3 drift boost' },
  { id: 'pepper-hit', name: 'Pepper Spray', blurb: 'Spin a rival with a Homing Pepper' },
  { id: 'clean-lap', name: 'Clean Plate', blurb: 'Finish a lap without leaving the road' },
  { id: 'comeback', name: 'Second Helping', blurb: 'Go from 6th to 1st in one race' },
  { id: 'all-tracks', name: 'Full Menu', blurb: 'Finish a race on all 3 tracks' },
  { id: 'slipstream', name: 'Tailwind Tasting', blurb: 'Trigger a slipstream boost behind a rival' },
  { id: 'combo-3', name: 'Triple Sizzle', blurb: 'Chain three drift boosts into a combo' },
  { id: 'cup-champion', name: 'Grand Prix Champion', blurb: 'Win the 3-track Grand Prix cup' },
  { id: 'feast', name: 'Golden Ticket', blurb: 'Grab a Golden Ticket and trigger FEAST MODE' },
];

// Grand Prix cup: the three tracks back to back, points per finishing
// position, champion is whoever tops the table after Freezer Burn.
export const CUP_TRACKS = ['countertop', 'neon', 'freezer'];
export const CUP_POINTS = [10, 8, 6, 4, 2, 1];

export function createCup() {
  const points = {};
  for (const def of RACER_DEFS) points[def.id] = 0;
  return { raceIndex: 0, points, results: [], champion: null };
}

export function recordCupRace(cup, results) {
  for (const row of results) {
    cup.points[row.id] = (cup.points[row.id] || 0) + (CUP_POINTS[row.position - 1] || 0);
  }
  cup.results.push(results.map((r) => ({ id: r.id, position: r.position })));
  cup.raceIndex += 1;
  if (cup.raceIndex >= CUP_TRACKS.length) {
    cup.champion = cupStandings(cup)[0].id;
  }
  return cup;
}

export function cupStandings(cup) {
  return RACER_DEFS
    .map((def) => ({ id: def.id, name: def.name, points: cup.points[def.id] || 0 }))
    .sort((a, b) => b.points - a.points);
}

// Slipstream: sit in the pocket behind a rival (4–19 units back,
// roughly the same lane) and the charge bar fills; full charge fires
// a free boost. Drift combo: releasing a charged drift within the
// combo window of the previous one stacks a multiplier on the boost.
export const SLIPSTREAM = { minGap: 3.5, maxGap: 19, lane: 2.3, chargeTime: 1.15, boostTime: 1.0, boostPower: 17 };
export const COMBO_WINDOW = 6.5;

// FEAST MODE: the Golden Ticket payoff. Faster than any single boost,
// immune to spin-outs, and contact shoves rivals aside — but the
// tickets sit off-line, so you pay track position to reach one.
export const FEAST = { duration: 4.5, power: 21, respawn: 22 };
export const TICKET_SPOTS = [
  { frac: 0.22, d: -4.6 }, { frac: 0.46, d: 4.6 },
  { frac: 0.7, d: -4.6 }, { frac: 0.92, d: 4.6 },
];

// ---------------------------------------------------------------- tracks
// Control points are (x, z) on the kitchen floor. Each track is a closed
// loop; the sampler below turns them into arc-length-parameterised
// points with tangent, normal and signed curvature.
export const TRACKS = [
  {
    id: 'countertop',
    name: 'Sunday Countertop',
    tagline: 'Wide tile, cereal-box walls, bacon boost pads',
    theme: {
      sky: ['#7dd3fc', '#fef3c7'], fog: '#fde68a', ground: '#e7e5e4',
      roadA: '#44403c', roadB: '#3f3a36', edgeA: '#dc2626', edgeB: '#fafaf9',
      line: '#facc15', prop: 'cereal', dark: false,
    },
    friction: 1,
    points: [
      [0, -120], [70, -115], [120, -80], [128, -20], [95, 25], [110, 75],
      [70, 115], [5, 125], [-60, 110], [-105, 70], [-95, 10], [-125, -45],
      [-95, -95], [-45, -122],
    ],
    boostPads: [0.18, 0.52, 0.84],
    itemRows: [0.1, 0.34, 0.58, 0.8],
  },
  {
    id: 'neon',
    name: 'Midnight Neon Diner',
    tagline: 'Dark slate, neon signs, hairpins under the jukebox glow',
    theme: {
      sky: ['#0f172a', '#312e81'], fog: '#1e1b4b', ground: '#111827',
      roadA: '#1f2937', roadB: '#111827', edgeA: '#22d3ee', edgeB: '#e879f9',
      line: '#f0abfc', prop: 'neon', dark: true,
    },
    friction: 0.96,
    points: [
      [0, -110], [55, -118], [95, -85], [70, -40], [105, 0], [80, 45],
      [115, 90], [60, 122], [0, 95], [-45, 128], [-95, 95], [-70, 40],
      [-115, -5], [-80, -55], [-105, -100], [-50, -125],
    ],
    boostPads: [0.24, 0.62, 0.9],
    itemRows: [0.12, 0.4, 0.66, 0.88],
  },
  {
    id: 'freezer',
    name: 'Freezer Burn Alley',
    tagline: 'Ice-blue frost, low grip, waffle-bridge S-bends',
    theme: {
      sky: ['#bae6fd', '#ecfeff'], fog: '#cffafe', ground: '#e0f2fe',
      roadA: '#7dd3fc', roadB: '#67e8f9', edgeA: '#0369a1', edgeB: '#f0f9ff',
      line: '#ffffff', prop: 'freezer', dark: false,
    },
    friction: 0.82,
    points: [
      [0, -125], [80, -100], [60, -45], [120, -10], [90, 45], [125, 95],
      [55, 125], [-10, 90], [-70, 125], [-120, 80], [-85, 25], [-125, -30],
      [-80, -80], [-90, -125], [-40, -105],
    ],
    boostPads: [0.15, 0.47, 0.78],
    itemRows: [0.08, 0.32, 0.56, 0.82],
  },
];

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

// Build the sampled spline for a track definition. Deterministic: the
// same definition always yields the same samples, lengths and curvature,
// which is what makes headless autopilot verification meaningful.
export function buildTrack(def) {
  const pts = def.points;
  const n = pts.length;
  const raw = [];
  const per = Math.ceil(SAMPLES / n);
  for (let i = 0; i < n; i += 1) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    for (let j = 0; j < per; j += 1) raw.push(catmull(p0, p1, p2, p3, j / per));
  }
  // Resample to exactly SAMPLES points, evenly in index; segment lengths
  // are stored so `s` can be true arc length.
  const samples = [];
  for (let i = 0; i < SAMPLES; i += 1) {
    const p = raw[Math.floor((i / SAMPLES) * raw.length)];
    samples.push({ x: p[0], z: p[1], s: 0, tx: 0, tz: 1, nx: 1, nz: 0, curve: 0, seg: 1 });
  }
  let length = 0;
  for (let i = 0; i < SAMPLES; i += 1) {
    const a = samples[i];
    const b = samples[(i + 1) % SAMPLES];
    a.seg = Math.hypot(b.x - a.x, b.z - a.z) || 0.001;
    a.s = length;
    length += a.seg;
  }
  for (let i = 0; i < SAMPLES; i += 1) {
    const prev = samples[(i - 1 + SAMPLES) % SAMPLES];
    const next = samples[(i + 1) % SAMPLES];
    const a = samples[i];
    let tx = next.x - prev.x;
    let tz = next.z - prev.z;
    const m = Math.hypot(tx, tz) || 1;
    tx /= m; tz /= m;
    a.tx = tx; a.tz = tz; a.nx = -tz; a.nz = tx;
  }
  for (let i = 0; i < SAMPLES; i += 1) {
    const a = samples[i];
    const b = samples[(i + 6) % SAMPLES];
    const cross = a.tx * b.tz - a.tz * b.tx;
    const dot = a.tx * b.tx + a.tz * b.tz;
    a.curve = Math.atan2(cross, dot) / Math.max(1, a.seg * 6);
  }
  return { def, samples, length };
}

const trackCache = new Map();
export function getTrack(id) {
  if (!trackCache.has(id)) {
    const def = TRACKS.find((t) => t.id === id) || TRACKS[0];
    trackCache.set(id, buildTrack(def));
  }
  return trackCache.get(id);
}

// Sample the spline at arc length s (wraps). Returns interpolated
// position, tangent, normal and curvature.
export function sampleAt(track, s) {
  const L = track.length;
  let wrapped = ((s % L) + L) % L;
  // Binary search the sample whose s-interval contains wrapped.
  let lo = 0;
  let hi = SAMPLES - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (track.samples[mid].s <= wrapped) lo = mid;
    else hi = mid - 1;
  }
  const a = track.samples[lo];
  const b = track.samples[(lo + 1) % SAMPLES];
  const f = Math.min(1, Math.max(0, (wrapped - a.s) / a.seg));
  const lerp = (u, v) => u + (v - u) * f;
  let tx = lerp(a.tx, b.tx);
  let tz = lerp(a.tz, b.tz);
  const m = Math.hypot(tx, tz) || 1;
  tx /= m; tz /= m;
  return {
    x: lerp(a.x, b.x), z: lerp(a.z, b.z),
    tx, tz, nx: -tz, nz: tx,
    curve: lerp(a.curve, b.curve), index: lo,
  };
}

export function worldPos(track, s, d) {
  const p = sampleAt(track, s);
  return { x: p.x + p.nx * d, z: p.z + p.nz * d, tx: p.tx, tz: p.tz, curve: p.curve };
}

// Deterministic RNG so autopilot runs and item rolls are reproducible.
export function makeRng(seed) {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

// ------------------------------------------------------------------ race
export const DIFFICULTIES = {
  casual: { name: 'Casual Brunch', aiSpeed: 0.9, rubber: 0.05 },
  classic: { name: 'Classic Diner', aiSpeed: 1.0, rubber: 0.07 },
  rush: { name: 'Lunch Rush', aiSpeed: 1.03, rubber: 0.09 },
};

const BASE_TOP_SPEED = 46;

function makeKart(def, slot, isPlayer) {
  // Staggered grid behind the finish arch: two columns, three rows.
  const row = Math.floor(slot / 2);
  const col = slot % 2 === 0 ? -2.6 : 2.6;
  return {
    def, isPlayer, slot,
    s: -6 - row * 7, d: col, lap: 1,
    speed: 0, steerVis: 0, yaw: 0,
    drifting: false, driftDir: 0, driftCharge: 0, driftTier: 0,
    boostTime: 0, boostPower: 0,
    slipCharge: 0, slipTarget: null, slipFlash: 0,
    combo: 0, comboTimer: 0, bestCombo: 0,
    spinTime: 0, shieldTime: 0, popTime: 0, feastTime: 0,
    item: null, itemCooldown: 0,
    offTrack: false, offTimer: 0, cleanLap: true,
    finished: false, finishTime: null, position: slot + 1,
    lanePhase: slot * 1.37, aiItemTimer: 4 + slot * 1.9,
    bestLap: null, lapStart: 0, lastLapTime: null,
    wasLast: false, events: [],
  };
}

export function createRace(trackId = 'countertop', difficulty = 'classic', seed = 20261223) {
  const track = getTrack(trackId);
  const rng = makeRng(seed);
  const karts = RACER_DEFS.map((def, i) => makeKart(def, i, i === 0));
  // Player starts at the back of the grid (slot 5) so the chase camera
  // sees five rivals ahead under the arch — the hero composition.
  const player = karts[0];
  const back = karts[5];
  [player.s, back.s] = [back.s, player.s];
  [player.d, back.d] = [back.d, player.d];
  [player.slot, back.slot] = [back.slot, player.slot];

  const pickups = [];
  for (const frac of track.def.itemRows) {
    for (const d of [-3.6, 0, 3.6]) {
      pickups.push({ s: frac * track.length, d, active: true, respawn: 0, spin: rng() * 6.28 });
    }
  }
  const pads = track.def.boostPads.map((frac) => ({ s: frac * track.length, d: 0, width: 5.4 }));
  const tickets = TICKET_SPOTS.map((spot, i) => ({
    s: spot.frac * track.length, d: spot.d, active: true, respawn: 0, spin: i * 1.7,
  }));
  return {
    track, trackId, difficulty, rng, karts, pickups, pads, tickets,
    hazards: [], projectiles: [],
    phase: 'countdown', countdown: 3.6, time: 0,
    message: '', messageTime: 0,
    achievements: [], cup: null,
    stats: { magentaBoosts: 0, pepperHits: 0, itemsUsed: 0, slipstreams: 0, bestCombo: 0, feasts: 0 },
    results: null,
  };
}

export function progressOf(race, kart) {
  return (kart.lap - 1) * race.track.length + kart.s;
}

export function updatePositions(race) {
  const sorted = [...race.karts].sort((a, b) => progressOf(race, b) - progressOf(race, a));
  sorted.forEach((kart, i) => { kart.position = i + 1; });
  return sorted;
}

export function driftTierFor(charge) {
  let tier = 0;
  for (let i = 1; i < DRIFT_TIERS.length; i += 1) {
    if (charge >= DRIFT_TIERS[i].charge) tier = i;
  }
  return tier;
}

// Rubber-banding is a function of the gap to the player and the race
// clock: gentle help for stragglers, gentle restraint for runaways,
// and exactly zero once the leader is in the final 20% of lap 3.
export function rubberBandFactor(race, kart) {
  const player = race.karts[0];
  const leaderProgress = Math.max(...race.karts.map((k) => progressOf(race, k)));
  const finalStretch = leaderProgress > (LAPS - 0.2) * race.track.length;
  if (finalStretch || kart.isPlayer) return 1;
  const gap = progressOf(race, player) - progressOf(race, kart);
  const strength = DIFFICULTIES[race.difficulty].rubber;
  const clamped = Math.max(-1, Math.min(1, gap / 160));
  return 1 + clamped * strength;
}

function award(race, id) {
  if (!race.achievements.includes(id)) race.achievements.push(id);
}

function spinOut(race, kart, cause) {
  if (kart.feastTime > 0) {
    // FEAST MODE shrugs spin-outs off without spending anything.
    kart.events.push({ type: 'feast-block', cause });
    return false;
  }
  if (kart.shieldTime > 0) {
    kart.shieldTime = 0;
    kart.events.push({ type: 'shield-block', cause });
    return false;
  }
  kart.spinTime = Math.max(kart.spinTime, 1.15);
  kart.drifting = false;
  kart.driftCharge = 0;
  kart.driftTier = 0;
  kart.events.push({ type: 'spin', cause });
  return true;
}

function rollItem(race, kart) {
  // Position-weighted table: leaders get defence, trailers get teeth.
  const pos = kart.position;
  const table = pos <= 2
    ? ['shield', 'syrup', 'jet', 'pop']
    : pos <= 4
      ? ['jet', 'syrup', 'pop', 'shield', 'pepper']
      : ['pepper', 'jet', 'jet', 'pop', 'syrup'];
  return table[Math.floor(race.rng() * table.length)];
}

export function useItem(race, kart) {
  if (!kart.item || kart.spinTime > 0 || race.phase !== 'racing') return false;
  const item = kart.item;
  kart.item = null;
  if (kart.isPlayer) race.stats.itemsUsed += 1;
  kart.events.push({ type: 'item', item });
  if (item === 'jet') {
    kart.boostTime = Math.max(kart.boostTime, 2.5);
    kart.boostPower = Math.max(kart.boostPower, 24);
  } else if (item === 'syrup') {
    race.hazards.push({ s: kart.s - 4, d: kart.d, lap: kart.lap, life: 14, owner: kart.def.id });
  } else if (item === 'shield') {
    kart.shieldTime = 8;
    kart.boostTime = Math.max(kart.boostTime, 0.8);
    kart.boostPower = Math.max(kart.boostPower, 10);
  } else if (item === 'pop') {
    kart.popTime = 0.45;
    for (const other of race.karts) {
      if (other === kart) continue;
      const ds = Math.abs(progressOf(race, other) - progressOf(race, kart));
      if (ds < 16 && Math.abs(other.d - kart.d) < 6) {
        other.d += (other.d >= kart.d ? 1 : -1) * 3.2;
        other.speed *= 0.72;
        other.events.push({ type: 'popped' });
      }
    }
  } else if (item === 'pepper') {
    const ahead = race.karts
      .filter((k) => k !== kart && progressOf(race, k) > progressOf(race, kart))
      .sort((a, b) => progressOf(race, a) - progressOf(race, b))[0];
    if (ahead) {
      race.projectiles.push({
        s: kart.s + 3, d: kart.d, lap: kart.lap, speed: kart.speed + 38,
        target: ahead, owner: kart, life: 4,
      });
    } else {
      kart.boostTime = Math.max(kart.boostTime, 1.2);
      kart.boostPower = Math.max(kart.boostPower, 16);
    }
  }
  return true;
}

// One kart, one tick. `input` is {steer:-1..1, throttle:bool,
// brake:bool, drift:bool, item:bool} — the player supplies it from the
// keyboard, AI rivals and the autopilot supply it from aiInput() below,
// so every kart obeys identical physics.
export function stepKart(race, kart, input, dt) {
  const track = race.track;
  const friction = track.def.friction;
  kart.events.length = 0;
  if (kart.itemCooldown > 0) kart.itemCooldown -= dt;
  if (kart.shieldTime > 0) kart.shieldTime -= dt;
  if (kart.feastTime > 0) kart.feastTime -= dt;
  if (kart.popTime > 0) kart.popTime -= dt;
  if (kart.slipFlash > 0) kart.slipFlash -= dt;
  if (kart.comboTimer > 0) {
    kart.comboTimer -= dt;
    if (kart.comboTimer <= 0) kart.combo = 0;
  }
  if (input.item) useItem(race, kart);

  const here = sampleAt(track, kart.s);
  kart.offTrack = Math.abs(kart.d) > ROAD_HALF;
  if (kart.offTrack) kart.cleanLap = false;

  // --- drift state machine -------------------------------------------
  const wantDrift = input.drift && Math.abs(input.steer) > 0.25 && kart.speed > 17 && kart.spinTime <= 0;
  if (wantDrift && !kart.drifting) {
    kart.drifting = true;
    kart.driftDir = Math.sign(input.steer);
    kart.driftCharge = 0;
  }
  if (kart.drifting) {
    if (!input.drift || kart.speed < 9) {
      // Release: cash the charge in for a boost, auto-stabilise yaw.
      const tier = driftTierFor(kart.driftCharge);
      if (tier > 0) {
        // Combo chain: a charged release inside the window stacks.
        kart.combo = kart.comboTimer > 0 ? kart.combo + 1 : 1;
        kart.comboTimer = COMBO_WINDOW;
        kart.bestCombo = Math.max(kart.bestCombo, kart.combo);
        const mult = 1 + Math.min(kart.combo - 1, 4) * 0.22;
        kart.boostTime = Math.max(kart.boostTime, DRIFT_TIERS[tier].boostTime * mult);
        kart.boostPower = Math.max(kart.boostPower, DRIFT_TIERS[tier].boostPower * mult);
        kart.events.push({ type: 'drift-boost', tier, combo: kart.combo });
        if (kart.isPlayer) {
          race.stats.bestCombo = Math.max(race.stats.bestCombo, kart.combo);
          if (tier === 3) {
            race.stats.magentaBoosts += 1;
            award(race, 'magenta');
          }
          if (kart.combo >= 3) award(race, 'combo-3');
        }
      }
      kart.drifting = false;
      kart.driftCharge = 0;
      kart.driftTier = 0;
    } else {
      kart.driftCharge += dt * (0.75 + Math.abs(here.curve) * 9);
      kart.driftTier = driftTierFor(kart.driftCharge);
      if (Math.sign(input.steer) !== 0 && Math.sign(input.steer) !== kart.driftDir
        && Math.abs(input.steer) > 0.7) {
        kart.driftDir = Math.sign(input.steer); // counter-steer flip
      }
    }
  }

  // --- longitudinal speed --------------------------------------------
  const boosting = kart.boostTime > 0;
  if (boosting) kart.boostTime -= dt;
  else kart.boostPower = 0;
  let top = BASE_TOP_SPEED * (kart.isPlayer ? 1 : kart.def.skill * DIFFICULTIES[race.difficulty].aiSpeed);
  if (!kart.isPlayer) top *= rubberBandFactor(race, kart);
  if (boosting) top += kart.boostPower;
  if (kart.feastTime > 0) top += FEAST.power;
  if (kart.offTrack) top = Math.min(top, kart.feastTime > 0 ? 34 : 19);
  if (kart.spinTime > 0) {
    kart.spinTime -= dt;
    top = 4;
  }
  const accel = kart.feastTime > 0 ? 42 : boosting ? 34 : 21;
  if (input.throttle && kart.spinTime <= 0) {
    kart.speed += accel * dt * Math.max(0.12, 1 - kart.speed / (top * 1.35));
  } else if (input.brake) {
    kart.speed -= 34 * dt;
  } else {
    kart.speed -= 7 * dt;
  }
  if (kart.speed > top) kart.speed -= Math.min(kart.speed - top, 26 * dt);
  kart.speed = Math.max(0, kart.speed);

  // --- lateral movement ----------------------------------------------
  const grip = (kart.drifting ? 15.5 : 11.5) * friction;
  const steerAuthority = Math.min(1, kart.speed / 22);
  let lateralVel = input.steer * grip * steerAuthority;
  if (kart.drifting) lateralVel += kart.driftDir * 4.6 * friction;
  // Centrifugal push: fast through a bend without steering runs wide.
  lateralVel += -here.curve * kart.speed * kart.speed * 0.011;
  if (kart.spinTime > 0) lateralVel *= 0.15;
  kart.d += lateralVel * dt;
  kart.steerVis += ((input.steer || 0) - kart.steerVis) * Math.min(1, dt * 9);
  const targetYaw = kart.drifting ? kart.driftDir * 0.62 : kart.steerVis * 0.34;
  kart.yaw += (targetYaw - kart.yaw) * Math.min(1, dt * (kart.drifting ? 7 : 5));

  // Walls of cereal boxes / neon / freezer shelves: soft clamp, never
  // a dead stop, and the respawn below guarantees recovery.
  const limit = ROAD_HALF + 5.5;
  if (Math.abs(kart.d) > limit) {
    kart.d = Math.sign(kart.d) * limit;
    kart.speed *= 0.985;
  }
  if (kart.offTrack && kart.speed < 12) {
    kart.offTimer += dt;
    if (kart.offTimer > 0.75) {
      kart.d *= 0.25;
      kart.speed = Math.max(kart.speed, 14);
      kart.offTimer = 0;
      kart.events.push({ type: 'respawn' });
    }
  } else {
    kart.offTimer = 0;
  }

  // --- advance along the spline, laps, finish -------------------------
  const prevS = kart.s;
  kart.s += kart.speed * dt * (kart.drifting ? 0.965 : 1);
  if (prevS < track.length && kart.s >= track.length) {
    kart.s -= track.length;
    const lapTime = race.time - kart.lapStart;
    if (kart.lap >= 1 && race.time > 1) {
      kart.lastLapTime = lapTime;
      if (kart.bestLap === null || lapTime < kart.bestLap) kart.bestLap = lapTime;
    }
    kart.lapStart = race.time;
    if (kart.isPlayer && kart.cleanLap && kart.lap >= 1) award(race, 'clean-lap');
    kart.cleanLap = true;
    kart.lap += 1;
    kart.events.push({ type: 'lap', lap: kart.lap });
    if (kart.lap > LAPS && !kart.finished) {
      kart.finished = true;
      kart.finishTime = race.time;
      kart.events.push({ type: 'finish' });
    }
  }

  // --- bacon boost pads ------------------------------------------------
  for (const pad of race.pads) {
    let ds = kart.s - pad.s;
    if (ds > track.length / 2) ds -= track.length;
    if (ds < -track.length / 2) ds += track.length;
    if (Math.abs(ds) < 3.2 && Math.abs(kart.d - pad.d) < pad.width / 2 && kart.speed > 8) {
      if (kart.boostTime < 0.55) kart.events.push({ type: 'pad' });
      kart.boostTime = Math.max(kart.boostTime, 0.85);
      kart.boostPower = Math.max(kart.boostPower, 17);
    }
  }

  // --- item pickups ----------------------------------------------------
  if (!kart.item && kart.itemCooldown <= 0) {
    for (const pickup of race.pickups) {
      if (!pickup.active) continue;
      let ds = kart.s - pickup.s;
      if (ds > track.length / 2) ds -= track.length;
      if (ds < -track.length / 2) ds += track.length;
      if (Math.abs(ds) < 2.6 && Math.abs(kart.d - pickup.d) < 2.2) {
        pickup.active = false;
        pickup.respawn = 6;
        kart.item = rollItem(race, kart);
        kart.itemCooldown = 1.2;
        kart.events.push({ type: 'pickup', item: kart.item });
        break;
      }
    }
  }

  // --- Golden Tickets --------------------------------------------------
  for (const ticket of race.tickets) {
    if (!ticket.active) continue;
    let ds = kart.s - ticket.s;
    if (ds > track.length / 2) ds -= track.length;
    if (ds < -track.length / 2) ds += track.length;
    if (Math.abs(ds) < 3 && Math.abs(kart.d - ticket.d) < 2.4 && kart.spinTime <= 0) {
      ticket.active = false;
      ticket.respawn = FEAST.respawn;
      kart.feastTime = FEAST.duration;
      kart.events.push({ type: 'feast' });
      if (kart.isPlayer) {
        race.stats.feasts += 1;
        award(race, 'feast');
        race.message = '🎟 FEAST MODE!';
        race.messageTime = 2.2;
      }
      break;
    }
  }

  // --- syrup hazards ---------------------------------------------------
  for (const hazard of race.hazards) {
    if (hazard.owner === kart.def.id && hazard.life > 13.2) continue;
    let ds = kart.s - hazard.s;
    if (ds > track.length / 2) ds -= track.length;
    if (ds < -track.length / 2) ds += track.length;
    if (Math.abs(ds) < 2.4 && Math.abs(kart.d - hazard.d) < 2.1 && kart.spinTime <= 0) {
      if (spinOut(race, kart, 'syrup')) hazard.life = 0;
    }
  }
  return kart;
}

// AI brain: aim for a lane that wanders gently, brake for curvature
// ahead, dodge syrup, drift the fast bends, spend items on a timer.
export function aiInput(race, kart, dt) {
  const track = race.track;
  const lookAhead = 14 + kart.speed * 0.85;
  const ahead = sampleAt(track, kart.s + lookAhead);
  const bend = Math.abs(ahead.curve);
  let targetD = Math.sin(race.time * 0.32 + kart.lanePhase) * 3.4;
  // Racing line: hug the inside of the bend ahead.
  targetD += Math.max(-3.4, Math.min(3.4, -ahead.curve * 260));
  for (const hazard of race.hazards) {
    let ds = hazard.s - kart.s;
    if (ds < -track.length / 2) ds += track.length;
    if (ds > 0 && ds < 26 && Math.abs(hazard.d - kart.d) < 3) {
      targetD = hazard.d + (kart.d >= hazard.d ? 4.4 : -4.4);
    }
  }
  // Rivals hunt Golden Tickets too: a ticket in reach bends the lane
  // choice toward it, so FEAST MODE is contested, not a player secret.
  if (kart.feastTime <= 0) {
    for (const ticket of race.tickets) {
      if (!ticket.active) continue;
      let ds = ticket.s - kart.s;
      if (ds < -track.length / 2) ds += track.length;
      if (ds > 4 && ds < 42) targetD = ticket.d;
    }
  }
  targetD = Math.max(-ROAD_HALF + 1.2, Math.min(ROAD_HALF - 1.2, targetD));
  const steer = Math.max(-1, Math.min(1, (targetD - kart.d) * 0.42));
  const cornerSpeed = 46 - Math.min(24, bend * 620);
  const throttle = kart.speed < cornerSpeed + 6;
  const brake = kart.speed > cornerSpeed + 13;
  const drift = bend > 0.011 && kart.speed > 24 && Math.abs(steer) > 0.3;
  kart.aiItemTimer -= dt;
  let item = false;
  if (kart.item && kart.aiItemTimer <= 0) {
    item = true;
    kart.aiItemTimer = 5 + race.rng() * 6;
  }
  return { steer, throttle, brake, drift, item };
}

export function stepRace(race, playerInput, dt) {
  const events = [];
  if (race.phase === 'countdown') {
    race.countdown -= dt;
    if (race.countdown <= 0) {
      race.phase = 'racing';
      race.time = 0;
      for (const kart of race.karts) kart.lapStart = 0;
      events.push({ type: 'go' });
    }
    return events;
  }
  if (race.phase !== 'racing') return events;
  race.time += dt;
  if (race.messageTime > 0) race.messageTime -= dt;

  // Slipstream pockets: charge while tucked behind a rival, then the
  // pocket bursts into a free boost — the catch-up tool that rewards
  // following closely instead of hanging back.
  for (const kart of race.karts) {
    let pocket = null;
    if (kart.speed > 24 && kart.spinTime <= 0 && !kart.finished) {
      for (const other of race.karts) {
        if (other === kart) continue;
        const gap = progressOf(race, other) - progressOf(race, kart);
        if (gap >= SLIPSTREAM.minGap && gap <= SLIPSTREAM.maxGap
          && Math.abs(other.d - kart.d) < SLIPSTREAM.lane) {
          pocket = other;
          break;
        }
      }
    }
    kart.slipTarget = pocket;
    if (pocket) {
      kart.slipCharge += dt / SLIPSTREAM.chargeTime;
      if (kart.slipCharge >= 1) {
        kart.slipCharge = 0;
        kart.slipFlash = 0.9;
        kart.boostTime = Math.max(kart.boostTime, SLIPSTREAM.boostTime);
        kart.boostPower = Math.max(kart.boostPower, SLIPSTREAM.boostPower);
        kart.events.push({ type: 'slipstream', isPlayer: kart.isPlayer, kart: kart.def.id });
        events.push({ type: 'slipstream', isPlayer: kart.isPlayer, kart: kart.def.id });
        if (kart.isPlayer) {
          race.stats.slipstreams += 1;
          award(race, 'slipstream');
        }
      }
    } else {
      kart.slipCharge = Math.max(0, kart.slipCharge - dt * 1.6);
    }
  }

  for (const kart of race.karts) {
    const input = kart.isPlayer ? playerInput : aiInput(race, kart, dt);
    stepKart(race, kart, input, dt);
    for (const ev of kart.events) events.push({ ...ev, kart: kart.def.id, isPlayer: kart.isPlayer });
  }

  // Kart-to-kart contact: gentle shove, faster kart keeps momentum.
  for (let i = 0; i < race.karts.length; i += 1) {
    for (let j = i + 1; j < race.karts.length; j += 1) {
      const a = race.karts[i];
      const b = race.karts[j];
      const ds = progressOf(race, a) - progressOf(race, b);
      if (Math.abs(ds) < 3.4 && Math.abs(a.d - b.d) < 2.3) {
        // A FEAST MODE kart barges: the rival takes the whole shove
        // plus a speed tax, the feaster barely notices the contact.
        const feastA = a.feastTime > 0 && b.feastTime <= 0;
        const feastB = b.feastTime > 0 && a.feastTime <= 0;
        const push = (a.d >= b.d ? 1 : -1) * 2.4 * dt * 8;
        a.d += feastB ? push * 3.2 : feastA ? push * 0.25 : push;
        b.d -= feastA ? push * 3.2 : feastB ? push * 0.25 : push;
        const slower = a.speed < b.speed ? a : b;
        slower.speed *= 0.995;
        if (feastA) { b.speed *= 0.985; b.events.push({ type: 'feast-shove' }); }
        if (feastB) { a.speed *= 0.985; a.events.push({ type: 'feast-shove' }); }
        if (a.shieldTime > 0 && b.spinTime <= 0) spinOut(race, b, 'shield');
        if (b.shieldTime > 0 && a.spinTime <= 0) spinOut(race, a, 'shield');
      }
    }
  }

  // Homing peppers chase their target in track space.
  for (const proj of race.projectiles) {
    proj.life -= dt;
    proj.s += proj.speed * dt;
    if (proj.s >= race.track.length) { proj.s -= race.track.length; proj.lap += 1; }
    proj.d += Math.max(-1, Math.min(1, (proj.target.d - proj.d) * 0.2)) * 26 * dt;
    const gap = progressOf(race, proj.target) - ((proj.lap - 1) * race.track.length + proj.s);
    if (gap < 2.6 && gap > -6 && Math.abs(proj.d - proj.target.d) < 2.6) {
      if (spinOut(race, proj.target, 'pepper') && proj.owner.isPlayer) {
        race.stats.pepperHits += 1;
        award(race, 'pepper-hit');
      }
      events.push({ type: 'pepper-hit', kart: proj.target.def.id });
      proj.life = 0;
    }
  }
  race.projectiles = race.projectiles.filter((p) => p.life > 0);

  for (const hazard of race.hazards) hazard.life -= dt;
  race.hazards = race.hazards.filter((h) => h.life > 0);
  for (const pickup of race.pickups) {
    pickup.spin += dt * 2.4;
    if (!pickup.active) {
      pickup.respawn -= dt;
      if (pickup.respawn <= 0) pickup.active = true;
    }
  }
  for (const ticket of race.tickets) {
    ticket.spin += dt * 3.1;
    if (!ticket.active) {
      ticket.respawn -= dt;
      if (ticket.respawn <= 0) ticket.active = true;
    }
  }

  const sorted = updatePositions(race);
  const player = race.karts[0];
  if (player.position === RACERS) player.wasLast = true;
  if (player.wasLast && player.position === 1 && race.time > 5) award(race, 'comeback');

  if (player.finished || sorted.every((k) => k.finished)) {
    race.phase = 'finished';
    race.results = sorted.map((kart) => ({
      id: kart.def.id, name: kart.def.name, position: kart.position,
      finishTime: kart.finishTime, bestLap: kart.bestLap, isPlayer: kart.isPlayer,
    }));
    if (player.position === 1) award(race, 'first-win');
    events.push({ type: 'race-over', position: player.position });
  }
  return events;
}

// Headless proof the race is winnable and completable: the autopilot
// drives the player kart with the same AI brain (slightly sharper lane
// discipline) through a full 3-lap race on the real physics.
export function autopilot(trackId = 'countertop', difficulty = 'classic', seed = 7) {
  const race = createRace(trackId, difficulty, seed);
  race.phase = 'racing';
  race.countdown = 0;
  const dt = 1 / 30;
  let steps = 0;
  let sawDriftBoost = false;
  let sawPickup = false;
  while (race.phase === 'racing' && steps < 30 * 420) {
    const player = race.karts[0];
    const input = aiInput(race, player, dt);
    input.throttle = true;
    const events = stepRace(race, input, dt);
    for (const ev of events) {
      if (ev.isPlayer && ev.type === 'drift-boost') sawDriftBoost = true;
      if (ev.isPlayer && ev.type === 'pickup') sawPickup = true;
    }
    steps += 1;
  }
  const player = race.karts[0];
  return {
    race, steps, sawDriftBoost, sawPickup,
    playerFinished: player.finished,
    playerPosition: player.position,
    raceTime: race.time,
    allFinishedOrPlaced: race.results !== null,
  };
}
