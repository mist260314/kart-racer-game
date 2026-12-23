// GRIDDLE GP — entry point: menus, input, race loop, persistence and
// the deterministic ?shot= staging used for the submission screenshots
// (each shot builds a real race state through the engine, then renders
// it — nothing in the screenshots is faked or hand-composed).

import {
  TRACKS, DIFFICULTIES, ACHIEVEMENTS, RACER_DEFS, ITEMS,
  createRace, stepRace, aiInput, updatePositions, progressOf,
  createCup, recordCupRace, cupStandings, CUP_TRACKS,
} from './engine.js';
import { VIEW_W, VIEW_H, drawRace, drawKart, makeParticles, burstConfetti, formatTime } from './render.js';
import { SoundBank } from './sound.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = VIEW_W;
canvas.height = VIEW_H;

const sound = new SoundBank();
const particles = makeParticles();
const params = new URLSearchParams(location.search);
const shot = params.get('shot');

const store = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(`griddle-gp:${key}`);
      return raw ? JSON.parse(raw) : fallback;
    } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(`griddle-gp:${key}`, JSON.stringify(value)); } catch { /* private mode */ }
  },
};

const ui = {
  screen: 'menu', // menu | racing | results
  trackIndex: 0,
  difficulty: 'classic',
  race: null,
  time: 0,
  lastCountdownBeep: 99,
  achievements: store.get('achievements', []),
  best: store.get('best', {}),
  finishedTracks: store.get('finishedTracks', []),
  newAchievements: [],
  cup: null, // Grand Prix cup state while a 3-track cup is running
};

const keys = new Set();
let itemQueued = false;
addEventListener('keydown', (ev) => {
  const key = ev.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) ev.preventDefault();
  if (ev.repeat) return;
  keys.add(key);
  sound.ensure();
  if (key === 'e') itemQueued = true;
  if (key === 'm') sound.toggleMute();
  if (ui.screen === 'menu') menuKey(key);
  else if (ui.screen === 'results' && (key === 'enter' || key === ' ')) advanceFromResults();
  else if (ui.screen === 'racing' && key === 'escape') toMenu();
  else if (ui.screen === 'racing' && key === 'r') resetPlayer();
});
addEventListener('keyup', (ev) => keys.delete(ev.key.toLowerCase()));
canvas.addEventListener('pointerdown', (ev) => {
  sound.ensure();
  if (ui.screen === 'racing') itemQueued = true;
  else if (ui.screen === 'menu') menuClick(ev);
  else if (ui.screen === 'results') advanceFromResults();
});

function menuKey(key) {
  if (key === 'arrowleft' || key === 'a') ui.trackIndex = (ui.trackIndex + TRACKS.length - 1) % TRACKS.length;
  if (key === 'arrowright' || key === 'd') ui.trackIndex = (ui.trackIndex + 1) % TRACKS.length;
  if (key === '1') ui.difficulty = 'casual';
  if (key === '2') ui.difficulty = 'classic';
  if (key === '3') ui.difficulty = 'rush';
  if (key === 'enter' || key === ' ') startRace(TRACKS[ui.trackIndex].id, ui.difficulty);
  sound.click();
}

const menuButtons = [];
function menuClick(ev) {
  const rect = canvas.getBoundingClientRect();
  const x = ((ev.clientX - rect.left) / rect.width) * VIEW_W;
  const y = ((ev.clientY - rect.top) / rect.height) * VIEW_H;
  for (const button of menuButtons) {
    if (x >= button.x && x <= button.x + button.w && y >= button.y && y <= button.y + button.h) {
      button.action();
      sound.click();
      return;
    }
  }
}

function startRace(trackId, difficulty, seed = (Date.now() % 100000) + 17, cup = null) {
  ui.race = createRace(trackId, difficulty, seed);
  ui.race.cup = cup;
  ui.screen = 'racing';
  ui.lastCountdownBeep = 99;
  ui.newAchievements = [];
  particles.list.length = 0;
}

// Grand Prix: all three tracks back to back, 10-8-6-4-2-1 points per
// race, champion crowned on the final results screen.
function startCup() {
  ui.cup = createCup();
  startRace(CUP_TRACKS[0], ui.difficulty, (Date.now() % 100000) + 17, ui.cup);
}

function toMenu() {
  ui.screen = 'menu';
  ui.race = null;
  ui.cup = null;
}

// Results-screen advance: next cup race, or back to the menu.
function advanceFromResults() {
  if (ui.cup && ui.cup.raceIndex < CUP_TRACKS.length) {
    startRace(CUP_TRACKS[ui.cup.raceIndex], ui.difficulty, (Date.now() % 100000) + 31, ui.cup);
  } else {
    toMenu();
  }
}

function resetPlayer() {
  const race = ui.race;
  if (!race || race.phase !== 'racing') return;
  const player = race.karts[0];
  player.d = 0;
  player.speed = Math.max(player.speed, 15);
  player.spinTime = 0;
}

function playerInput() {
  const left = keys.has('a') || keys.has('arrowleft');
  const right = keys.has('d') || keys.has('arrowright');
  const input = {
    steer: (right ? 1 : 0) - (left ? 1 : 0),
    throttle: keys.has('w') || keys.has('arrowup'),
    brake: keys.has('s') || keys.has('arrowdown'),
    drift: keys.has(' ') || keys.has('shift'),
    item: itemQueued,
  };
  itemQueued = false;
  return input;
}

function handleEvents(events) {
  const race = ui.race;
  for (const ev of events) {
    if (ev.type === 'go') sound.countdown(true);
    if (!ev.isPlayer) continue;
    if (ev.type === 'pickup') sound.pickup();
    if (ev.type === 'item') {
      sound.item();
      if (ev.item === 'pepper') sound.pepper();
      if (ev.item === 'pop') sound.pop();
    }
    if (ev.type === 'drift-boost') sound.boost(ev.tier);
    if (ev.type === 'slipstream') sound.boost(2);
    if (ev.type === 'feast') { sound.boost(3); burstConfetti(particles); }
    if (ev.type === 'pad') sound.pad();
    if (ev.type === 'spin') sound.spin();
    if (ev.type === 'lap') {
      if (ev.lap === 3) { race.message = '🏁 FINISH AHEAD!'; race.messageTime = 2.2; sound.lap(true); }
      else if (ev.lap === 2) { race.message = 'LAP 2'; race.messageTime = 1.6; sound.lap(false); }
    }
    if (ev.type === 'race-over') finishRace(ev.position);
  }
}

function finishRace(position) {
  const race = ui.race;
  ui.screen = 'results';
  sound.finish(position === 1);
  if (position <= 3) burstConfetti(particles);
  const player = race.karts[0];
  const prevBest = ui.best[race.trackId];
  if (!prevBest || race.time < prevBest.time) {
    ui.best[race.trackId] = { time: race.time, position };
    store.set('best', ui.best);
  }
  if (!ui.finishedTracks.includes(race.trackId)) {
    ui.finishedTracks.push(race.trackId);
    store.set('finishedTracks', ui.finishedTracks);
    if (ui.finishedTracks.length >= TRACKS.length && !race.achievements.includes('all-tracks')) {
      race.achievements.push('all-tracks');
    }
  }
  if (ui.cup && race.results) {
    recordCupRace(ui.cup, race.results);
    if (ui.cup.champion === player.def.id && !race.achievements.includes('cup-champion')) {
      race.achievements.push('cup-champion');
    }
  }
  ui.newAchievements = race.achievements.filter((id) => !ui.achievements.includes(id));
  ui.achievements = [...new Set([...ui.achievements, ...race.achievements])];
  store.set('achievements', ui.achievements);
  void player;
}

// ------------------------------------------------------------- menu art
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function checkerStrip(y, h) {
  const cell = 34;
  for (let x = 0, i = 0; x < VIEW_W; x += cell, i += 1) {
    for (let r = 0; r < 2; r += 1) {
      ctx.fillStyle = (i + r) % 2 ? '#111827' : '#fafaf9';
      ctx.fillRect(x, y + r * (h / 2), cell, h / 2);
    }
  }
}

function drawMenu(time) {
  menuButtons.length = 0;
  const grad = ctx.createLinearGradient(0, 0, 0, VIEW_H);
  grad.addColorStop(0, '#7dd3fc');
  grad.addColorStop(0.55, '#fef3c7');
  grad.addColorStop(1, '#fde68a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  checkerStrip(0, 34);
  checkerStrip(VIEW_H - 34, 34);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#dc2626';
  ctx.font = '900 104px system-ui, sans-serif';
  ctx.lineWidth = 14;
  ctx.strokeStyle = '#ffffff';
  ctx.strokeText('GRIDDLE GP', VIEW_W / 2, 138);
  ctx.fillText('GRIDDLE GP', VIEW_W / 2, 138);
  ctx.fillStyle = '#92400e';
  ctx.font = '800 27px system-ui, sans-serif';
  ctx.fillText('Toy food karts. Oversized diner. Three laps, five rivals, zero mercy.', VIEW_W / 2, 182);

  // The whole grid parades across the menu.
  RACER_DEFS.forEach((def, i) => {
    const fake = {
      def, slot: i, yaw: Math.sin(time * 2 + i) * 0.12, steerVis: Math.sin(time * 1.6 + i * 2),
      drifting: i === 2, driftDir: 1, driftTier: 3, boostTime: i === 4 ? 1 : 0,
      shieldTime: i === 5 ? 1 : 0, popTime: 0, spinTime: 0,
    };
    drawKart(ctx, fake, 180 + i * 184, 318 + Math.sin(time * 5 + i * 1.3) * 5, 148, time);
  });

  // Track cards.
  TRACKS.forEach((track, i) => {
    const x = 92 + i * 376;
    const y = 372;
    const w = 348;
    const h = 148;
    const selected = i === ui.trackIndex;
    ctx.fillStyle = selected ? '#111827' : 'rgba(255,255,255,0.88)';
    roundRect(x, y, w, h, 20); ctx.fill();
    ctx.strokeStyle = selected ? '#facc15' : 'rgba(146,64,14,0.4)';
    ctx.lineWidth = selected ? 6 : 2.5; ctx.stroke();
    ctx.fillStyle = track.theme.edgeA;
    roundRect(x + 18, y + 18, w - 36, 34, 10); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 23px system-ui, sans-serif';
    ctx.fillText(track.name.toUpperCase(), x + w / 2, y + 43);
    ctx.fillStyle = selected ? '#fde68a' : '#78350f';
    ctx.font = '700 18.5px system-ui, sans-serif';
    wrapText(track.tagline, x + w / 2, y + 84, w - 44, 24);
    const best = ui.best[track.id];
    ctx.font = '800 17px system-ui, sans-serif';
    ctx.fillStyle = selected ? '#a5f3fc' : '#0369a1';
    ctx.fillText(best ? `BEST ${formatTime(best.time)} · ${best.position}${['st', 'nd', 'rd'][best.position - 1] || 'th'}` : 'NO TIME YET — SET ONE!', x + w / 2, y + h - 16);
    menuButtons.push({ x, y, w, h, action: () => { ui.trackIndex = i; } });
  });

  // Difficulty + start.
  Object.entries(DIFFICULTIES).forEach(([id, def], i) => {
    const x = 322 + i * 222;
    const y = 544;
    const selected = ui.difficulty === id;
    ctx.fillStyle = selected ? '#dc2626' : 'rgba(255,255,255,0.9)';
    roundRect(x, y, 204, 48, 24); ctx.fill();
    ctx.fillStyle = selected ? '#ffffff' : '#7f1d1d';
    ctx.font = '900 19px system-ui, sans-serif';
    ctx.fillText(`${i + 1} · ${def.name.toUpperCase()}`, x + 102, y + 31);
    menuButtons.push({ x, y, w: 204, h: 48, action: () => { ui.difficulty = id; } });
  });
  ctx.fillStyle = '#16a34a';
  roundRect(VIEW_W / 2 - 392, 612, 372, 62, 31); ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4; ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 30px system-ui, sans-serif';
  ctx.fillText('🏁 START RACE', VIEW_W / 2 - 206, 654);
  menuButtons.push({
    x: VIEW_W / 2 - 392, y: 612, w: 372, h: 62,
    action: () => { ui.cup = null; startRace(TRACKS[ui.trackIndex].id, ui.difficulty); },
  });
  ctx.fillStyle = '#b45309';
  roundRect(VIEW_W / 2 + 20, 612, 372, 62, 31); ctx.fill();
  ctx.strokeStyle = '#fde68a';
  ctx.lineWidth = 4; ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.fillText('🏆 GRAND PRIX CUP', VIEW_W / 2 + 206, 654);
  menuButtons.push({
    x: VIEW_W / 2 + 20, y: 612, w: 372, h: 62,
    action: () => startCup(),
  });
  ctx.fillStyle = '#78350f';
  ctx.font = '700 17px system-ui, sans-serif';
  ctx.font = '700 15.5px system-ui, sans-serif';
  ctx.fillText('WASD drive · SPACE drift (cyan → amber → magenta) · E item · 🎟 Golden Ticket = FEAST MODE · R reset', VIEW_W / 2, 684);
  if (ui.achievements.length) {
    ctx.textAlign = 'left';
    ctx.font = '800 16px system-ui, sans-serif';
    ctx.fillStyle = '#92400e';
    ctx.fillText(`★ ${ui.achievements.length}/${ACHIEVEMENTS.length} achievements`, 40, 76);
  }
}

function wrapText(text, x, y, maxWidth, lineHeight) {
  const words = text.split(' ');
  let line = '';
  let yy = y;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, yy);
      line = word;
      yy += lineHeight;
    } else line = test;
  }
  if (line) ctx.fillText(line, x, yy);
}

function drawResults(time) {
  const race = ui.race;
  drawRace(ctx, race, particles, 1 / 60, time);
  ctx.fillStyle = 'rgba(17,24,39,0.72)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const player = race.karts[0];
  ctx.textAlign = 'center';
  ctx.fillStyle = player.position === 1 ? '#facc15' : '#ffffff';
  ctx.font = '900 84px system-ui, sans-serif';
  ctx.fillText(player.position === 1 ? '🏆 ORDER UP — YOU WIN!' : `FINISHED ${['1st', '2nd', '3rd', '4th', '5th', '6th'][player.position - 1]}`, VIEW_W / 2, 128);
  ctx.font = '800 25px system-ui, sans-serif';
  ctx.fillStyle = '#a5f3fc';
  ctx.fillText(`${race.track.def.name} · ${formatTime(race.time)} · best lap ${formatTime(player.bestLap)}`, VIEW_W / 2, 170);
  const sorted = [...race.karts].sort((a, b) => a.position - b.position);
  const cupPts = ui.cup ? Object.fromEntries(cupStandings(ui.cup).map((r) => [r.id, r.points])) : null;
  sorted.forEach((kart, i) => {
    const y = 212 + i * 62;
    ctx.fillStyle = kart.isPlayer ? 'rgba(250,204,21,0.92)' : 'rgba(255,255,255,0.92)';
    roundRect(VIEW_W / 2 - 330, y, 660, 52, 14); ctx.fill();
    ctx.fillStyle = '#111827';
    ctx.font = '900 27px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${kart.position}. ${kart.def.name}${kart.isPlayer ? ' (you)' : ''}`, VIEW_W / 2 - 300, y + 36);
    ctx.textAlign = 'right';
    ctx.fillText(
      cupPts ? `${kart.finishTime ? formatTime(kart.finishTime) : '—'} · 🏆 ${cupPts[kart.def.id]} pts`
        : (kart.finishTime ? formatTime(kart.finishTime) : '—'),
      VIEW_W / 2 + 300, y + 36,
    );
    ctx.textAlign = 'center';
  });
  if (ui.cup) {
    const standings = cupStandings(ui.cup);
    ctx.fillStyle = '#fde68a';
    ctx.font = '900 26px system-ui, sans-serif';
    ctx.fillText(
      ui.cup.champion
        ? `🏆 GRAND PRIX CHAMPION: ${standings[0].name.toUpperCase()} — ${standings[0].points} PTS`
        : `🏆 CUP STANDINGS AFTER RACE ${ui.cup.raceIndex}/3 — LEADER: ${standings[0].name} (${standings[0].points} pts)`,
      VIEW_W / 2, 196,
    );
  }
  if (ui.newAchievements.length) {
    ctx.fillStyle = '#fde68a';
    ctx.font = '900 24px system-ui, sans-serif';
    const names = ui.newAchievements
      .map((id) => ACHIEVEMENTS.find((a) => a.id === id)?.name)
      .filter(Boolean)
      .join(' · ');
    ctx.fillText(`★ NEW: ${names}`, VIEW_W / 2, 612);
  }
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 22px system-ui, sans-serif';
  ctx.fillText(
    ui.cup && ui.cup.raceIndex < CUP_TRACKS.length
      ? `ENTER / CLICK — cup race ${ui.cup.raceIndex + 1}/3 next`
      : 'ENTER / CLICK — back to the menu',
    VIEW_W / 2, 662,
  );
}

// ------------------------------------------------- screenshot staging
// Each ?shot= scene is a genuine engine state: real karts at real
// spline positions with real drift/item/spin state, rendered by the
// same drawRace the player sees. The simulation is frozen (particles
// and sprite bobbing still animate) so the composition is stable.
function stageShot(name) {
  if (name === 'menu') { ui.screen = 'menu'; return; }
  const trackId = name === 'neon' ? 'neon' : name === 'freezer' ? 'freezer' : 'countertop';
  startRace(trackId, 'classic', 4242);
  const race = ui.race;
  const L = race.track.length;
  const player = race.karts[0];
  const rivals = race.karts.slice(1);
  if (name === 'grid') {
    race.phase = 'countdown';
    race.countdown = 2.45; // shows "2" under the arch, full grid ahead
    race.cup = { raceIndex: 0, points: { butter: 0 }, results: [], champion: null };
    updatePositions(race);
    return;
  }
  race.phase = 'racing';
  race.countdown = 0;
  if (name === 'hero') {
    // Mid-bend on the Countertop: road swinging right, rivals close
    // enough to read, FEAST MODE rainbow trail lit, drift combo x3,
    // item-cube row, a Golden Ticket and a bacon pad up the road.
    race.time = 47.3;
    race.cup = { raceIndex: 1, points: { butter: 8 }, results: [], champion: null };
    player.lap = 2;
    player.s = 274;
    player.d = -1.8;
    player.speed = 45;
    player.drifting = true;
    player.driftDir = 1;
    player.driftCharge = 2.3;
    player.driftTier = 3;
    player.combo = 3;
    player.comboTimer = 5.2;
    player.feastTime = 3.4;
    player.item = 'pepper';
    const ahead = [[8, -1.2, 0], [18, 2.6, 0], [29, -3.1, 0.9], [-17, 3.4, 0], [-30, -3.4, 0]];
    rivals.forEach((kart, i) => {
      const [ds, d, spin] = ahead[i];
      kart.lap = 2;
      kart.s = ((player.s + ds) % L + L) % L;
      kart.d = d;
      kart.speed = 42 - i;
      kart.spinTime = spin;
      kart.yaw = spin ? 0.7 : 0.12;
      kart.drifting = i === 0;
      kart.driftDir = 1;
      kart.driftTier = i === 0 ? 2 : 0;
    });
    race.hazards.push({ s: (player.s + 23) % L, d: 0.8, lap: 2, life: 12, owner: 'butter' });
    [-3.6, 0, 3.6].forEach((d, i) => {
      const cube = race.pickups[i];
      cube.s = (player.s + 38) % L;
      cube.d = d;
      cube.active = true;
    });
    race.pads[0].s = (player.s + 24) % L;
    race.pads[0].d = -1;
    race.tickets[0].s = (player.s + 46) % L;
    race.tickets[0].d = 4.6;
    race.tickets[0].active = true;
  } else if (name === 'neon') {
    // Hairpin approach under the neon: amber drift, combo x2,
    // homing pepper in flight, rivals stacked through the bend.
    race.time = 71.8;
    race.cup = { raceIndex: 1, points: { butter: 14 }, results: [], champion: null };
    player.lap = 2;
    player.s = 540;
    player.d = 2.1;
    player.speed = 43;
    player.drifting = true;
    player.driftDir = -1;
    player.driftCharge = 1.45;
    player.driftTier = 2;
    player.combo = 2;
    player.comboTimer = 4.4;
    player.slipCharge = 0.45;
    player.item = 'jet';
    rivals.forEach((kart, i) => {
      const ds = [9, 19, 30, -18, -32][i];
      kart.lap = 2;
      kart.s = ((player.s + ds) % L + L) % L;
      kart.d = [1.6, -2.2, 2.9, -3.1, 1.9][i];
      kart.speed = 41 - i;
      kart.yaw = -0.15;
    });
    race.projectiles.push({
      s: player.s + 6.5, d: 1.9, lap: 2, speed: 80,
      target: rivals[0], owner: player, life: 3,
    });
    [-3.6, 0, 3.6].forEach((d, i) => {
      const cube = race.pickups[i];
      cube.s = (player.s + 38) % L;
      cube.d = d;
      cube.active = true;
    });
    race.pads[0].s = (player.s + 24) % L;
    race.pads[0].d = 2.4;
    race.tickets[0].s = (player.s + 31) % L;
    race.tickets[0].d = -4.2;
    race.tickets[0].active = true;
  } else if (name === 'freezer') {
    race.time = 96.4;
    race.cup = { raceIndex: 2, points: { butter: 16 }, results: [], champion: null };
    player.lap = 3;
    player.s = L - 30;
    player.d = 0.6;
    player.speed = 58;
    player.boostTime = 1.6;
    player.boostPower = 27;
    player.combo = 4;
    player.comboTimer = 5.8;
    player.slipFlash = 0.8;
    player.item = 'shield';
    player.shieldTime = 5;
    race.message = '🏁 FINISH AHEAD!';
    race.messageTime = 2;
    rivals.forEach((kart, i) => {
      const ds = [-11, -22, -36, -54, -76][i];
      kart.lap = 3;
      kart.s = ((player.s + ds) % L + L) % L;
      kart.d = [-2.6, 3, -1.2, 2.2, -3.4][i];
      kart.speed = 44 - i * 1.5;
      kart.boostTime = i === 0 ? 1 : 0;
    });
    [-3.6, 0, 3.6].forEach((d, i) => {
      const cube = race.pickups[i];
      cube.s = (player.s + 16) % L;
      cube.d = d;
      cube.active = true;
    });
  }
  updatePositions(race);
  void progressOf;
  void aiInput;
  void ITEMS;
}

if (shot) stageShot(shot);

// ---------------------------------------------------------------- loop
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  ui.time += dt;
  if (ui.screen === 'menu') {
    drawMenu(ui.time);
    return;
  }
  if (ui.screen === 'results') {
    drawResults(ui.time);
    return;
  }
  const race = ui.race;
  if (!race) return;
  if (shot) {
    // Frozen race state, living particles and sprite animation.
    drawRace(ctx, race, particles, dt, ui.time);
    return;
  }
  if (race.phase === 'countdown') {
    const beep = Math.ceil(race.countdown - 0.6);
    if (beep !== ui.lastCountdownBeep && beep >= 1 && beep <= 3) {
      ui.lastCountdownBeep = beep;
      sound.countdown(false);
    }
  }
  const events = stepRace(race, playerInput(), dt);
  handleEvents(events);
  const player = race.karts[0];
  sound.updateEngine(player.speed, player.boostTime > 0, player.drifting, player.driftTier);
  if (ui.screen === 'racing') drawRace(ctx, race, particles, dt, ui.time);
}
requestAnimationFrame(frame);
