// GRIDDLE GP engine tests — node --test tests/engine.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TRACKS, ITEMS, ACHIEVEMENTS, RACER_DEFS, DRIFT_TIERS, LAPS,
  getTrack, sampleAt, createRace, stepRace, stepKart, aiInput,
  driftTierFor, rubberBandFactor, useItem, autopilot, progressOf,
  createCup, recordCupRace, cupStandings, CUP_POINTS,
} from '../game/src/engine.js';

test('three distinct tracks with closed, finite splines', () => {
  assert.equal(TRACKS.length, 3);
  for (const def of TRACKS) {
    const track = getTrack(def.id);
    assert.ok(track.length > 600 && track.length < 1400, `${def.id} length ${track.length}`);
    for (const frac of [0, 0.25, 0.5, 0.75, 0.99]) {
      const p = sampleAt(track, frac * track.length);
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z) && Number.isFinite(p.curve));
    }
    const start = sampleAt(track, 0);
    const wrapped = sampleAt(track, track.length);
    assert.ok(Math.abs(start.x - wrapped.x) < 2 && Math.abs(start.z - wrapped.z) < 2);
  }
});

test('six food racers, five original items, ten achievements', () => {
  assert.equal(RACER_DEFS.length, 6);
  assert.equal(new Set(RACER_DEFS.map((r) => r.food)).size, 6);
  assert.deepEqual(ITEMS.map((i) => i.id), ['jet', 'syrup', 'pepper', 'pop', 'shield']);
  assert.equal(ACHIEVEMENTS.length, 10);
});

test('drift tiers escalate cyan, amber, magenta with growing boosts', () => {
  assert.equal(driftTierFor(0), 0);
  assert.equal(driftTierFor(DRIFT_TIERS[1].charge), 1);
  assert.equal(driftTierFor(DRIFT_TIERS[2].charge), 2);
  assert.equal(driftTierFor(DRIFT_TIERS[3].charge), 3);
  assert.deepEqual(DRIFT_TIERS.slice(1).map((t) => t.name), ['cyan', 'amber', 'magenta']);
  assert.ok(DRIFT_TIERS[3].boostPower > DRIFT_TIERS[2].boostPower);
  assert.ok(DRIFT_TIERS[2].boostPower > DRIFT_TIERS[1].boostPower);
});

test('holding a drift charges and releasing it boosts', () => {
  const race = createRace('countertop', 'classic', 11);
  race.phase = 'racing';
  const player = race.karts[0];
  player.s = 100; player.d = 0; player.speed = 40;
  const dt = 1 / 30;
  for (let i = 0; i < 90; i += 1) {
    stepKart(race, player, { steer: 1, throttle: true, brake: false, drift: true, item: false }, dt);
    player.d = Math.max(-5, Math.min(5, player.d));
  }
  assert.ok(player.drifting, 'still drifting while held');
  assert.ok(player.driftTier >= 2, `tier ${player.driftTier} after 3s of drift`);
  stepKart(race, player, { steer: 0, throttle: true, brake: false, drift: false, item: false }, dt);
  assert.equal(player.drifting, false);
  assert.ok(player.boostTime > 0, 'release grants a boost');
});

test('grid start: six karts staggered behind the arch, player at back', () => {
  const race = createRace('neon', 'classic', 3);
  assert.equal(race.karts.length, 6);
  for (const kart of race.karts) assert.ok(kart.s < 0, 'behind the start line');
  const player = race.karts[0];
  const ahead = race.karts.filter((k) => k !== player && k.s > player.s);
  assert.ok(ahead.length >= 4, 'rivals visible ahead on the grid');
  assert.equal(race.phase, 'countdown');
});

test('countdown reaches racing and karts move under throttle', () => {
  const race = createRace('countertop', 'casual', 5);
  const dt = 1 / 30;
  for (let i = 0; i < 30 * 5 && race.phase === 'countdown'; i += 1) {
    stepRace(race, { steer: 0, throttle: true, brake: false, drift: false, item: false }, dt);
  }
  assert.equal(race.phase, 'racing');
  const before = progressOf(race, race.karts[0]);
  for (let i = 0; i < 30 * 4; i += 1) {
    stepRace(race, { steer: 0, throttle: true, brake: false, drift: false, item: false }, dt);
  }
  assert.ok(progressOf(race, race.karts[0]) > before + 40);
});

test('every item does something real', () => {
  const race = createRace('countertop', 'classic', 9);
  race.phase = 'racing';
  const player = race.karts[0];
  player.s = 200; player.speed = 38;
  player.item = 'jet';
  assert.ok(useItem(race, player));
  assert.ok(player.boostTime >= 2.5);
  player.item = 'syrup';
  assert.ok(useItem(race, player));
  assert.equal(race.hazards.length, 1);
  player.item = 'shield';
  assert.ok(useItem(race, player));
  assert.ok(player.shieldTime > 0);
  const rival = race.karts[1];
  rival.s = 230; rival.lap = 1;
  player.item = 'pepper';
  assert.ok(useItem(race, player));
  assert.equal(race.projectiles.length, 1);
  rival.s = 205; rival.d = player.d + 2;
  const rivalD = rival.d;
  player.item = 'pop';
  assert.ok(useItem(race, player));
  assert.ok(Math.abs(rival.d - player.d) > Math.abs(rivalD - player.d), 'pop shoves rival wide');
});

test('syrup spins an unshielded kart and a shield blocks it', () => {
  const race = createRace('countertop', 'classic', 13);
  race.phase = 'racing';
  const kart = race.karts[1];
  kart.s = 300; kart.d = 0; kart.speed = 36;
  race.hazards.push({ s: 300, d: 0, lap: 1, life: 10, owner: 'butter' });
  stepKart(race, kart, { steer: 0, throttle: true, brake: false, drift: false, item: false }, 1 / 30);
  assert.ok(kart.spinTime > 0, 'spun out on syrup');
  const race2 = createRace('countertop', 'classic', 13);
  race2.phase = 'racing';
  const shielded = race2.karts[1];
  shielded.s = 300; shielded.d = 0; shielded.speed = 36; shielded.shieldTime = 5;
  race2.hazards.push({ s: 300, d: 0, lap: 1, life: 10, owner: 'butter' });
  stepKart(race2, shielded, { steer: 0, throttle: true, brake: false, drift: false, item: false }, 1 / 30);
  assert.equal(shielded.spinTime, 0, 'shield blocks the spin');
});

test('rubber-banding helps stragglers and stops in the final stretch', () => {
  const race = createRace('countertop', 'classic', 17);
  race.phase = 'racing';
  const player = race.karts[0];
  const rival = race.karts[1];
  player.lap = 2; player.s = 400;
  rival.lap = 2; rival.s = 200;
  assert.ok(rubberBandFactor(race, rival) > 1, 'behind: helped');
  rival.s = 620;
  assert.ok(rubberBandFactor(race, rival) < 1, 'ahead: restrained');
  player.lap = LAPS; player.s = race.track.length * 0.9;
  rival.lap = LAPS; rival.s = race.track.length * 0.5;
  assert.equal(rubberBandFactor(race, rival), 1, 'final 20% of lap 3: no rubber band');
});

test('off-track kart recovers onto the road quickly', () => {
  const race = createRace('freezer', 'classic', 19);
  race.phase = 'racing';
  const player = race.karts[0];
  player.s = 150; player.d = 11; player.speed = 6;
  for (let i = 0; i < 30; i += 1) {
    stepKart(race, player, { steer: 0, throttle: false, brake: false, drift: false, item: false }, 1 / 30);
  }
  assert.ok(Math.abs(player.d) < 7, `recovered to d=${player.d.toFixed(1)} within 1s`);
});

test('AI input steers, brakes for bends and spends items', () => {
  const race = createRace('neon', 'rush', 23);
  race.phase = 'racing';
  const kart = race.karts[2];
  kart.s = 100; kart.speed = 44; kart.item = 'jet'; kart.aiItemTimer = 0;
  const input = aiInput(race, kart, 1 / 30);
  assert.ok(Math.abs(input.steer) <= 1);
  assert.equal(input.item, true);
});

test('autopilot finishes a full 3-lap race on every track', () => {
  for (const def of TRACKS) {
    const result = autopilot(def.id, 'classic', 7);
    assert.ok(result.playerFinished, `${def.id}: player finished`);
    assert.ok(result.allFinishedOrPlaced, `${def.id}: results produced`);
    assert.ok(result.raceTime > 35 && result.raceTime < 150, `${def.id} time ${result.raceTime}`);
    assert.ok(result.sawPickup, `${def.id}: autopilot picked up an item`);
  }
});

test('slipstream pocket charges behind a rival and bursts into boost', () => {
  const race = createRace('countertop', 'classic', 31);
  race.phase = 'racing';
  const player = race.karts[0];
  const rival = race.karts[1];
  player.lap = 1; player.s = 200; player.d = 0; player.speed = 42;
  rival.lap = 1; rival.s = 210; rival.d = 0.4; rival.speed = 42;
  for (const kart of race.karts.slice(2)) { kart.s = 60; kart.speed = 30; }
  const dt = 1 / 30;
  let fired = false;
  for (let i = 0; i < 30 * 3 && !fired; i += 1) {
    // Hold station in the pocket: same speed, same lane.
    rival.s = player.s + 10;
    rival.d = player.d + 0.4;
    rival.speed = player.speed;
    const events = stepRace(race, { steer: 0, throttle: true, brake: false, drift: false, item: false }, dt);
    if (events.some((e) => e.type === 'slipstream' && e.isPlayer)) fired = true;
  }
  assert.ok(fired, 'slipstream boost fired');
  assert.ok(player.boostTime > 0, 'boost active after the burst');
  assert.equal(race.stats.slipstreams, 1);
});

test('drift combo stacks inside the window and expires outside it', () => {
  const race = createRace('countertop', 'classic', 37);
  race.phase = 'racing';
  const player = race.karts[0];
  player.s = 100; player.d = 0; player.speed = 42;
  const dt = 1 / 30;
  const driftOnce = () => {
    for (let i = 0; i < 40; i += 1) {
      stepKart(race, player, { steer: 1, throttle: true, brake: false, drift: true, item: false }, dt);
      player.d = Math.max(-5, Math.min(5, player.d));
      player.speed = Math.max(player.speed, 40);
    }
    stepKart(race, player, { steer: 0, throttle: true, brake: false, drift: false, item: false }, dt);
  };
  driftOnce();
  assert.equal(player.combo, 1);
  const firstBoost = player.boostPower;
  driftOnce();
  assert.equal(player.combo, 2, 'second release inside window stacks');
  assert.ok(player.boostPower >= firstBoost, 'combo boost is at least as strong');
  driftOnce();
  assert.equal(player.combo, 3);
  assert.ok(race.achievements.includes('combo-3'));
  for (let i = 0; i < 30 * 8; i += 1) {
    stepKart(race, player, { steer: 0, throttle: true, brake: false, drift: false, item: false }, dt);
  }
  assert.equal(player.combo, 0, 'combo expires after the window');
});

test('grand prix cup awards points and crowns a champion', () => {
  const cup = createCup();
  const order = RACER_DEFS.map((d) => d.id);
  const mkResults = (ids) => ids.map((id, i) => ({ id, position: i + 1 }));
  recordCupRace(cup, mkResults(order));
  assert.equal(cup.points[order[0]], CUP_POINTS[0]);
  assert.equal(cup.champion, null);
  recordCupRace(cup, mkResults([...order].reverse()));
  recordCupRace(cup, mkResults(order));
  assert.equal(cup.raceIndex, 3);
  assert.ok(cup.champion, 'champion crowned after race 3');
  const standings = cupStandings(cup);
  assert.equal(standings[0].id, cup.champion);
  assert.ok(standings[0].points >= standings[1].points);
  const total = standings.reduce((sum, r) => sum + r.points, 0);
  assert.equal(total, 3 * CUP_POINTS.reduce((a, b) => a + b, 0));
});

test('golden ticket fires FEAST MODE: speed, immunity, ticket respawns', () => {
  const race = createRace('countertop', 'classic', 31);
  race.phase = 'racing';
  assert.equal(race.tickets.length, 4);
  const player = race.karts[0];
  const ticket = race.tickets[0];
  player.s = ticket.s;
  player.d = ticket.d;
  player.speed = 40;
  stepKart(race, player, { steer: 0, throttle: true, brake: false, drift: false, item: false }, 1 / 30);
  assert.ok(player.feastTime > 4, 'feast active after grabbing ticket');
  assert.equal(ticket.active, false);
  assert.equal(race.stats.feasts, 1);
  assert.ok(race.achievements.includes('feast'));
  // Syrup cannot spin a feasting kart.
  race.hazards.push({ s: player.s, d: player.d, lap: player.lap, life: 12, owner: 'taco' });
  stepKart(race, player, { steer: 0, throttle: true, brake: false, drift: false, item: false }, 1 / 30);
  assert.equal(player.spinTime, 0, 'feast shrugs off syrup');
  // Ticket respawns after its cooldown.
  ticket.respawn = 0.01;
  stepRace(race, { steer: 0, throttle: true, brake: false, drift: false, item: false }, 1 / 30);
  assert.equal(ticket.active, true, 'ticket respawned');
});

test('positions are a permutation of 1..6 throughout a race', () => {
  const race = createRace('countertop', 'classic', 29);
  race.phase = 'racing';
  const dt = 1 / 30;
  for (let i = 0; i < 30 * 20; i += 1) {
    const input = aiInput(race, race.karts[0], dt);
    input.throttle = true;
    stepRace(race, input, dt);
  }
  const positions = race.karts.map((k) => k.position).sort();
  assert.deepEqual(positions, [1, 2, 3, 4, 5, 6]);
});
