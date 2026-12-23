// GRIDDLE GP — renderer. Canvas 2D pseudo-3D chase camera.
//
// The road ahead of the player is projected segment by segment from
// the same spline the engine simulates: curvature integrates into a
// lateral bend offset, so hairpins genuinely swing the road across
// the screen and the finish arch looms, grows and passes overhead.
// Karts, item cubes, syrup, peppers, props and the arch are all
// placed by (distance ahead, lateral offset) through the identical
// projection, sorted far-to-near. Every sprite is drawn procedurally
// — butter pat, taco, espresso cup, pancake stack, bacon strip and
// donut karts with eyes that look into the steering — no assets,
// no network, instant load. HUD lives strictly in the corners; the
// centre 70% of the frame belongs to the race.

import { ROAD_HALF, DRIFT_TIERS, ITEMS, LAPS, sampleAt, progressOf } from './engine.js';

export const VIEW_W = 1280;
export const VIEW_H = 720;
const HORIZON = 308;
const FOCAL = 615;
const CAM_HEIGHT = 6.1;
const CAM_BACK = 7.1;
const DRAW_DIST = 215;

export function makeParticles() {
  return { list: [], seed: 1234567 };
}
function rand(p) {
  p.seed = (p.seed * 1664525 + 1013904223) >>> 0;
  return p.seed / 4294967296;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Build the projection table for this frame: for each distance ahead,
// the road centre's bend offset, perspective scale and screen Y.
function buildProjection(race, player) {
  const track = race.track;
  const camS = player.s - CAM_BACK;
  const camD = player.d * 0.55;
  const boostZoom = player.boostTime > 0 ? 1.1 : 1;
  const points = [];
  let theta = 0;
  let offset = 0;
  const step = 3;
  for (let dist = 0; dist <= DRAW_DIST; dist += step) {
    const sample = sampleAt(track, camS + dist);
    theta += sample.curve * step;
    offset += Math.sin(theta * 0.62) * step;
    const scale = (FOCAL * boostZoom) / (dist + 9);
    const elev = Math.sin(((camS + dist) / track.length) * Math.PI * 6) * 1.6;
    points.push({
      dist, offset, scale,
      y: HORIZON + CAM_HEIGHT * scale - elev * scale * 0.35,
      curve: sample.curve,
      s: camS + dist,
    });
  }
  return { camS, camD, points, boostZoom };
}

function projectAt(proj, dist, d) {
  const pts = proj.points;
  const idx = Math.max(0, Math.min(pts.length - 1, dist / 3));
  const lo = Math.floor(idx);
  const hi = Math.min(pts.length - 1, lo + 1);
  const f = idx - lo;
  const offset = pts[lo].offset + (pts[hi].offset - pts[lo].offset) * f;
  const scale = pts[lo].scale + (pts[hi].scale - pts[lo].scale) * f;
  const y = pts[lo].y + (pts[hi].y - pts[lo].y) * f;
  return { x: VIEW_W / 2 + (d - proj.camD + offset) * scale, y, scale };
}

function relDist(race, camS, s) {
  const L = race.track.length;
  let rel = ((s - camS) % L + L) % L;
  if (rel > L / 2) rel -= L;
  return rel;
}

function drawSky(ctx, race, time) {
  const theme = race.track.def.theme;
  const grad = ctx.createLinearGradient(0, 0, 0, HORIZON + 40);
  grad.addColorStop(0, theme.sky[0]);
  grad.addColorStop(1, theme.sky[1]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  if (theme.dark) {
    // Stars + moon + neon skyline for the Midnight Neon Diner.
    ctx.fillStyle = '#e0e7ff';
    for (let i = 0; i < 90; i += 1) {
      const x = (i * 173.3) % VIEW_W;
      const y = (i * 97.7) % (HORIZON - 60);
      ctx.globalAlpha = 0.35 + ((i * 37) % 10) / 16;
      ctx.fillRect(x, y, 2.4, 2.4);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#fef9c3';
    ctx.beginPath(); ctx.arc(905, 84, 32, 0, 6.29); ctx.fill();
    ctx.fillStyle = theme.sky[0];
    ctx.beginPath(); ctx.arc(921, 74, 28, 0, 6.29); ctx.fill();
  } else {
    // Sun with diner-menu rays + lazy clouds.
    const sunX = 905;
    const sunY = 92;
    ctx.strokeStyle = 'rgba(245,158,11,0.5)';
    ctx.lineWidth = 7;
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * Math.PI * 2 + time * 0.05;
      ctx.beginPath();
      ctx.moveTo(sunX + Math.cos(a) * 52, sunY + Math.sin(a) * 52);
      ctx.lineTo(sunX + Math.cos(a) * 74, sunY + Math.sin(a) * 74);
      ctx.stroke();
    }
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath(); ctx.arc(sunX, sunY, 44, 0, 6.29); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    for (let i = 0; i < 6; i += 1) {
      const cx = ((i * 263 + time * (4 + i)) % (VIEW_W + 240)) - 120;
      const cy = 52 + (i % 3) * 44;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 58, 19, 0, 0, 6.29);
      ctx.ellipse(cx + 38, cy + 5, 42, 15, 0, 0, 6.29);
      ctx.fill();
    }
  }
  // Layered kitchen backdrop (never a generic city): a far shelf of
  // giant jars, bottles, stacked plates and hanging pans, in front of
  // diner window frames, with string lights sagging across the top.
  const base = HORIZON + 30;
  const far = theme.dark ? 'rgba(49,46,129,0.85)' : 'rgba(180,140,100,0.35)';
  const near = theme.dark ? 'rgba(30,27,75,0.95)' : 'rgba(146,104,66,0.5)';
  // Window frames with awning stripes.
  for (let i = 0; i < 5; i += 1) {
    const x = i * 268 - 30;
    ctx.fillStyle = theme.dark ? 'rgba(15,23,42,0.55)' : 'rgba(255,255,255,0.35)';
    ctx.fillRect(x, base - 196, 210, 196);
    for (let s = 0; s < 6; s += 1) {
      ctx.fillStyle = s % 2 ? (theme.dark ? '#155e75' : '#dc2626') : (theme.dark ? '#e879f9' : '#fff7ed');
      ctx.globalAlpha = theme.dark ? 0.45 : 0.5;
      ctx.beginPath();
      ctx.moveTo(x + s * 35, base - 196);
      ctx.lineTo(x + s * 35 + 35, base - 196);
      ctx.lineTo(x + s * 35 + 27, base - 164);
      ctx.lineTo(x + s * 35 + 8, base - 164);
      ctx.closePath(); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  // Far shelf: jars and bottles of assorted heights.
  ctx.fillStyle = far;
  ctx.fillRect(0, base - 58, VIEW_W, 7);
  const jarH = [86, 128, 70, 150, 96, 118, 78, 140, 88, 124, 72, 108];
  jarH.forEach((h, i) => {
    const x = i * 112 - 24;
    if (i % 3 === 2) { // bottle with a neck
      ctx.fillRect(x + 14, base - 58 - h, 44, h);
      ctx.fillRect(x + 27, base - 58 - h - 30, 18, 30);
    } else if (i % 3 === 1) { // stacked plates
      for (let p = 0; p < 5; p += 1) {
        ctx.beginPath();
        ctx.ellipse(x + 36, base - 64 - p * 15, 40 - p * 3, 8, 0, 0, 6.29);
        ctx.fill();
      }
    } else { // jar with a lid
      roundRect(ctx, x, base - 58 - h, 72, h, 10); ctx.fill();
      ctx.fillRect(x + 10, base - 58 - h - 14, 52, 14);
    }
  });
  // Near shelf: hanging pans and ladles on a rail.
  ctx.strokeStyle = near;
  ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(0, 150); ctx.lineTo(VIEW_W, 150); ctx.stroke();
  for (let i = 0; i < 9; i += 1) {
    const x = 90 + i * 142;
    if (x > 300 && x < 980) continue; // keep the racing line clear
    ctx.strokeStyle = near;
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(x, 150); ctx.lineTo(x, 186); ctx.stroke();
    ctx.fillStyle = near;
    ctx.beginPath(); ctx.arc(x, 222, 37, 0, 6.29); ctx.fill();
    ctx.fillStyle = theme.dark ? 'rgba(165,243,252,0.25)' : 'rgba(255,255,255,0.45)';
    ctx.beginPath(); ctx.arc(x - 10, 210, 20, 0, 6.29); ctx.fill();
  }
  // String lights sagging across the top of the frame.
  for (let strand = 0; strand < 2; strand += 1) {
    const y0 = 26 + strand * 44;
    ctx.strokeStyle = theme.dark ? 'rgba(165,243,252,0.5)' : 'rgba(120,80,40,0.45)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (let x = 0; x <= VIEW_W; x += 32) {
      const y = y0 + Math.sin((x / VIEW_W) * Math.PI * 3 + strand) * 16 + 16;
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    const bulbCols = ['#facc15', '#f472b6', '#22d3ee', '#fb923c', '#a3e635'];
    for (let i = 0; i < 26; i += 1) {
      const x = 24 + i * 49;
      const y = y0 + Math.sin((x / VIEW_W) * Math.PI * 3 + strand) * 16 + 24;
      ctx.fillStyle = bulbCols[(i + strand * 2) % bulbCols.length];
      ctx.globalAlpha = theme.dark ? 0.95 : 0.8;
      ctx.beginPath(); ctx.arc(x, y, theme.dark ? 5.5 : 4.5, 0, 6.29); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  // Compact menu-board sign, top-left, clear of the HUD.
  ctx.fillStyle = theme.dark ? '#0f172a' : '#fff7ed';
  roundRect(ctx, 22, 20, 226, 88, 13); ctx.fill();
  ctx.strokeStyle = theme.dark ? '#22d3ee' : '#dc2626';
  ctx.lineWidth = 5; ctx.stroke();
  ctx.fillStyle = theme.dark ? '#f0abfc' : '#dc2626';
  ctx.font = '900 35px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('GRIDDLE GP', 135, 62);
  ctx.font = '700 17.5px system-ui, sans-serif';
  ctx.fillStyle = theme.dark ? '#a5f3fc' : '#92400e';
  ctx.fillText(race.track.def.name.toUpperCase(), 135, 90);
}

function quad(ctx, x1, y1, x2, y2, x3, y3, x4, y4, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
  ctx.closePath(); ctx.fill();
}

function drawRoad(ctx, race, proj) {
  const theme = race.track.def.theme;
  const pts = proj.points;
  const L = race.track.length;
  for (let i = pts.length - 2; i >= 0; i -= 1) {
    const far = pts[i + 1];
    const near = pts[i];
    const band = Math.floor(near.s / 9) % 2 === 0;
    // Ground strip (countertop / diner floor / freezer shelf).
    ctx.fillStyle = band ? theme.ground : shade(theme.ground, theme.dark ? 7 : -6);
    ctx.fillRect(0, far.y, VIEW_W, near.y - far.y + 1.5);
    const farC = VIEW_W / 2 + (far.offset - proj.camD) * far.scale;
    const nearC = VIEW_W / 2 + (near.offset - proj.camD) * near.scale;
    const farHalf = ROAD_HALF * far.scale;
    const nearHalf = ROAD_HALF * near.scale;
    const farEdge = (ROAD_HALF + 1.15) * far.scale;
    const nearEdge = (ROAD_HALF + 1.15) * near.scale;
    // Ground texture: countertop tiles / diner checkerboard / freezer
    // frost slabs marching past on both shoulders, so speed is visible
    // even where the road runs straight.
    const tileCols = theme.prop === 'neon'
      ? ['rgba(34,211,238,0.14)', 'rgba(232,121,249,0.12)']
      : theme.prop === 'freezer'
        ? ['rgba(255,255,255,0.55)', 'rgba(125,211,252,0.35)']
        : ['rgba(220,38,38,0.24)', 'rgba(255,255,255,0.55)'];
    for (const sideSign of [-1, 1]) {
      const bands = [[8.6, 14.5], [14.5, 21.5], [21.5, 30]];
      bands.forEach(([d0, d1], bi) => {
        if ((band ? 1 : 0) === bi % 2) return;
        ctx.fillStyle = tileCols[bi % 2];
        ctx.beginPath();
        ctx.moveTo(farC + sideSign * d0 * far.scale, far.y);
        ctx.lineTo(farC + sideSign * d1 * far.scale, far.y);
        ctx.lineTo(nearC + sideSign * d1 * near.scale, near.y);
        ctx.lineTo(nearC + sideSign * d0 * near.scale, near.y);
        ctx.closePath(); ctx.fill();
      });
    }
    // Rumble edges, then road surface.
    quad(ctx, farC - farEdge, far.y, farC + farEdge, far.y, nearC + nearEdge, near.y, nearC - nearEdge, near.y,
      band ? theme.edgeA : theme.edgeB);
    quad(ctx, farC - farHalf, far.y, farC + farHalf, far.y, nearC + nearHalf, near.y, nearC - nearHalf, near.y,
      band ? theme.roadA : theme.roadB);
    // Baked-in tyre marks along the racing line + a bright centre seam.
    for (const laneD of [-2.3, 2.3]) {
      const fx = farC + laneD * far.scale;
      const nx = nearC + laneD * near.scale;
      const fw = Math.max(1, 0.55 * far.scale);
      const nw = Math.max(1.6, 0.55 * near.scale);
      quad(ctx, fx - fw, far.y, fx + fw, far.y, nx + nw, near.y, nx - nw, near.y,
        'rgba(0,0,0,0.16)');
    }
    // Lane dashes.
    if (band) {
      for (const laneD of [-ROAD_HALF / 2, ROAD_HALF / 2]) {
        const fx = farC + laneD * far.scale;
        const nx = nearC + laneD * near.scale;
        const fw = Math.max(1, 0.16 * far.scale);
        const nw = Math.max(1.4, 0.16 * near.scale);
        quad(ctx, fx - fw, far.y, fx + fw, far.y, nx + nw, near.y, nx - nw, near.y,
          theme.dark ? 'rgba(165,243,252,0.75)' : 'rgba(250,250,249,0.8)');
      }
    }
    // Bacon boost pads: sizzling red strips with fat marbling.
    for (const pad of race.pads) {
      const rel = relDist(race, proj.camS, pad.s);
      if (rel > near.dist && rel <= far.dist + 3) {
        const p = projectAt(proj, rel, pad.d);
        const w = pad.width * p.scale;
        const h = Math.max(3, 2.6 * p.scale * 0.32);
        ctx.fillStyle = '#b91c1c';
        roundRect(ctx, p.x - w / 2, p.y - h, w, h, h / 2); ctx.fill();
        ctx.strokeStyle = '#fecaca';
        ctx.lineWidth = Math.max(1.5, p.scale * 0.14);
        ctx.beginPath();
        for (let k = 0; k <= 8; k += 1) {
          const x = p.x - w / 2 + (w * k) / 8;
          const y = p.y - h / 2 + Math.sin(k * 1.7) * h * 0.22;
          if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.fillStyle = '#fde68a';
        ctx.font = `900 ${Math.max(9, p.scale * 0.85)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText('»»', p.x, p.y - h - 2);
      }
    }
    // Checkered start/finish line at s = 0.
    const startRel = relDist(race, proj.camS, 0);
    if (startRel > near.dist && startRel <= far.dist + 3 && startRel > 1) {
      const p = projectAt(proj, startRel, 0);
      const w = ROAD_HALF * 2 * p.scale;
      const cell = w / 10;
      const h = Math.max(4, p.scale * 1.1);
      for (let c = 0; c < 10; c += 1) {
        for (let r = 0; r < 2; r += 1) {
          ctx.fillStyle = (c + r) % 2 ? '#111827' : '#fafaf9';
          ctx.fillRect(p.x - w / 2 + c * cell, p.y - h + r * (h / 2), cell + 0.5, h / 2 + 0.5);
        }
      }
    }
    void L;
  }
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const clamp = (v) => Math.max(0, Math.min(255, v));
  const r = clamp((n >> 16) + amt);
  const g = clamp(((n >> 8) & 255) + amt);
  const b = clamp((n & 255) + amt);
  return `rgb(${r},${g},${b})`;
}

const PROP_WORDS = {
  cereal: ['OATZ!', 'CRUNCH', 'MUESLI', 'FLAKES', 'GRANOLA', 'TOAST-Os'],
  neon: ['EAT', 'OPEN', 'PIE', 'SHAKES', 'JUKEBOX', 'DINER'],
  freezer: ['PEAS', 'PIZZA', 'ICE', 'BERRIES', 'WAFFLES', 'FROST'],
};
const PROP_COLORS = ['#dc2626', '#f59e0b', '#0891b2', '#65a30d', '#db2777', '#7c3aed'];

// Roadside diner props, each instantly readable at thumbnail size:
// ketchup bottle, giant fork, plate stack, menu board, crowd
// grandstand and checkered flag poles cycle with the theme boxes so
// both shoulders are always busy.
function drawDinerProp(ctx, kind, p, w, h, color, idx, time) {
  const u = p.scale;
  ctx.textAlign = 'center';
  if (kind === 1) { // ketchup bottle
    ctx.fillStyle = '#dc2626';
    roundRect(ctx, p.x - w * 0.3, p.y - h * 0.72, w * 0.6, h * 0.72, w * 0.16); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(p.x - w * 0.3, p.y - h * 0.72);
    ctx.lineTo(p.x - w * 0.1, p.y - h * 0.92);
    ctx.lineTo(p.x + w * 0.1, p.y - h * 0.92);
    ctx.lineTo(p.x + w * 0.3, p.y - h * 0.72);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(p.x - w * 0.09, p.y - h * 1.04, w * 0.18, h * 0.13);
    ctx.fillStyle = '#fff7ed';
    roundRect(ctx, p.x - w * 0.24, p.y - h * 0.56, w * 0.48, h * 0.3, 4); ctx.fill();
    ctx.fillStyle = '#dc2626';
    ctx.font = `900 ${Math.max(8, w * 0.17)}px system-ui, sans-serif`;
    ctx.fillText('KETCHUP', p.x, p.y - h * 0.36);
  } else if (kind === 2) { // giant fork
    ctx.fillStyle = '#cbd5e1';
    roundRect(ctx, p.x - w * 0.09, p.y - h * 0.55, w * 0.18, h * 0.55, w * 0.08); ctx.fill();
    for (let t = 0; t < 4; t += 1) {
      const x = p.x - w * 0.3 + t * w * 0.2;
      roundRect(ctx, x - w * 0.055, p.y - h * 1.02, w * 0.11, h * 0.34, w * 0.05); ctx.fill();
    }
    ctx.fillRect(p.x - w * 0.34, p.y - h * 0.74, w * 0.68, h * 0.12);
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.fillRect(p.x - w * 0.045, p.y - h * 0.52, w * 0.05, h * 0.48);
  } else if (kind === 3) { // stack of plates with a cloche on top
    for (let i = 0; i < 6; i += 1) {
      const py = p.y - i * h * 0.115;
      const pw = w * (0.54 - i * 0.028);
      // Solid plate body with a coloured rim stripe — no hollow rings.
      ctx.fillStyle = i % 2 ? '#cbd5e1' : '#f8fafc';
      ctx.fillRect(p.x - pw, py - h * 0.085, pw * 2, h * 0.085);
      ctx.beginPath();
      ctx.ellipse(p.x, py, pw, Math.max(2.5, u * 0.26), 0, 0, Math.PI);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.fillRect(p.x - pw, py - h * 0.085, pw * 2, Math.max(1.6, h * 0.022));
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(p.x, py - h * 0.085, pw, Math.max(2, u * 0.22), 0, 0, 6.29);
      ctx.fill();
    }
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath(); ctx.arc(p.x, p.y - h * 0.78, w * 0.34, Math.PI, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#facc15';
    ctx.beginPath(); ctx.arc(p.x, p.y - h * 0.78 - w * 0.34, Math.max(3, u * 0.28), 0, 6.29); ctx.fill();
  } else if (kind === 4) { // menu board on legs
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = Math.max(2.5, u * 0.3);
    ctx.beginPath();
    ctx.moveTo(p.x - w * 0.34, p.y); ctx.lineTo(p.x - w * 0.2, p.y - h * 0.42);
    ctx.moveTo(p.x + w * 0.34, p.y); ctx.lineTo(p.x + w * 0.2, p.y - h * 0.42);
    ctx.stroke();
    ctx.fillStyle = '#1c1917';
    roundRect(ctx, p.x - w * 0.52, p.y - h * 1.02, w * 1.04, h * 0.66, 7); ctx.fill();
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = Math.max(2, u * 0.18);
    ctx.stroke();
    ctx.fillStyle = '#fde68a';
    ctx.font = `900 ${Math.max(9, w * 0.24)}px system-ui, sans-serif`;
    ctx.fillText('MENU', p.x, p.y - h * 0.8);
    ctx.strokeStyle = 'rgba(254,243,199,0.85)';
    ctx.lineWidth = Math.max(1.4, u * 0.11);
    for (let r = 0; r < 3; r += 1) {
      const y = p.y - h * (0.66 - r * 0.13);
      ctx.beginPath();
      ctx.moveTo(p.x - w * 0.38, y);
      ctx.lineTo(p.x + w * (0.38 - ((idx + r) % 3) * 0.14), y);
      ctx.stroke();
    }
  } else if (kind === 5) { // grandstand: tiered crowd of bobbing heads
    for (let row = 0; row < 3; row += 1) {
      const y = p.y - row * h * 0.26;
      const rw = w * (1.25 - row * 0.14);
      ctx.fillStyle = row % 2 ? '#475569' : '#64748b';
      ctx.fillRect(p.x - rw / 2, y - h * 0.2, rw, h * 0.2);
      for (let i = 0; i < 7; i += 1) {
        const hx = p.x - rw / 2 + (rw * (i + 0.5)) / 7;
        const bob = Math.sin(time * 6 + idx * 2 + i * 1.3 + row) * u * 0.16;
        ctx.fillStyle = PROP_COLORS[(idx + i + row * 3) % PROP_COLORS.length];
        ctx.beginPath(); ctx.arc(hx, y - h * 0.26 + bob, Math.max(2.6, u * 0.34), 0, 6.29); ctx.fill();
      }
    }
    ctx.fillStyle = color;
    ctx.font = `900 ${Math.max(8, w * 0.2)}px system-ui, sans-serif`;
    ctx.fillText('GO! GO!', p.x, p.y - h * 0.92);
  } else if (kind === 6) { // checkered flag pole, flag snapping
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = Math.max(2.5, u * 0.26);
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, p.y - h * 1.12); ctx.stroke();
    const fw = w * 0.95;
    const fh = h * 0.42;
    const wave = Math.sin(time * 7 + idx) * u * 0.22;
    const dir = idx % 2 ? 1 : -1;
    for (let c = 0; c < 4; c += 1) {
      for (let r = 0; r < 3; r += 1) {
        ctx.fillStyle = (c + r) % 2 ? '#111827' : '#fafaf9';
        const x = p.x + dir * (c * fw) / 4;
        const y = p.y - h * 1.12 + (r * fh) / 3 + wave * (c / 4);
        ctx.fillRect(dir > 0 ? x : x - fw / 4, y, fw / 4 + 0.5, fh / 3 + 0.5);
      }
    }
  }
}

function drawProps(ctx, race, proj, time) {
  const theme = race.track.def.theme;
  const words = PROP_WORDS[theme.prop];
  const spacing = 17;
  const first = Math.floor(proj.camS / spacing) * spacing;
  const items = [];
  for (let s = first; s < proj.camS + DRAW_DIST; s += spacing) {
    const idx = Math.round(s / spacing);
    items.push({ s, d: -(13.5 + ((idx * 7) % 4)), idx });
    items.push({ s: s + spacing / 2, d: 13.5 + ((idx * 3) % 4), idx: idx + 40 });
  }
  items.sort((a, b) => b.s - a.s);
  for (const item of items) {
    const rel = item.s - proj.camS;
    if (rel < 14 || rel > DRAW_DIST) continue;
    const p = projectAt(proj, rel, item.d);
    const w = 4.5 * p.scale;
    const h = 8.4 * p.scale;
    if (w < 4) continue;
    const color = PROP_COLORS[Math.abs(item.idx) % PROP_COLORS.length];
    ctx.fillStyle = 'rgba(0,0,0,0.26)';
    ctx.beginPath(); ctx.ellipse(p.x, p.y, w * 0.68, Math.max(2, p.scale * 0.55), 0, 0, 6.29); ctx.fill();
    const kind = Math.abs(item.idx) % 7;
    if (kind !== 0) {
      drawDinerProp(ctx, kind, p, w, h, color, item.idx, time);
    } else if (theme.prop === 'neon') {
      // Glowing sign board on a pole.
      ctx.fillStyle = '#1f2937';
      ctx.fillRect(p.x - p.scale * 0.22, p.y - h * 0.62, p.scale * 0.44, h * 0.62);
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = Math.min(26, p.scale * 1.1);
      ctx.fillStyle = '#0b1120';
      roundRect(ctx, p.x - w / 2, p.y - h, w, h * 0.46, 8); ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1.6, p.scale * 0.16);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.font = `900 ${Math.max(8, w * 0.24)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(words[Math.abs(item.idx) % words.length], p.x, p.y - h * 0.7);
      ctx.restore();
    } else if (theme.prop === 'freezer') {
      // Frosty shelf block with a frozen-goods label + icicles.
      ctx.fillStyle = '#e0f2fe';
      roundRect(ctx, p.x - w / 2, p.y - h, w, h, 6); ctx.fill();
      ctx.fillStyle = color;
      ctx.fillRect(p.x - w / 2, p.y - h, w, h * 0.34);
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${Math.max(8, w * 0.22)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(words[Math.abs(item.idx) % words.length], p.x, p.y - h * 0.78);
      ctx.fillStyle = 'rgba(125,211,252,0.9)';
      for (let k = 0; k < 5; k += 1) {
        const x = p.x - w / 2 + (w * (k + 0.5)) / 5;
        ctx.beginPath();
        ctx.moveTo(x - w * 0.06, p.y - h * 0.64);
        ctx.lineTo(x + w * 0.06, p.y - h * 0.64);
        ctx.lineTo(x, p.y - h * 0.64 + h * (0.12 + (k % 3) * 0.05));
        ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath(); ctx.ellipse(p.x, p.y - h - 2, w * 0.55, Math.max(2, p.scale * 0.55), 0, 0, 6.29); ctx.fill();
    } else {
      // Cereal box: bold colour, mascot circle, shouty word.
      ctx.fillStyle = color;
      roundRect(ctx, p.x - w / 2, p.y - h, w, h, 5); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.beginPath(); ctx.arc(p.x, p.y - h * 0.58, w * 0.3, 0, 6.29); ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(p.x - w * 0.1, p.y - h * 0.62, w * 0.045, 0, 6.29); ctx.fill();
      ctx.beginPath(); ctx.arc(p.x + w * 0.1, p.y - h * 0.62, w * 0.045, 0, 6.29); ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1.4, w * 0.035);
      ctx.beginPath(); ctx.arc(p.x, p.y - h * 0.54, w * 0.13, 0.25, Math.PI - 0.25); ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${Math.max(8, w * 0.2)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(words[Math.abs(item.idx) % words.length], p.x, p.y - h * 0.16);
      void time;
    }
  }
}

// Bunting + string lights strung across the road every ~52 units:
// the frame always has something overhead, and passing under a strand
// is a free speed cue.
function drawOverhead(ctx, race, proj, time) {
  const theme = race.track.def.theme;
  const spacing = 52;
  const first = Math.floor(proj.camS / spacing) * spacing;
  for (let s = first + spacing; s < proj.camS + DRAW_DIST; s += spacing) {
    const rel = s - proj.camS;
    if (rel < 15) continue;
    const left = projectAt(proj, rel, -(ROAD_HALF + 3.4));
    const right = projectAt(proj, rel, ROAD_HALF + 3.4);
    const u = left.scale;
    const topY = left.y - 10.5 * u;
    ctx.strokeStyle = theme.dark ? 'rgba(165,243,252,0.65)' : 'rgba(120,80,40,0.6)';
    ctx.lineWidth = Math.max(1.4, u * 0.1);
    ctx.beginPath();
    for (let i = 0; i <= 16; i += 1) {
      const f = i / 16;
      const x = left.x + (right.x - left.x) * f;
      const y = topY + Math.sin(f * Math.PI) * 1.7 * u;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    const cols = ['#dc2626', '#f59e0b', '#22d3ee', '#e879f9', '#65a30d', '#facc15'];
    for (let i = 1; i < 12; i += 1) {
      const f = i / 12;
      const x = left.x + (right.x - left.x) * f;
      const y = topY + Math.sin(f * Math.PI) * 1.7 * u;
      if (i % 2 === 0) { // pennant flag
        ctx.fillStyle = cols[(i + Math.round(s / spacing)) % cols.length];
        ctx.beginPath();
        ctx.moveTo(x - 0.55 * u, y);
        ctx.lineTo(x + 0.55 * u, y);
        ctx.lineTo(x + Math.sin(time * 6 + i) * 0.14 * u, y + 1.25 * u);
        ctx.closePath(); ctx.fill();
      } else { // glowing bulb
        ctx.fillStyle = theme.dark ? '#fde68a' : cols[i % cols.length];
        ctx.beginPath(); ctx.arc(x, y + 0.42 * u, Math.max(2, 0.3 * u), 0, 6.29); ctx.fill();
      }
    }
  }
}

function drawArch(ctx, race, proj) {
  const rel = relDist(race, proj.camS, 0);
  if (rel < 3 || rel > DRAW_DIST) return;
  const left = projectAt(proj, rel, -(ROAD_HALF + 1.6));
  const right = projectAt(proj, rel, ROAD_HALF + 1.6);
  const scale = left.scale;
  const postW = Math.max(3, 0.85 * scale);
  const bannerH = Math.max(10, 2.5 * scale);
  const topY = left.y - 9.5 * scale;
  for (const post of [left, right]) {
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(post.x - postW / 2, topY, postW, post.y - topY);
    ctx.fillStyle = '#facc15';
    for (let i = 0; i < 5; i += 1) {
      ctx.fillRect(post.x - postW / 2, topY + ((post.y - topY) * i) / 5, postW, Math.max(2, scale * 0.4));
    }
  }
  // Checkered banner with the race name.
  const bw = right.x - left.x + postW;
  const bx = left.x - postW / 2;
  const cells = 14;
  const cellW = bw / cells;
  for (let c = 0; c < cells; c += 1) {
    for (let r = 0; r < 2; r += 1) {
      ctx.fillStyle = (c + r) % 2 ? '#111827' : '#fafaf9';
      ctx.fillRect(bx + c * cellW, topY + (r * bannerH) / 2, cellW + 0.5, bannerH / 2 + 0.5);
    }
  }
  ctx.fillStyle = '#dc2626';
  const plateW = Math.min(bw * 0.62, Math.max(90, scale * 13));
  roundRect(ctx, VIEW_W / 2 - plateW / 2 + (left.x + right.x) / 2 - VIEW_W / 2, topY + bannerH * 0.16, plateW, bannerH * 0.68, 8);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 ${Math.max(10, bannerH * 0.44)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('★ GRIDDLE GP ★', (left.x + right.x) / 2, topY + bannerH * 0.66);
}

function drawFoodTop(ctx, food, w, look, time, seedPhase) {
  const bob = Math.sin(time * 9 + seedPhase) * w * 0.012;
  ctx.save();
  ctx.translate(look * w * 0.05, bob);
  if (food === 'butter') {
    ctx.fillStyle = '#fde047';
    roundRect(ctx, -w * 0.26, -w * 0.62, w * 0.52, w * 0.4, w * 0.07); ctx.fill();
    ctx.fillStyle = '#fef9c3';
    roundRect(ctx, -w * 0.26, -w * 0.62, w * 0.52, w * 0.13, w * 0.06); ctx.fill();
    ctx.fillStyle = '#facc15';
    ctx.beginPath(); ctx.ellipse(w * 0.3, -w * 0.3, w * 0.07, w * 0.13, 0.4, 0, 6.29); ctx.fill();
  } else if (food === 'taco') {
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath(); ctx.arc(0, -w * 0.24, w * 0.34, Math.PI, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#65a30d';
    for (let i = 0; i < 6; i += 1) {
      const x = -w * 0.28 + i * w * 0.11;
      ctx.beginPath(); ctx.arc(x, -w * 0.56 + Math.abs(i - 2.5) * w * 0.045, w * 0.075, 0, 6.29); ctx.fill();
    }
    ctx.fillStyle = '#dc2626';
    for (let i = 0; i < 4; i += 1) {
      ctx.beginPath(); ctx.arc(-w * 0.2 + i * w * 0.13, -w * 0.5 + (i % 2) * w * 0.05, w * 0.045, 0, 6.29); ctx.fill();
    }
  } else if (food === 'cup') {
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = w * 0.07;
    ctx.beginPath(); ctx.arc(w * 0.34, -w * 0.42, w * 0.13, -1.2, 1.2); ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(-w * 0.3, -w * 0.66); ctx.lineTo(w * 0.3, -w * 0.66);
    ctx.lineTo(w * 0.22, -w * 0.24); ctx.lineTo(-w * 0.22, -w * 0.24);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#451a03';
    ctx.beginPath(); ctx.ellipse(0, -w * 0.66, w * 0.3, w * 0.07, 0, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#d6a05a';
    ctx.beginPath(); ctx.ellipse(-w * 0.06, -w * 0.67, w * 0.13, w * 0.035, 0, 0, 6.29); ctx.fill();
    ctx.strokeStyle = 'rgba(148,163,184,0.8)';
    ctx.lineWidth = w * 0.025;
    for (const dx of [-0.12, 0.08]) {
      ctx.beginPath();
      ctx.moveTo(dx * w, -w * 0.76);
      ctx.quadraticCurveTo((dx + 0.07) * w, -w * 0.88, dx * w, -w * 0.98);
      ctx.stroke();
    }
  } else if (food === 'pancake') {
    for (let i = 0; i < 3; i += 1) {
      ctx.fillStyle = i % 2 ? '#d97706' : '#f59e0b';
      ctx.beginPath();
      ctx.ellipse(0, -w * (0.3 + i * 0.13), w * (0.34 - i * 0.02), w * 0.1, 0, 0, 6.29);
      ctx.fill();
    }
    ctx.fillStyle = '#92400e';
    ctx.beginPath(); ctx.ellipse(0, -w * 0.58, w * 0.24, w * 0.07, 0, 0, 6.29); ctx.fill();
    ctx.fillRect(-w * 0.2, -w * 0.58, w * 0.07, w * 0.16);
    ctx.fillRect(w * 0.12, -w * 0.58, w * 0.06, w * 0.12);
    ctx.fillStyle = '#fde047';
    roundRect(ctx, -w * 0.09, -w * 0.72, w * 0.18, w * 0.12, w * 0.03); ctx.fill();
  } else if (food === 'bacon') {
    ctx.fillStyle = '#b91c1c';
    ctx.beginPath();
    ctx.moveTo(-w * 0.16, -w * 0.2);
    ctx.quadraticCurveTo(-w * 0.34, -w * 0.5, -w * 0.14, -w * 0.82);
    ctx.lineTo(w * 0.16, -w * 0.86);
    ctx.quadraticCurveTo(w * 0.34, -w * 0.52, w * 0.16, -w * 0.2);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#fecaca';
    ctx.lineWidth = w * 0.07;
    ctx.beginPath();
    ctx.moveTo(0, -w * 0.24);
    ctx.quadraticCurveTo(-w * 0.14, -w * 0.52, 0, -w * 0.84);
    ctx.stroke();
  } else if (food === 'donut') {
    ctx.fillStyle = '#d97706';
    ctx.beginPath(); ctx.arc(0, -w * 0.48, w * 0.33, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#ec4899';
    ctx.beginPath(); ctx.arc(0, -w * 0.52, w * 0.31, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0, -w * 0.5, w * 0.31, w * 0.12, 0, 0, Math.PI); ctx.fill();
    const sprinkle = ['#facc15', '#22d3ee', '#ffffff', '#65a30d'];
    for (let i = 0; i < 10; i += 1) {
      ctx.fillStyle = sprinkle[i % 4];
      const a = i * 2.4;
      ctx.fillRect(Math.cos(a) * w * 0.2 - w * 0.03, -w * 0.58 + Math.sin(a) * w * 0.13, w * 0.06, w * 0.022);
    }
    ctx.fillStyle = '#fff7ed';
    ctx.beginPath(); ctx.arc(0, -w * 0.48, w * 0.11, 0, 6.29); ctx.fill();
  }
  // Eyes look into the steering; grin widens with speed handled by caller.
  const eyeY = food === 'donut' ? -w * 0.44 : -w * 0.42;
  for (const side of [-1, 1]) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(side * w * 0.11, eyeY, w * 0.062, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#111827';
    ctx.beginPath(); ctx.arc(side * w * 0.11 + look * w * 0.03, eyeY, w * 0.032, 0, 6.29); ctx.fill();
  }
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = Math.max(1.2, w * 0.02);
  ctx.beginPath(); ctx.arc(look * w * 0.03, eyeY + w * 0.05, w * 0.08, 0.3, Math.PI - 0.3); ctx.stroke();
  ctx.restore();
}

export function drawKart(ctx, kart, x, y, w, time) {
  const h = w * 0.62;
  ctx.save();
  ctx.translate(x, y);
  if (kart.spinTime > 0) ctx.rotate(Math.sin(time * 22) * 0.5);
  ctx.rotate(kart.yaw * 0.16);
  // Shadow + skid streaks while drifting.
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath(); ctx.ellipse(0, h * 0.06, w * 0.56, h * 0.16, 0, 0, 6.29); ctx.fill();
  if (kart.drifting) {
    ctx.strokeStyle = 'rgba(17,24,39,0.55)';
    ctx.lineWidth = w * 0.09;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * w * 0.4, 0);
      ctx.quadraticCurveTo(side * w * 0.52, h * 0.5, side * w * 0.62 - kart.driftDir * w * 0.2, h * 1.05);
      ctx.stroke();
    }
  }
  // Boost flames.
  if (kart.boostTime > 0) {
    for (const side of [-1, 1]) {
      const flick = 0.85 + Math.sin(time * 40 + side) * 0.35;
      const grad = ctx.createLinearGradient(0, 0, 0, h * 1.55 * flick);
      grad.addColorStop(0, '#fef08a');
      grad.addColorStop(0.45, '#f97316');
      grad.addColorStop(1, 'rgba(220,38,38,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(side * w * 0.22 - w * 0.12, h * 0.02);
      ctx.lineTo(side * w * 0.22 + w * 0.12, h * 0.02);
      ctx.lineTo(side * w * 0.22, h * 1.55 * flick);
      ctx.closePath(); ctx.fill();
    }
  }
  // Wheels.
  ctx.fillStyle = '#111827';
  for (const side of [-1, 1]) {
    roundRect(ctx, side * w * 0.5 - w * 0.11, -h * 0.42, w * 0.22, h * 0.46, w * 0.07); ctx.fill();
    ctx.fillStyle = '#e5e7eb';
    ctx.beginPath(); ctx.arc(side * w * 0.5, -h * 0.19, w * 0.055, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#111827';
  }
  // Chassis: diner-chrome body with a checker stripe.
  const bodyGrad = ctx.createLinearGradient(0, -h, 0, 0);
  bodyGrad.addColorStop(0, kart.def.body);
  bodyGrad.addColorStop(1, kart.def.trim);
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(-w * 0.52, 0);
  ctx.lineTo(-w * 0.44, -h * 0.52);
  ctx.quadraticCurveTo(0, -h * 0.72, w * 0.44, -h * 0.52);
  ctx.lineTo(w * 0.52, 0);
  ctx.closePath(); ctx.fill();
  ctx.save();
  ctx.clip();
  for (let i = 0; i < 8; i += 1) {
    ctx.fillStyle = i % 2 ? '#111827' : '#fafaf9';
    ctx.fillRect(-w * 0.52 + i * w * 0.13, -h * 0.2, w * 0.13, h * 0.11);
  }
  ctx.restore();
  // Spoiler.
  ctx.fillStyle = kart.def.trim;
  roundRect(ctx, -w * 0.46, -h * 0.78, w * 0.92, h * 0.13, w * 0.04); ctx.fill();
  ctx.fillRect(-w * 0.36, -h * 0.68, w * 0.07, h * 0.2);
  ctx.fillRect(w * 0.29, -h * 0.68, w * 0.07, h * 0.2);
  // Glowing tail lights, chrome exhausts and a number plate so the
  // rear of the kart reads as a vehicle, not a blob, at any size.
  for (const side of [-1, 1]) {
    ctx.fillStyle = kart.boostTime > 0 ? '#fef08a' : '#ef4444';
    ctx.shadowColor = '#ef4444';
    ctx.shadowBlur = w * 0.09;
    roundRect(ctx, side * w * 0.4 - w * 0.09, -h * 0.34, w * 0.18, h * 0.12, w * 0.04); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath(); ctx.ellipse(side * w * 0.22, h * 0.01, w * 0.075, h * 0.07, 0, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#1f2937';
    ctx.beginPath(); ctx.ellipse(side * w * 0.22, h * 0.01, w * 0.045, h * 0.042, 0, 0, 6.29); ctx.fill();
  }
  ctx.fillStyle = '#f8fafc';
  roundRect(ctx, -w * 0.14, -h * 0.36, w * 0.28, h * 0.2, w * 0.03); ctx.fill();
  ctx.fillStyle = '#111827';
  ctx.font = `900 ${w * 0.17}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(String((kart.slot ?? 0) + 1), 0, -h * 0.36 + h * 0.165);
  // Fluttering scarf behind the food driver.
  ctx.strokeStyle = kart.def.trim;
  ctx.lineWidth = w * 0.07;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(w * 0.16, -h * 0.98);
  ctx.quadraticCurveTo(
    w * 0.42, -h * 0.92 + Math.sin(time * 13 + kart.slot) * w * 0.05,
    w * 0.58, -h * 0.78 + Math.sin(time * 17 + kart.slot * 2) * w * 0.07,
  );
  ctx.stroke();
  ctx.lineCap = 'butt';
  drawFoodTop(ctx, kart.def.food, w, kart.steerVis, time, kart.slot * 1.7);
  // Slipstream wind shell: streaks wrapping the kart while the pocket
  // charges, flashing gold when it bursts into boost.
  if ((kart.slipCharge || 0) > 0.04 || (kart.slipFlash || 0) > 0) {
    const charge = kart.slipFlash > 0 ? 1 : kart.slipCharge;
    ctx.strokeStyle = kart.slipFlash > 0
      ? 'rgba(250,204,21,0.5)' : `rgba(165,243,252,${0.22 + charge * 0.4})`;
    ctx.lineWidth = Math.max(1.6, w * 0.026);
    for (let i = 0; i < 4; i += 1) {
      const yy = -h * (0.15 + i * 0.24);
      const sway = Math.sin(time * 18 + i * 1.7) * w * 0.05;
      ctx.beginPath();
      ctx.moveTo(-w * (0.62 + charge * 0.25), yy + sway);
      ctx.quadraticCurveTo(0, yy - h * 0.16, w * (0.62 + charge * 0.25), yy - sway);
      ctx.stroke();
    }
  }
  // Butter shield bubble.
  if (kart.shieldTime > 0) {
    ctx.strokeStyle = 'rgba(253,224,71,0.9)';
    ctx.fillStyle = 'rgba(253,224,71,0.16)';
    ctx.lineWidth = Math.max(2, w * 0.035);
    ctx.beginPath(); ctx.arc(0, -h * 0.55, w * 0.68, 0, 6.29); ctx.fill(); ctx.stroke();
  }
  // Toaster-pop shockwave ring.
  if (kart.popTime > 0) {
    const f = 1 - kart.popTime / 0.45;
    ctx.strokeStyle = `rgba(251,191,36,${0.85 * (1 - f)})`;
    ctx.lineWidth = Math.max(2, w * 0.06 * (1 - f));
    ctx.beginPath(); ctx.ellipse(0, -h * 0.2, w * (0.6 + f * 1.5), h * (0.3 + f * 0.7), 0, 0, 6.29); ctx.stroke();
  }
  // Spin stars.
  if (kart.spinTime > 0) {
    ctx.fillStyle = '#facc15';
    ctx.font = `${Math.max(10, w * 0.2)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    for (let i = 0; i < 3; i += 1) {
      const a = time * 7 + (i * Math.PI * 2) / 3;
      ctx.fillText('★', Math.cos(a) * w * 0.42, -h * 1.12 + Math.sin(a) * w * 0.1);
    }
  }
  ctx.restore();
}

function drawItemCube(ctx, pickup, p, time) {
  const size = Math.max(7, 1.55 * p.scale);
  const bob = Math.sin(time * 3.4 + pickup.spin) * size * 0.16;
  const y = p.y - size * 1.15 + bob;
  ctx.save();
  ctx.translate(p.x, y);
  ctx.shadowColor = '#f59e0b';
  ctx.shadowBlur = Math.min(30, size * 0.7);
  const squish = Math.abs(Math.cos(pickup.spin)) * 0.55 + 0.45;
  ctx.scale(squish, 1);
  const grad = ctx.createLinearGradient(-size, -size, size, size);
  grad.addColorStop(0, '#fde68a');
  grad.addColorStop(0.55, '#f59e0b');
  grad.addColorStop(1, '#dc2626');
  ctx.fillStyle = grad;
  roundRect(ctx, -size / 2, -size / 2, size, size, size * 0.18); ctx.fill();
  ctx.strokeStyle = '#fff7ed';
  ctx.lineWidth = Math.max(1.6, size * 0.06);
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 ${size * 0.62}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('?', 0, size * 0.03);
  ctx.restore();
  ctx.textBaseline = 'alphabetic';
}

// Golden Ticket: a spinning gold pass with a star, halo and light
// beam so the detour reads from half a straight away.
function drawTicket(ctx, ticket, p, time) {
  const size = Math.max(11, 2.1 * p.scale);
  const bob = Math.sin(time * 3 + ticket.spin) * size * 0.14;
  const y = p.y - size * 1.25 + bob;
  // Light beam down to the road.
  const beam = ctx.createLinearGradient(0, y, 0, p.y);
  beam.addColorStop(0, 'rgba(250,204,21,0.5)');
  beam.addColorStop(1, 'rgba(250,204,21,0)');
  ctx.fillStyle = beam;
  ctx.fillRect(p.x - size * 0.32, y, size * 0.64, p.y - y);
  ctx.save();
  ctx.translate(p.x, y);
  ctx.rotate(Math.sin(time * 2.2 + ticket.spin) * 0.16);
  ctx.shadowColor = '#facc15';
  ctx.shadowBlur = Math.min(42, size * 0.9);
  const squish = Math.abs(Math.cos(ticket.spin)) * 0.5 + 0.5;
  ctx.scale(squish, 1);
  const grad = ctx.createLinearGradient(-size, -size * 0.6, size, size * 0.6);
  grad.addColorStop(0, '#fef08a');
  grad.addColorStop(0.5, '#facc15');
  grad.addColorStop(1, '#d97706');
  ctx.fillStyle = grad;
  roundRect(ctx, -size * 0.95, -size * 0.58, size * 1.9, size * 1.16, size * 0.2); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#fff7ed';
  ctx.lineWidth = Math.max(1.8, size * 0.07);
  ctx.stroke();
  // Perforation + star.
  ctx.strokeStyle = 'rgba(146,64,14,0.65)';
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(size * 0.45, -size * 0.58);
  ctx.lineTo(size * 0.45, size * 0.58);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#92400e';
  ctx.font = `900 ${size * 0.85}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('★', -size * 0.22, size * 0.04);
  ctx.restore();
  ctx.textBaseline = 'alphabetic';
}

function drawObjects(ctx, race, proj, time) {
  const player = race.karts[0];
  const camProgress = progressOf(race, player) - CAM_BACK;
  const drawables = [];
  for (const pickup of race.pickups) {
    if (!pickup.active) continue;
    const rel = relDist(race, proj.camS, pickup.s);
    if (rel > 1 && rel < DRAW_DIST) drawables.push({ rel, kind: 'pickup', pickup, d: pickup.d });
  }
  for (const ticket of race.tickets || []) {
    if (!ticket.active) continue;
    const rel = relDist(race, proj.camS, ticket.s);
    if (rel > 1 && rel < DRAW_DIST) drawables.push({ rel, kind: 'ticket', ticket, d: ticket.d });
  }
  for (const hazard of race.hazards) {
    const rel = relDist(race, proj.camS, hazard.s);
    if (rel > 0 && rel < DRAW_DIST) drawables.push({ rel, kind: 'syrup', d: hazard.d });
  }
  for (const projPepper of race.projectiles) {
    const rel = ((projPepper.lap - 1) * race.track.length + projPepper.s) - camProgress;
    if (rel > 0 && rel < DRAW_DIST) drawables.push({ rel, kind: 'pepper', d: projPepper.d });
  }
  for (const kart of race.karts) {
    const rel = progressOf(race, kart) - camProgress;
    if (rel > -2 && rel < DRAW_DIST) drawables.push({ rel, kind: 'kart', kart, d: kart.d });
  }
  drawables.sort((a, b) => b.rel - a.rel);
  // Nameplate declutter, nearest rival first: a label is only drawn
  // if it clears every nearer label already accepted.
  const labelOk = new Set();
  const accepted = [];
  for (const item of [...drawables].sort((a, b) => a.rel - b.rel)) {
    if (item.kind !== 'kart' || item.kart.isPlayer || item.rel <= 3 || item.rel >= 72) continue;
    const p = projectAt(proj, Math.max(0.5, item.rel), item.d);
    if (p.scale <= 7.2) continue;
    const w = Math.max(18, 4.75 * p.scale);
    const box = { x: p.x - 95, y: p.y - w * 1.34, w: 190, h: 30 };
    if (accepted.some((b) => Math.abs(b.x - box.x) < (b.w + box.w) / 2 && Math.abs(b.y - box.y) < 30)) continue;
    accepted.push(box);
    labelOk.add(item.kart);
  }
  for (const item of drawables) {
    const p = projectAt(proj, Math.max(0.5, item.rel), item.d);
    if (item.kind === 'pickup') {
      drawItemCube(ctx, item.pickup, p, time);
    } else if (item.kind === 'ticket') {
      drawTicket(ctx, item.ticket, p, time);
    } else if (item.kind === 'syrup') {
      const w = 3.6 * p.scale;
      ctx.fillStyle = 'rgba(180,83,9,0.88)';
      ctx.beginPath(); ctx.ellipse(p.x, p.y, w / 2, Math.max(2, w * 0.13), 0, 0, 6.29); ctx.fill();
      ctx.fillStyle = 'rgba(253,224,71,0.75)';
      ctx.beginPath(); ctx.ellipse(p.x - w * 0.14, p.y - w * 0.03, w * 0.2, Math.max(1.2, w * 0.045), -0.2, 0, 6.29); ctx.fill();
    } else if (item.kind === 'pepper') {
      const size = Math.max(9, 1.3 * p.scale);
      ctx.save();
      ctx.translate(p.x, p.y - size * 0.9);
      ctx.shadowColor = '#dc2626';
      ctx.shadowBlur = 16;
      ctx.font = `${size * 1.5}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText('🫑', 0, 0);
      ctx.restore();
      // Reticle ring on the pepper so the lock-on reads instantly.
      ctx.strokeStyle = 'rgba(220,38,38,0.9)';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(p.x, p.y - size * 1.05, size * 0.85, time * 5, time * 5 + 4.4); ctx.stroke();
    } else if (item.kind === 'kart') {
      const w = Math.max(18, 4.75 * p.scale);
      // FEAST MODE halo: pulsing gold ring + rainbow underglow.
      if (item.kart.feastTime > 0) {
        const pulse = 1 + Math.sin(time * 9) * 0.08;
        ctx.save();
        ctx.globalAlpha = 0.85;
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = Math.max(3, w * 0.045);
        ctx.shadowColor = '#f59e0b';
        ctx.shadowBlur = 26;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y - w * 0.42, w * 0.72 * pulse, w * 0.52 * pulse, 0, 0, 6.29);
        ctx.stroke();
        ctx.restore();
      }
      drawKart(ctx, item.kart, p.x, p.y, w, time);
      if (labelOk.has(item.kart)) {
        const label = `${item.kart.position} · ${item.kart.def.name}`;
        ctx.font = `800 ${Math.min(21, Math.max(12, p.scale * 0.8))}px system-ui, sans-serif`;
        const tw = ctx.measureText(label).width + 18;
        const lh = Math.min(28, Math.max(19, p.scale * 1.18));
        ctx.fillStyle = 'rgba(17,24,39,0.78)';
        roundRect(ctx, p.x - tw / 2, p.y - w * 1.34, tw, lh, 8); ctx.fill();
        ctx.strokeStyle = item.kart.def.body;
        ctx.lineWidth = 2.2; ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.fillText(label, p.x, p.y - w * 1.34 + lh * 0.74);
      }
    }
  }
}

// Drift sparks, boost flamelets and finish confetti. Spawned from kart
// state each frame; positions are screen-space around the player kart
// (rivals get a lighter treatment via the same call with their scale).
export function spawnParticles(particles, race, proj, dt) {
  const player = race.karts[0];
  const p = projectAt(proj, CAM_BACK, player.d);
  const w = 4.75 * p.scale;
  if (player.drifting && player.driftTier >= 0) {
    const tier = Math.max(1, player.driftTier);
    const count = Math.round(dt * 210 * tier);
    for (let i = 0; i < count; i += 1) {
      const side = rand(particles) < 0.5 ? -1 : 1;
      particles.list.push({
        x: p.x + side * w * 0.42, y: p.y - w * 0.05,
        vx: side * (70 + rand(particles) * 240) - player.driftDir * 110,
        vy: -(50 + rand(particles) * 190),
        life: 0.42 + rand(particles) * 0.34, maxLife: 0.76,
        size: 2.6 + rand(particles) * 4.6 * tier,
        color: DRIFT_TIERS[tier].color, gravity: 520,
      });
    }
    // Tyre smoke billowing off both rear wheels.
    for (let i = 0; i < Math.round(dt * 55); i += 1) {
      const side = rand(particles) < 0.5 ? -1 : 1;
      particles.list.push({
        x: p.x + side * w * 0.46, y: p.y - w * 0.02,
        vx: side * (26 + rand(particles) * 70) - player.driftDir * 60,
        vy: 40 + rand(particles) * 90,
        life: 0.55 + rand(particles) * 0.4, maxLife: 0.95,
        size: 7 + rand(particles) * 13,
        color: 'rgba(226,232,240,0.55)', gravity: -70,
      });
    }
  }
  if (player.feastTime > 0) {
    // Rainbow feast trail streaming off both rear wheels.
    const rainbow = ['#ef4444', '#f59e0b', '#facc15', '#65a30d', '#22d3ee', '#e879f9'];
    for (let i = 0; i < Math.round(dt * 160); i += 1) {
      const side = rand(particles) < 0.5 ? -1 : 1;
      particles.list.push({
        x: p.x + side * w * 0.4, y: p.y - w * 0.04,
        vx: side * (30 + rand(particles) * 90), vy: 150 + rand(particles) * 220,
        life: 0.5 + rand(particles) * 0.35, maxLife: 0.85,
        size: 4 + rand(particles) * 8,
        color: rainbow[Math.floor(rand(particles) * rainbow.length)], gravity: -40,
      });
    }
  }
  if (player.boostTime > 0) {
    for (let i = 0; i < Math.round(dt * 70); i += 1) {
      particles.list.push({
        x: p.x + (rand(particles) - 0.5) * w * 0.55, y: p.y + w * 0.1,
        vx: (rand(particles) - 0.5) * 70, vy: 190 + rand(particles) * 190,
        life: 0.3, maxLife: 0.3, size: 3 + rand(particles) * 6,
        color: rand(particles) < 0.5 ? '#f97316' : '#facc15', gravity: -160,
      });
    }
  }
  if (particles.list.length > 650) particles.list.splice(0, particles.list.length - 650);
}

export function burstConfetti(particles) {
  const colors = ['#dc2626', '#f59e0b', '#22d3ee', '#e879f9', '#65a30d', '#facc15'];
  for (let i = 0; i < 190; i += 1) {
    particles.list.push({
      x: rand(particles) * VIEW_W, y: -20 - rand(particles) * 220,
      vx: (rand(particles) - 0.5) * 130, vy: 90 + rand(particles) * 170,
      life: 2.6 + rand(particles), maxLife: 3.6,
      size: 4 + rand(particles) * 6,
      color: colors[i % colors.length], gravity: 130, rect: true,
    });
  }
}

function drawParticles(ctx, particles, dt) {
  particles.list = particles.list.filter((pt) => (pt.life -= dt) > 0);
  for (const pt of particles.list) {
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vy += (pt.gravity || 0) * dt;
    ctx.globalAlpha = Math.max(0, Math.min(1, pt.life / (pt.maxLife * 0.7)));
    ctx.fillStyle = pt.color;
    if (pt.rect) ctx.fillRect(pt.x, pt.y, pt.size, pt.size * 0.55);
    else { ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, 6.29); ctx.fill(); }
  }
  ctx.globalAlpha = 1;
}

function ordinal(n) {
  return ['1st', '2nd', '3rd', '4th', '5th', '6th'][n - 1] || `${n}th`;
}

export function formatTime(seconds) {
  if (seconds === null || seconds === undefined) return '--:--.-';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

function drawMinimap(ctx, race) {
  const track = race.track;
  const boxX = 20;
  const boxY = VIEW_H - 152;
  const boxW = 152;
  const boxH = 132;
  ctx.fillStyle = 'rgba(17,24,39,0.62)';
  roundRect(ctx, boxX, boxY, boxW, boxH, 16); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 2; ctx.stroke();
  let minX = 1e9; let maxX = -1e9; let minZ = 1e9; let maxZ = -1e9;
  for (const s of track.samples) {
    minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x);
    minZ = Math.min(minZ, s.z); maxZ = Math.max(maxZ, s.z);
  }
  const scale = Math.min((boxW - 30) / (maxX - minX), (boxH - 30) / (maxZ - minZ));
  const mapX = (x) => boxX + boxW / 2 + (x - (minX + maxX) / 2) * scale;
  const mapY = (z) => boxY + boxH / 2 + (z - (minZ + maxZ) / 2) * scale;
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  track.samples.forEach((s, i) => {
    if (i % 6 !== 0) return;
    if (i === 0) ctx.moveTo(mapX(s.x), mapY(s.z));
    else ctx.lineTo(mapX(s.x), mapY(s.z));
  });
  ctx.closePath(); ctx.stroke();
  const start = track.samples[0];
  ctx.fillStyle = '#facc15';
  ctx.fillRect(mapX(start.x) - 5, mapY(start.z) - 5, 10, 10);
  for (const kart of race.karts) {
    const p = sampleAt(track, kart.s);
    ctx.fillStyle = kart.isPlayer ? '#ffffff' : kart.def.body;
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(mapX(p.x + p.nx * kart.d), mapY(p.z + p.nz * kart.d), kart.isPlayer ? 7 : 5.5, 0, 6.29);
    ctx.fill(); ctx.stroke();
  }
}

// Hand-drawn item icons: emoji render as dark silhouettes in some
// browsers, and the HUD must read at thumbnail size in every shot.
function drawItemIcon(ctx, id, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  const s = size / 2;
  if (id === 'jet') {
    const grad = ctx.createLinearGradient(0, s, 0, -s);
    grad.addColorStop(0, '#dc2626');
    grad.addColorStop(0.6, '#f97316');
    grad.addColorStop(1, '#facc15');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, -s);
    ctx.quadraticCurveTo(s * 0.95, -s * 0.1, s * 0.55, s * 0.62);
    ctx.quadraticCurveTo(s * 0.3, s, 0, s);
    ctx.quadraticCurveTo(-s * 0.75, s, -s * 0.6, s * 0.3);
    ctx.quadraticCurveTo(-s * 0.5, -s * 0.25, 0, -s);
    ctx.fill();
    ctx.fillStyle = '#fef08a';
    ctx.beginPath(); ctx.ellipse(0, s * 0.45, s * 0.3, s * 0.45, 0, 0, 6.29); ctx.fill();
  } else if (id === 'syrup') {
    ctx.fillStyle = '#d97706';
    ctx.beginPath();
    ctx.moveTo(0, -s);
    ctx.quadraticCurveTo(s * 0.85, s * 0.15, s * 0.7, s * 0.55);
    ctx.quadraticCurveTo(s * 0.55, s, 0, s);
    ctx.quadraticCurveTo(-s * 0.55, s, -s * 0.7, s * 0.55);
    ctx.quadraticCurveTo(-s * 0.85, s * 0.15, 0, -s);
    ctx.fill();
    ctx.fillStyle = 'rgba(254,240,138,0.9)';
    ctx.beginPath(); ctx.ellipse(-s * 0.28, s * 0.35, s * 0.16, s * 0.34, 0.35, 0, 6.29); ctx.fill();
  } else if (id === 'pepper') {
    ctx.fillStyle = '#16a34a';
    ctx.beginPath(); ctx.ellipse(0, s * 0.22, s * 0.72, s * 0.78, 0, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#22c55e';
    ctx.beginPath(); ctx.ellipse(-s * 0.3, s * 0.18, s * 0.3, s * 0.66, 0, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.ellipse(s * 0.3, s * 0.18, s * 0.3, s * 0.66, 0, 0, 6.29); ctx.fill();
    ctx.strokeStyle = '#14532d';
    ctx.lineWidth = s * 0.22;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.5);
    ctx.quadraticCurveTo(s * 0.1, -s * 0.95, s * 0.5, -s);
    ctx.stroke();
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, s * 0.2, s * 0.95, 0.6, 5.2); ctx.stroke();
  } else if (id === 'pop') {
    ctx.fillStyle = '#f59e0b';
    roundRect(ctx, -s * 0.78, -s * 0.72, s * 1.56, s * 1.6, s * 0.42); ctx.fill();
    ctx.fillStyle = '#fde68a';
    roundRect(ctx, -s * 0.58, -s * 0.52, s * 1.16, s * 1.24, s * 0.32); ctx.fill();
    ctx.fillStyle = '#b45309';
    ctx.beginPath(); ctx.arc(-s * 0.22, -s * 0.05, s * 0.09, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.arc(s * 0.22, -s * 0.05, s * 0.09, 0, 6.29); ctx.fill();
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = s * 0.09;
    ctx.beginPath(); ctx.arc(0, s * 0.12, s * 0.3, 0.35, Math.PI - 0.35); ctx.stroke();
  } else if (id === 'shield') {
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
      const px = Math.cos(a) * s * 0.92;
      const py = Math.sin(a) * s * 0.92;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = s * 0.12;
    ctx.stroke();
    ctx.fillStyle = '#fef9c3';
    roundRect(ctx, -s * 0.42, -s * 0.3, s * 0.84, s * 0.55, s * 0.12); ctx.fill();
  }
  ctx.restore();
}

function drawHud(ctx, race, time) {
  const player = race.karts[0];
  ctx.textBaseline = 'alphabetic';
  // Top-left: position + lap + clock (compact, corners only).
  ctx.fillStyle = 'rgba(17,24,39,0.66)';
  roundRect(ctx, 20, 122, 196, 96, 16); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.lineWidth = 2; ctx.stroke();
  ctx.textAlign = 'left';
  ctx.fillStyle = '#facc15';
  ctx.font = '900 47px system-ui, sans-serif';
  ctx.fillText(ordinal(player.position), 38, 172);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 24px system-ui, sans-serif';
  ctx.fillText('/ 6', 126, 172);
  ctx.font = '900 22px system-ui, sans-serif';
  ctx.fillText(`LAP ${Math.min(player.lap, LAPS)}/${LAPS}`, 38, 204);
  ctx.font = '700 18px system-ui, sans-serif';
  ctx.fillStyle = '#a5f3fc';
  ctx.fillText(formatTime(race.time), 138, 204);
  // Grand Prix cup strip under the position box.
  if (race.cup) {
    ctx.fillStyle = 'rgba(120,53,15,0.82)';
    roundRect(ctx, 20, 226, 196, 34, 12); ctx.fill();
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#fde68a';
    ctx.font = '900 17px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`🏆 CUP RACE ${race.cup.raceIndex + 1}/3 · ${race.cup.points[player.def.id] || 0} PTS`, 118, 249);
  }

  // Top-right: item box.
  const boxX = VIEW_W - 196;
  ctx.fillStyle = 'rgba(17,24,39,0.66)';
  roundRect(ctx, boxX, 20, 176, 100, 16); ctx.fill();
  ctx.strokeStyle = player.item ? '#f59e0b' : 'rgba(255,255,255,0.4)';
  ctx.lineWidth = player.item ? 4 : 2; ctx.stroke();
  ctx.textAlign = 'center';
  if (player.item) {
    const def = ITEMS.find((i) => i.id === player.item);
    const pulse = 1 + Math.sin(time * 6) * 0.06;
    ctx.fillStyle = 'rgba(253,224,71,0.28)';
    ctx.beginPath(); ctx.arc(boxX + 88, 52, 30, 0, 6.29); ctx.fill();
    drawItemIcon(ctx, def.id, boxX + 88, 52, 50 * pulse);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 17px system-ui, sans-serif';
    ctx.fillText(def.name.toUpperCase(), boxX + 88, 100);
    ctx.fillStyle = '#fde68a';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText('E / CLICK', boxX + 88, 115);
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = '900 38px system-ui, sans-serif';
    ctx.fillText('?', boxX + 88, 68);
    ctx.font = '800 15px system-ui, sans-serif';
    ctx.fillText('ITEM BOX', boxX + 88, 98);
  }

  // Bottom-right: speed + drift/boost meter.
  const sx = VIEW_W - 252;
  const sy = VIEW_H - 128;
  ctx.fillStyle = 'rgba(17,24,39,0.66)';
  roundRect(ctx, sx, sy, 232, 108, 16); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.lineWidth = 2; ctx.stroke();
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 46px system-ui, sans-serif';
  ctx.fillText(String(Math.round(player.speed * 3.4)), sx + 168, sy + 54);
  ctx.font = '800 18px system-ui, sans-serif';
  ctx.fillStyle = '#a5f3fc';
  ctx.fillText('km/h', sx + 218, sy + 54);
  // Drift charge segments Cyan -> Amber -> Magenta.
  const segW = 64;
  for (let tier = 1; tier <= 3; tier += 1) {
    const x = sx + 14 + (tier - 1) * (segW + 6);
    const prev = DRIFT_TIERS[tier - 1].charge;
    const need = DRIFT_TIERS[tier].charge;
    const fill = player.drifting
      ? Math.max(0, Math.min(1, (player.driftCharge - prev) / (need - prev)))
      : (player.boostTime > 0 ? 1 : 0);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    roundRect(ctx, x, sy + 68, segW, 15, 7); ctx.fill();
    if (fill > 0) {
      ctx.fillStyle = DRIFT_TIERS[tier].color;
      roundRect(ctx, x, sy + 68, segW * fill, 15, 7); ctx.fill();
    }
  }
  ctx.textAlign = 'left';
  ctx.fillStyle = player.drifting ? DRIFT_TIERS[Math.max(1, player.driftTier)].color : '#e5e7eb';
  ctx.font = '900 15px system-ui, sans-serif';
  ctx.fillText(player.drifting ? `DRIFT ${['', 'CYAN', 'AMBER', 'MAGENTA!'][Math.max(1, player.driftTier)]}` : 'HOLD SPACE TO DRIFT', sx + 14, sy + 100);

  // Centre-top status pill: slipstream charge and drift combo, the
  // two new systems, readable at a glance without blocking the road.
  const pills = [];
  if (player.feastTime > 0) {
    pills.push({
      label: '🎟 FEAST MODE!',
      frac: Math.max(0, Math.min(1, player.feastTime / 4.5)),
      color: '#facc15',
    });
  }
  if ((player.slipCharge || 0) > 0.03 || (player.slipFlash || 0) > 0) {
    pills.push({
      label: player.slipFlash > 0 ? '💨 SLIPSTREAM BOOST!' : '💨 SLIPSTREAM…',
      frac: player.slipFlash > 0 ? 1 : player.slipCharge,
      color: '#22d3ee',
    });
  }
  if ((player.combo || 0) >= 2 && player.comboTimer > 0) {
    pills.push({
      label: `🔥 DRIFT COMBO ×${player.combo}`,
      frac: Math.max(0, Math.min(1, player.comboTimer / 6.5)),
      color: '#e879f9',
    });
  }
  pills.forEach((pill, i) => {
    const pw = 300;
    const px = VIEW_W / 2 - pw / 2;
    const py = 24 + i * 52;
    ctx.fillStyle = 'rgba(17,24,39,0.78)';
    roundRect(ctx, px, py, pw, 44, 22); ctx.fill();
    ctx.strokeStyle = pill.color;
    ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    roundRect(ctx, px + 12, py + 31, pw - 24, 7, 3); ctx.fill();
    ctx.fillStyle = pill.color;
    roundRect(ctx, px + 12, py + 31, (pw - 24) * pill.frac, 7, 3); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 20px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(pill.label, VIEW_W / 2, py + 25);
  });

  drawMinimap(ctx, race);

  // Centre messages: countdown, final lap, finish.
  ctx.textAlign = 'center';
  if (race.phase === 'countdown') {
    const n = Math.ceil(race.countdown - 0.6);
    const label = race.countdown > 0.6 ? String(Math.max(1, n)) : 'SIZZLE!';
    ctx.font = '900 150px system-ui, sans-serif';
    ctx.lineWidth = 16;
    ctx.strokeStyle = 'rgba(17,24,39,0.85)';
    ctx.strokeText(label, VIEW_W / 2, 360);
    ctx.fillStyle = label === 'SIZZLE!' ? '#facc15' : '#ffffff';
    ctx.fillText(label, VIEW_W / 2, 360);
    ctx.font = '800 25px system-ui, sans-serif';
    const sub = `${race.track.def.name} · 3 laps · WASD drive · SPACE drift · E item`;
    const subW = ctx.measureText(sub).width + 44;
    ctx.fillStyle = 'rgba(17,24,39,0.78)';
    roundRect(ctx, VIEW_W / 2 - subW / 2, 378, subW, 44, 22); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(sub, VIEW_W / 2, 409);
  } else if (race.messageTime > 0 && race.message) {
    ctx.font = '900 64px system-ui, sans-serif';
    ctx.lineWidth = 11;
    ctx.strokeStyle = 'rgba(17,24,39,0.85)';
    ctx.strokeText(race.message, VIEW_W / 2, 250);
    ctx.fillStyle = '#facc15';
    ctx.fillText(race.message, VIEW_W / 2, 250);
  }
  // Wrong-way / off-track nudge stays small and honest.
  if (race.phase === 'racing' && player.offTrack) {
    ctx.font = '900 25px system-ui, sans-serif';
    ctx.fillStyle = '#fecaca';
    ctx.fillText('OFF THE ROAD — R TO RESET', VIEW_W / 2, VIEW_H - 34);
  }
}

export function drawRace(ctx, race, particles, dt, time) {
  const player = race.karts[0];
  const proj = buildProjection(race, player);
  drawSky(ctx, race, time);
  drawRoad(ctx, race, proj);
  drawProps(ctx, race, proj, time);
  drawOverhead(ctx, race, proj, time);
  drawArch(ctx, race, proj);
  drawObjects(ctx, race, proj, time);
  spawnParticles(particles, race, proj, dt);
  drawParticles(ctx, particles, dt);
  // Speed lines while boosting, drifting hard, or slipstreaming.
  if (player.feastTime > 0 || player.boostTime > 0 || (player.drifting && player.driftTier >= 2) || (player.slipFlash || 0) > 0) {
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 3.5;
    for (let i = 0; i < 22; i += 1) {
      const a = (i / 16) * Math.PI * 2 + time * 2.2;
      const r1 = 300 + ((i * 67) % 130);
      const r2 = r1 + 66;
      ctx.beginPath();
      ctx.moveTo(VIEW_W / 2 + Math.cos(a) * r1 * 1.35, VIEW_H / 2 + Math.sin(a) * r1 * 0.72);
      ctx.lineTo(VIEW_W / 2 + Math.cos(a) * r2 * 1.35, VIEW_H / 2 + Math.sin(a) * r2 * 0.72);
      ctx.stroke();
    }
  }
  drawHud(ctx, race, time);
  // Vignette.
  const vig = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.52, VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.98);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.3)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  return proj;
}
