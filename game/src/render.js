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
const HORIZON = 296;
const FOCAL = 540;
const CAM_HEIGHT = 7.6;
const CAM_BACK = 8.5;
const DRAW_DIST = 205;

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
  const boostZoom = player.boostTime > 0 ? 1.07 : 1;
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
  // Distant kitchen skyline: giant jars, bottles and a menu board.
  ctx.fillStyle = theme.dark ? 'rgba(30,27,75,0.9)' : 'rgba(146,120,96,0.22)';
  const base = HORIZON + 26;
  const silhouettes = [52, 108, 76, 138, 62, 120, 88, 146, 70, 106, 82, 128];
  silhouettes.forEach((h, i) => {
    const x = i * 112 - 20;
    ctx.fillRect(x, base - h, 74, h);
    ctx.fillRect(x + 18, base - h - 16, 38, 16);
  });
  ctx.fillStyle = theme.dark ? '#0f172a' : '#fff7ed';
  roundRect(ctx, 56, 74, 252, 118, 14); ctx.fill();
  ctx.strokeStyle = theme.dark ? '#22d3ee' : '#dc2626';
  ctx.lineWidth = 5; ctx.stroke();
  ctx.fillStyle = theme.dark ? '#f0abfc' : '#dc2626';
  ctx.font = '900 40px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('GRIDDLE GP', 182, 126);
  ctx.font = '700 21px system-ui, sans-serif';
  ctx.fillStyle = theme.dark ? '#a5f3fc' : '#92400e';
  ctx.fillText(race.track.def.name.toUpperCase(), 182, 160);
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
    // Rumble edges, then road surface.
    quad(ctx, farC - farEdge, far.y, farC + farEdge, far.y, nearC + nearEdge, near.y, nearC - nearEdge, near.y,
      band ? theme.edgeA : theme.edgeB);
    quad(ctx, farC - farHalf, far.y, farC + farHalf, far.y, nearC + nearHalf, near.y, nearC - nearHalf, near.y,
      band ? theme.roadA : theme.roadB);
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

function drawProps(ctx, race, proj, time) {
  const theme = race.track.def.theme;
  const words = PROP_WORDS[theme.prop];
  const spacing = 33;
  const first = Math.floor(proj.camS / spacing) * spacing;
  const items = [];
  for (let s = first; s < proj.camS + DRAW_DIST; s += spacing) {
    const idx = Math.round(s / spacing);
    const side = idx % 2 === 0 ? -1 : 1;
    items.push({ s, d: side * (15.5 + ((idx * 7) % 5)), idx });
    items.push({ s: s + spacing / 2, d: -side * (16.5 + ((idx * 3) % 4)), idx: idx + 40 });
  }
  items.sort((a, b) => b.s - a.s);
  for (const item of items) {
    const rel = item.s - proj.camS;
    if (rel < 2 || rel > DRAW_DIST) continue;
    const p = projectAt(proj, rel, item.d);
    const w = 4.5 * p.scale;
    const h = 8.4 * p.scale;
    if (w < 4) continue;
    const color = PROP_COLORS[Math.abs(item.idx) % PROP_COLORS.length];
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath(); ctx.ellipse(p.x, p.y, w * 0.62, Math.max(2, p.scale * 0.5), 0, 0, 6.29); ctx.fill();
    if (theme.prop === 'neon') {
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
      const flick = 0.75 + Math.sin(time * 40 + side) * 0.3;
      const grad = ctx.createLinearGradient(0, 0, 0, h * 1.15 * flick);
      grad.addColorStop(0, '#fef08a');
      grad.addColorStop(0.45, '#f97316');
      grad.addColorStop(1, 'rgba(220,38,38,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(side * w * 0.22 - w * 0.09, h * 0.02);
      ctx.lineTo(side * w * 0.22 + w * 0.09, h * 0.02);
      ctx.lineTo(side * w * 0.22, h * 1.15 * flick);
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
  drawFoodTop(ctx, kart.def.food, w, kart.steerVis, time, kart.slot * 1.7);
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

function drawObjects(ctx, race, proj, time) {
  const player = race.karts[0];
  const camProgress = progressOf(race, player) - CAM_BACK;
  const drawables = [];
  for (const pickup of race.pickups) {
    if (!pickup.active) continue;
    const rel = relDist(race, proj.camS, pickup.s);
    if (rel > 1 && rel < DRAW_DIST) drawables.push({ rel, kind: 'pickup', pickup, d: pickup.d });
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
  for (const item of drawables) {
    const p = projectAt(proj, Math.max(0.5, item.rel), item.d);
    if (item.kind === 'pickup') {
      drawItemCube(ctx, item.pickup, p, time);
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
      const w = Math.max(16, 4.35 * p.scale);
      drawKart(ctx, item.kart, p.x, p.y, w, time);
      if (!item.kart.isPlayer && p.scale > 10.5) {
        ctx.fillStyle = 'rgba(17,24,39,0.72)';
        const label = `${item.kart.position} · ${item.kart.def.name}`;
        ctx.font = `700 ${Math.max(10, p.scale * 0.72)}px system-ui, sans-serif`;
        const tw = ctx.measureText(label).width + 14;
        roundRect(ctx, p.x - tw / 2, p.y - w * 1.28, tw, Math.max(15, p.scale * 1.05), 7); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.fillText(label, p.x, p.y - w * 1.28 + Math.max(12, p.scale * 0.78));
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
  const w = 4.35 * p.scale;
  if (player.drifting && player.driftTier >= 0) {
    const tier = Math.max(1, player.driftTier);
    const count = Math.round(dt * 140 * tier);
    for (let i = 0; i < count; i += 1) {
      const side = rand(particles) < 0.5 ? -1 : 1;
      particles.list.push({
        x: p.x + side * w * 0.42, y: p.y - w * 0.05,
        vx: side * (60 + rand(particles) * 190) - player.driftDir * 90,
        vy: -(40 + rand(particles) * 150),
        life: 0.42 + rand(particles) * 0.3, maxLife: 0.72,
        size: 2.1 + rand(particles) * 3.6 * tier,
        color: DRIFT_TIERS[tier].color, gravity: 520,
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
  const boxX = 26;
  const boxY = VIEW_H - 196;
  const boxW = 196;
  const boxH = 168;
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
  // Top-left: position + lap + clock.
  ctx.fillStyle = 'rgba(17,24,39,0.68)';
  roundRect(ctx, 24, 212, 238, 118, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.lineWidth = 2; ctx.stroke();
  ctx.textAlign = 'left';
  ctx.fillStyle = '#facc15';
  ctx.font = '900 58px system-ui, sans-serif';
  ctx.fillText(ordinal(player.position), 44, 274);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 30px system-ui, sans-serif';
  ctx.fillText('/ 6', 150, 274);
  ctx.font = '900 27px system-ui, sans-serif';
  ctx.fillText(`LAP ${Math.min(player.lap, LAPS)}/${LAPS}`, 44, 312);
  ctx.font = '700 21px system-ui, sans-serif';
  ctx.fillStyle = '#a5f3fc';
  ctx.fillText(formatTime(race.time), 158, 312);

  // Top-right: item box.
  const boxX = VIEW_W - 236;
  ctx.fillStyle = 'rgba(17,24,39,0.68)';
  roundRect(ctx, boxX, 24, 212, 118, 18); ctx.fill();
  ctx.strokeStyle = player.item ? '#f59e0b' : 'rgba(255,255,255,0.4)';
  ctx.lineWidth = player.item ? 4 : 2; ctx.stroke();
  ctx.textAlign = 'center';
  if (player.item) {
    const def = ITEMS.find((i) => i.id === player.item);
    const pulse = 1 + Math.sin(time * 6) * 0.06;
    ctx.fillStyle = 'rgba(253,224,71,0.28)';
    ctx.beginPath(); ctx.arc(boxX + 106, 62, 36, 0, 6.29); ctx.fill();
    drawItemIcon(ctx, def.id, boxX + 106, 62, 58 * pulse);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 20px system-ui, sans-serif';
    ctx.fillText(def.name.toUpperCase(), boxX + 106, 122);
    ctx.fillStyle = '#fde68a';
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillText('E / CLICK', boxX + 106, 140);
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = '900 44px system-ui, sans-serif';
    ctx.fillText('?', boxX + 106, 84);
    ctx.font = '800 17px system-ui, sans-serif';
    ctx.fillText('ITEM BOX', boxX + 106, 118);
  }

  // Bottom-right: speed + drift/boost meter.
  const sx = VIEW_W - 292;
  const sy = VIEW_H - 150;
  ctx.fillStyle = 'rgba(17,24,39,0.68)';
  roundRect(ctx, sx, sy, 268, 126, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.lineWidth = 2; ctx.stroke();
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 54px system-ui, sans-serif';
  ctx.fillText(String(Math.round(player.speed * 3.4)), sx + 196, sy + 62);
  ctx.font = '800 20px system-ui, sans-serif';
  ctx.fillStyle = '#a5f3fc';
  ctx.fillText('km/h', sx + 252, sy + 62);
  // Drift charge segments Cyan -> Amber -> Magenta.
  const segW = 76;
  for (let tier = 1; tier <= 3; tier += 1) {
    const x = sx + 16 + (tier - 1) * (segW + 6);
    const prev = DRIFT_TIERS[tier - 1].charge;
    const need = DRIFT_TIERS[tier].charge;
    const fill = player.drifting
      ? Math.max(0, Math.min(1, (player.driftCharge - prev) / (need - prev)))
      : (player.boostTime > 0 ? 1 : 0);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    roundRect(ctx, x, sy + 82, segW, 17, 8); ctx.fill();
    if (fill > 0) {
      ctx.fillStyle = DRIFT_TIERS[tier].color;
      roundRect(ctx, x, sy + 82, segW * fill, 17, 8); ctx.fill();
    }
  }
  ctx.textAlign = 'left';
  ctx.fillStyle = player.drifting ? DRIFT_TIERS[Math.max(1, player.driftTier)].color : '#e5e7eb';
  ctx.font = '900 16px system-ui, sans-serif';
  ctx.fillText(player.drifting ? `DRIFT ${['', 'CYAN', 'AMBER', 'MAGENTA!'][Math.max(1, player.driftTier)]}` : 'HOLD SPACE TO DRIFT', sx + 16, sy + 118);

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
  drawArch(ctx, race, proj);
  drawObjects(ctx, race, proj, time);
  spawnParticles(particles, race, proj, dt);
  drawParticles(ctx, particles, dt);
  // Speed lines while boosting.
  if (player.boostTime > 0) {
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 16; i += 1) {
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
