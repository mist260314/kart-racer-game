# GRIDDLE GP — toy food kart racing

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/mist260314/kart-racer-game/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/mist260314/kart-racer-game/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

Entry for the make.fun bounty **Make the best kart racer game**:
https://make.fun/bounty/best-kart-racer-game-20261222-1600

Play it: https://mist260314.github.io/kart-racer-game/game/

## The game

Six toy diner-food karts — a butter pat, a folded taco, an espresso
cup, a pancake stack, a bacon strip and a glazed donut, eyes looking
into the steering — race oversized kitchen environments from a low
chase camera. The road is a closed Catmull-Rom spline and every kart
lives in track space (distance along the spline plus lateral offset),
so the five AI rivals hold their own lane offsets, brake for the
curvature the renderer bends across the screen, dodge syrup puddles
and rubber-band gently — except in the final 20% of lap 3, where the
band switches off and a win at the checkered arch is earned.

- **3-tier drift boost** — hold SPACE through a bend and the sparks
  escalate **Cyan → Amber → Magenta** over persistent skidmarks and
  billowing tyre smoke; release for a flame jet with widening FOV and
  radial speed lines, stronger the longer you held your nerve. Drift
  exit auto-stabilises.
- **Slipstream pockets** — tuck in behind a rival and a wind shell
  charges around your kart (centre-top HUD pill); full charge bursts
  into a free boost, so following closely pays.
- **Drift combo** — chain charged drift releases inside a 6.5s window
  and each boost stacks a multiplier (×2, ×3, …), tracked live on the
  HUD with its decay bar.
- **Grand Prix cup** — all three tracks back to back from the menu,
  10-8-6-4-2-1 points per race, live cup strip in the HUD, standings
  after every race and a crowned champion at the end.
- **Golden Tickets → FEAST MODE** — four gold tickets per track sit
  off the racing line under a light beam. Detour to grab one and
  4.5s of rainbow-trailed top speed fires: spin-out immunity, a
  contact shove that barges rivals wide, gold halo and confetti.
  AI rivals hunt the same tickets, and each ticket respawns slowly,
  so the detour is a real route decision.
- **Five original items** from glowing pickup cubes: Hot Sauce Jet,
  Syrup Spill (spin-out puddle), Homing Pepper (lock-on reticle),
  Toaster Pop (shockwave) and Butter Shield — weighted by position,
  so leaders defend and trailers get teeth.
- **Three tracks, one engine** — Sunday Countertop (tile floor,
  cereal-box walls, sizzling bacon boost pads), Midnight Neon Diner
  (dark slate, neon signs, hairpins) and Freezer Burn Alley
  (ice-blue frost, low grip, icicle shelves).
- Dense diner scenery on both shoulders — ketchup bottles, giant
  forks, plate stacks, menu boards, crowd grandstands, checkered flag
  poles, bunting and string lights overhead, checkerboard shoulders,
  baked-in tyre marks and a layered kitchen backdrop of shelves,
  jars and hanging pans.
- Grid start under the arch, 3-2-1-**SIZZLE!** countdown, compact
  corner HUD (position, LAP n/3, item box, speed, drift meter, cup
  points), live minimap, ten achievements, persistent best times,
  three difficulties and
  fully synthesised WebAudio: engine putter, drift sizzle, item pops,
  the diner bell. No assets, no network — `game/index.html` plus four
  ES modules, all art drawn procedurally on Canvas 2D.

## Controls

- WASD / arrows — drive · SPACE / Shift — drift · E / click — item
- R — reset to the road · M — mute · Esc — menu · ←/→ — pick track

## Run it

```sh
node serve.ts                    # http://localhost:8080
node --test tests/engine.test.mjs
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` verifies the race before handing in: the autopilot drives
the real physics through full 3-lap races on all three tracks, drift
tiers escalate in order, every item fires through the real code path,
and the rubber band is provably off in the final stretch. The dossier
it writes is checked byte-identical across two runs.
