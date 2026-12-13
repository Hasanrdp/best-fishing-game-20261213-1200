// Lantern Cove — one day of fishing.
// Cast into three depth zones, read the nibbles, hook on the bite, then win
// the tension fight. Sell the day's catch at the dock stall, upgrade your
// gear, fill the log book, and chase the Lantern King before dark.
import { SPECIES, RARITY_NAMES, RARITY_COLORS, DEPTH_NAMES, pickSpecies } from './species.js';
import { wakeAudio, toggleMute, sfx } from './audio.js';

const W = 1280;
const H = 720;
const SURFACE = 438;          // waterline
const DOCK_END = 348;         // last plank
const DAY_SECONDS = 300;      // one full day, dawn to dark
const canvas = document.getElementById('pond');
const ctx = canvas.getContext('2d');
const sr = document.getElementById('sr');

const params = new URLSearchParams(location.search);
let seed = Number(params.get('seed') || 20261213) >>> 0;
function rand() {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

function fitCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

// ---------------------------------------------------------------- gear shop
const GEAR = [
  { id: 'rod',   name: 'Longer Rod',   blurb: 'Cast farther, steadier charge', prices: [40, 90, 180] },
  { id: 'line',  name: 'Braided Line', blurb: 'Tension climbs slower, snaps later', prices: [35, 80, 160] },
  { id: 'lure',  name: 'Glow Lure',    blurb: 'Faster bites, rarer fish', prices: [45, 100, 200] },
  { id: 'lamp',  name: 'Dock Lantern', blurb: 'Dusk catches pay +25% each level', prices: [30, 70, 140] },
];

// ---------------------------------------------------------------- game state
const G = {
  mode: 'title',            // title | idle | flying | waiting | fight | caught | dayend
  overlay: 'none',          // none | shop | log | pause
  time: 0,                  // seconds into the day
  clock: 0,                 // animation clock, always runs
  coins: 25,
  earned: 0,
  caught: [],               // {species, kg, coins, perfect}
  gear: { rod: 0, line: 0, lure: 0, lamp: 0 },
  aim: 0.55,                // 0..1 cast direction strength target
  charging: false,
  charge: 0,
  chargeDir: 1,
  bobber: null,             // {x, y, vx, vy, depth}
  waitTimer: 0,
  nibblesLeft: 0,
  biteWindow: 0,            // >0 while the real bite is on
  biteAge: 0,
  shadow: null,             // the fish circling the bobber
  fight: null,              // {species, kg, dist, maxDist, stamina, tension, phase, phaseT}
  lastCatch: null,
  message: '',
  messageT: 0,
  combo: 0,
  bestCombo: 0,
  particles: [],
  ripples: [],
  floaters: [],             // rising "+12 coins" texts
  shake: 0,
  muted: false,
  started: false,
};

const hourOf = () => (G.time / DAY_SECONDS < 1 / 3 ? 0 : G.time / DAY_SECONDS < 2 / 3 ? 1 : 2);
const phaseName = () => ['Dawn', 'Midday', 'Golden dusk'][hourOf()];
const depthAt = (x) => (x < 640 ? 0 : x < 930 ? 1 : 2);
const rodTip = () => ({ x: 386 + G.charge * 10, y: 206 - G.charge * 20 + rodBend() * 62 });
function rodBend() {
  if (G.mode === 'fight' && G.fight) return G.fight.tension;
  if (G.charging) return G.charge * 0.55;
  return 0.06 + Math.sin(G.clock * 1.6) * 0.02;
}

function say(text) {
  G.message = text;
  G.messageT = 3.2;
  sr.textContent = text;
}

// Ambient fish that drift under the surface whether you cast or not.
const ambient = Array.from({ length: 9 }, (_, i) => ({
  species: SPECIES[i % SPECIES.length],
  x: 420 + rand() * 780,
  y: SURFACE + 46 + rand() * 190,
  dir: rand() < 0.5 ? -1 : 1,
  speed: 14 + rand() * 30,
  size: 0.55 + rand() * 0.8,
  wob: rand() * 6.28,
}));

// ------------------------------------------------------------------- input
const keys = new Set();
let pointerDown = false;

function pressAction() {
  wakeAudio();
  if (G.overlay !== 'none') return;
  if (G.mode === 'title') { startDay(); return; }
  if (G.mode === 'dayend') { resetDay(); return; }
  if (G.mode === 'caught') { G.mode = 'idle'; return; }
  if (G.mode === 'idle' && !G.charging) {
    G.charging = true;
    G.charge = 0;
    G.chargeDir = 1;
    sfx.castCharge();
  } else if (G.mode === 'waiting') {
    tryHook();
  }
}

function releaseAction() {
  if (G.overlay !== 'none') return;
  if (G.mode === 'idle' && G.charging) castLine();
}

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  keys.add(e.code);
  wakeAudio();
  if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); pressAction(); }
  if (e.code === 'KeyB') toggleOverlay('shop');
  if (e.code === 'KeyL') toggleOverlay('log');
  if (e.code === 'KeyP' || e.code === 'Escape') toggleOverlay('pause');
  if (e.code === 'KeyM') { G.muted = toggleMute(); say(G.muted ? 'Sound off' : 'Sound on'); }
  if (e.code === 'KeyR' && G.mode === 'dayend') resetDay();
  if (G.overlay === 'shop' && ['Digit1', 'Digit2', 'Digit3', 'Digit4'].includes(e.code)) {
    buyGear(Number(e.code.slice(-1)) - 1);
  }
});
window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (e.code === 'Space' || e.code === 'Enter') releaseAction();
});
canvas.addEventListener('pointerdown', (e) => {
  pointerDown = true;
  const p = toGame(e);
  if (handleClick(p.x, p.y)) return;
  pressAction();
});
window.addEventListener('pointerup', () => {
  if (pointerDown) releaseAction();
  pointerDown = false;
});
canvas.addEventListener('pointermove', (e) => {
  const p = toGame(e);
  G.aim = clamp((p.x - 380) / 820, 0.05, 1);
});

function toGame(e) {
  const r = canvas.getBoundingClientRect();
  const scale = Math.min(r.width / W, r.height / H);
  return {
    x: (e.clientX - r.left - (r.width - W * scale) / 2) / scale,
    y: (e.clientY - r.top - (r.height - H * scale) / 2) / scale,
  };
}

const holding = () => keys.has('Space') || pointerDown;

function toggleOverlay(name) {
  if (G.mode === 'title' || G.mode === 'dayend') return;
  G.overlay = G.overlay === name ? 'none' : name;
  sfx.ui();
}

// Clickable HUD buttons and shop rows; returns true when a click was consumed.
function handleClick(x, y) {
  if (G.overlay === 'shop') {
    for (let i = 0; i < GEAR.length; i++) {
      const ry = 252 + i * 82;
      if (x > 760 && x < 920 && y > ry && y < ry + 56) { buyGear(i); return true; }
    }
    if (x > 330 && x < 950 && y > 150 && y < 640) return true;
    G.overlay = 'none';
    return true;
  }
  if (G.overlay !== 'none') { G.overlay = 'none'; return true; }
  if (G.mode === 'title' || G.mode === 'dayend' || G.mode === 'caught') return false;
  const buttons = [['shop', 1010], ['log', 1106], ['pause', 1190]];
  for (const [name, bx] of buttons) {
    if (x > bx && x < bx + 84 && y > 14 && y < 52) { toggleOverlay(name); return true; }
  }
  return false;
}

function buyGear(i) {
  const item = GEAR[i];
  const level = G.gear[item.id];
  if (level >= 3) { sfx.deny(); say(`${item.name} is already top quality.`); return; }
  const price = item.prices[level];
  if (G.coins < price) { sfx.deny(); say(`Not enough coins — ${item.name} costs ${price}.`); return; }
  G.coins -= price;
  G.gear[item.id] += 1;
  sfx.buy();
  say(`${item.name} upgraded to level ${level + 1}.`);
}

// -------------------------------------------------------------- day control
function startDay() {
  G.mode = 'idle';
  G.started = true;
  say('Hold SPACE to charge your cast, release to throw. Farther casts reach deeper water.');
}

function resetDay() {
  G.time = 0;
  G.coins = 25;
  G.earned = 0;
  G.caught = [];
  G.gear = { rod: 0, line: 0, lure: 0, lamp: 0 };
  G.combo = 0;
  G.bestCombo = 0;
  G.bobber = null;
  G.fight = null;
  G.mode = 'idle';
  G.overlay = 'none';
  say('A new dawn over Lantern Cove. The stall pays by the kilo.');
}

function endDay() {
  G.mode = 'dayend';
  G.overlay = 'none';
  G.charging = false;
  sfx.dayEnd();
  say('Dark. The lanterns come on and the stall counts the day.');
}

// ------------------------------------------------------------------ casting
function castLine() {
  G.charging = false;
  const power = 0.18 + G.charge * 0.82;
  const reach = 430 + G.gear.rod * 60;
  const targetX = clamp(400 + power * reach * (0.55 + G.aim * 0.55), 410, 1225);
  const tip = rodTip();
  const flight = 0.85 + power * 0.55;
  G.bobber = {
    x: tip.x, y: tip.y,
    vx: (targetX - tip.x) / flight,
    vy: (SURFACE - tip.y) / flight - 0.5 * 900 * flight,
    targetX, depth: depthAt(targetX), bob: 0,
  };
  G.mode = 'flying';
  sfx.castThrow();
}

function landBobber() {
  const b = G.bobber;
  b.y = SURFACE;
  G.mode = 'waiting';
  const lureSpeed = 1 - G.gear.lure * 0.16;
  G.waitTimer = (2.2 + rand() * 4.5) * lureSpeed;
  G.nibblesLeft = Math.floor(rand() * 3);
  G.biteWindow = 0;
  const species = pickSpecies(b.depth, hourOf(), 1 + G.gear.lure * 0.9, rand);
  G.shadow = { species, x: b.x + (rand() < 0.5 ? -190 : 190), y: SURFACE + 90 + rand() * 90, approach: 0 };
  splashAt(b.x, SURFACE, 14);
  ripple(b.x, 1);
  sfx.splash(false);
  say(`Cast into the ${DEPTH_NAMES[b.depth].toLowerCase()}. Wait for the bite…`);
}

function tryHook() {
  if (G.biteWindow > 0) {
    const perfect = G.biteAge < 0.32;
    startFight(perfect);
  } else if (G.shadow && G.shadow.approach > 0.55) {
    // Struck at a nibble: the fish bolts half the time.
    if (rand() < 0.55) {
      say('Too soon — you spooked it. Reel in and cast again.');
      sfx.escape();
      G.combo = 0;
      clearLine();
    } else {
      say('Just a nibble. Steady…');
      sfx.nibble();
    }
  } else {
    say('Nothing there yet. Patience.');
    sfx.nibble();
  }
}

function clearLine() {
  G.bobber = null;
  G.shadow = null;
  G.biteWindow = 0;
  if (G.mode !== 'dayend') G.mode = 'idle';
}

function startFight(perfect) {
  const species = G.shadow.species;
  const kg = species.kg[0] + Math.pow(rand(), 1.6) * (species.kg[1] - species.kg[0]);
  const dist = 6 + (G.bobber.x - 380) / 46;
  G.fight = {
    species, kg, perfect,
    dist, maxDist: dist + 7,
    stamina: 0.55 + species.fight * 0.75 + kg * 0.05,
    tension: 0.25,
    phase: 'calm', phaseT: 1.2 + rand() * 1.6,
    surgeDir: rand() < 0.5 ? -1 : 1,
    fishX: G.bobber.x, fishY: SURFACE + 120,
    leap: 0, slackT: 0, creakT: 0,
  };
  G.mode = 'fight';
  G.biteWindow = 0;
  G.shake = Math.min(7, 2 + species.fight * 3);
  splashAt(G.bobber.x, SURFACE, 26);
  ripple(G.bobber.x, 2.2);
  sfx.hook();
  sfx.splash(true);
  say(perfect ? 'PERFECT HOOK! Hold to reel — ease off when it surges!' : 'Hooked! Hold to reel — ease off when it surges!');
}

// -------------------------------------------------------------------- fight
function updateFight(dt) {
  const f = G.fight;
  f.phaseT -= dt;
  if (f.phaseT <= 0) {
    if (f.phase === 'calm') { f.phase = 'telegraph'; f.phaseT = 0.55; }
    else if (f.phase === 'telegraph') {
      f.phase = 'surge';
      f.phaseT = 0.9 + rand() * 0.9;
      f.surgeDir = rand() < 0.5 ? -1 : 1;
      f.leap = 1;
      splashAt(f.fishX, SURFACE, 18);
      sfx.splash(false);
    } else { f.phase = 'calm'; f.phaseT = 1.4 + rand() * 2.0; }
  }
  const reeling = holding();
  const lineBonus = 1 - G.gear.line * 0.14;
  if (reeling) {
    const pull = f.species.fight * (f.phase === 'surge' ? 0.62 : f.phase === 'telegraph' ? 0.34 : 0.16);
    f.tension += pull * lineBonus * dt * 1.55;
    const gain = (f.phase === 'surge' ? 0.35 : 1.9) * (1.15 - f.species.fight * 0.28);
    f.dist -= gain * dt;
    if (f.tension < 0.82) f.stamina -= dt * (f.phase === 'surge' ? 0.05 : 0.16);
    f.slackT = 0;
    if (Math.random() < dt * 14) sfx.reelClick();
  } else {
    f.tension -= dt * 0.85;
    f.dist += dt * (f.phase === 'surge' ? 1.5 : 0.32);
    f.stamina += dt * 0.012;
    f.slackT += dt;
  }
  f.tension = clamp(f.tension, 0, 1.05);
  f.stamina = clamp(f.stamina, 0, 1.6);
  if (f.tension > 0.84) {
    f.creakT += dt;
    if (Math.random() < dt * 6) sfx.strain();
    if (f.creakT > 0.45 - G.gear.line * -0.08) return loseFish('snap');
  } else f.creakT = Math.max(0, f.creakT - dt * 2);
  if (f.dist > f.maxDist || f.slackT > 7) return loseFish('escape');
  if (f.dist <= 0.4 || (f.stamina <= 0 && f.dist < 4)) return landFish();
  // Fish position: thrashes near the bobber line, leaps on surges.
  const anchorX = 380 + f.dist * 46;
  f.fishX = anchorX + Math.sin(G.clock * 3.1) * 26 + (f.phase === 'surge' ? f.surgeDir * 34 : 0);
  f.leap = Math.max(0, f.leap - dt * 1.4);
  f.fishY = SURFACE + 96 + Math.sin(G.clock * 2.3) * 30 - Math.sin(f.leap * Math.PI) * 150;
  if (G.bobber) { G.bobber.x = f.fishX; G.bobber.y = SURFACE + Math.sin(G.clock * 9) * 3; }
}

function loseFish(how) {
  const name = G.fight.species.name;
  G.combo = 0;
  if (how === 'snap') { say(`SNAP! The line gave way — the ${name} is gone.`); sfx.snap(); }
  else { say(`It shook the hook and slipped away. The ${name} wins this one.`); sfx.escape(); }
  splashAt(G.fight.fishX, SURFACE, 22);
  G.fight = null;
  clearLine();
}

function landFish() {
  const f = G.fight;
  let coins = f.kg * f.species.coins;
  if (f.perfect) coins *= 1.5;
  if (hourOf() === 2) coins *= 1.25 + G.gear.lamp * 0.25;
  coins = Math.max(2, Math.round(coins));
  G.combo += 1;
  G.bestCombo = Math.max(G.bestCombo, G.combo);
  if (G.combo >= 3) coins += G.combo * 2;
  G.coins += coins;
  G.earned += coins;
  const record = { species: f.species, kg: f.kg, coins, perfect: f.perfect };
  G.caught.push(record);
  G.lastCatch = record;
  G.mode = 'caught';
  G.fight = null;
  G.bobber = null;
  G.shadow = null;
  splashAt(400, SURFACE, 30);
  sparkleAt(430, 300, f.species.rarity >= 2 ? 34 : 16);
  floater(430, 250, `+${coins} coins`, '#ffd166');
  sfx.catchFanfare(f.species.rarity);
  sfx.coin();
  say(`Caught a ${f.species.name}, ${f.kg.toFixed(2)} kg — sold for ${coins} coins.`);
}

// ---------------------------------------------------------------- particles
function splashAt(x, y, n) {
  for (let i = 0; i < n; i++) {
    G.particles.push({
      x: x + (rand() - 0.5) * 26, y,
      vx: (rand() - 0.5) * 190, vy: -70 - rand() * 190,
      life: 0.55 + rand() * 0.4, age: 0, r: 1.6 + rand() * 2.8, kind: 'drop',
    });
  }
}
function sparkleAt(x, y, n) {
  for (let i = 0; i < n; i++) {
    const a = rand() * 6.28;
    G.particles.push({
      x, y, vx: Math.cos(a) * (30 + rand() * 90), vy: Math.sin(a) * 60 - 50,
      life: 0.8 + rand() * 0.7, age: 0, r: 1.4 + rand() * 2.2, kind: 'spark',
    });
  }
}
function ripple(x, size) {
  G.ripples.push({ x, r: 6, size, age: 0 });
}
function floater(x, y, text, color) {
  G.floaters.push({ x, y, text, color, age: 0 });
}

// ------------------------------------------------------------------- update
let birdTimer = 6;
function update(dt) {
  G.clock += dt;
  G.messageT = Math.max(0, G.messageT - dt);
  G.shake = Math.max(0, G.shake - dt * 14);
  birdTimer -= dt;
  if (birdTimer < 0) { birdTimer = 7 + rand() * 14; if (hourOf() < 2) sfx.bird(); }

  for (const fish of ambient) {
    fish.x += fish.dir * fish.speed * dt;
    if (fish.x < 400) fish.dir = 1;
    if (fish.x > 1230) fish.dir = -1;
  }
  G.particles = G.particles.filter((p) => (p.age += dt) < p.life);
  for (const p of G.particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += (p.kind === 'drop' ? 640 : 60) * dt;
  }
  G.ripples = G.ripples.filter((r) => (r.age += dt) < 1.6);
  for (const r of G.ripples) r.r += dt * 46 * r.size;
  G.floaters = G.floaters.filter((f) => (f.age += dt) < 1.8);
  for (const f of G.floaters) f.y -= dt * 42;

  if (G.overlay !== 'none' || G.mode === 'title' || G.mode === 'dayend') return;

  G.time += dt;
  if (G.time >= DAY_SECONDS) { endDay(); return; }

  // Aim nudges with arrow keys for keyboard-only anglers.
  if (keys.has('ArrowLeft')) G.aim = clamp(G.aim - dt * 0.7, 0.05, 1);
  if (keys.has('ArrowRight')) G.aim = clamp(G.aim + dt * 0.7, 0.05, 1);

  if (G.mode === 'idle' && G.charging) {
    const speed = 0.85 - G.gear.rod * 0.09;
    G.charge += G.chargeDir * speed * dt;
    if (G.charge > 1) { G.charge = 1; G.chargeDir = -1; }
    if (G.charge < 0) { G.charge = 0; G.chargeDir = 1; }
  }

  if (G.mode === 'flying' && G.bobber) {
    const b = G.bobber;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.vy += 900 * dt;
    if (b.y >= SURFACE && b.vy > 0) landBobber();
  }

  if (G.mode === 'waiting' && G.bobber) {
    const b = G.bobber;
    b.bob += dt;
    b.y = SURFACE + Math.sin(b.bob * 2.4) * 2.5;
    if (Math.random() < dt * 0.5) ripple(b.x, 0.55);
    if (G.shadow) {
      const s = G.shadow;
      s.approach = clamp(s.approach + dt * 0.16, 0, 1);
      s.x = lerp(s.x, b.x + Math.sin(G.clock * 1.7) * 34, dt * (0.25 + s.approach));
      s.y = lerp(s.y, SURFACE + 74, dt * 0.5);
    }
    if (G.biteWindow > 0) {
      G.biteAge += dt;
      G.biteWindow -= dt;
      b.y = SURFACE + 7 + Math.sin(G.clock * 26) * 2;
      if (G.biteWindow <= 0) {
        say('It stole the bait and vanished. Cast again.');
        sfx.escape();
        G.combo = 0;
        clearLine();
      }
    } else {
      G.waitTimer -= dt;
      if (G.waitTimer <= 0) {
        if (G.nibblesLeft > 0) {
          G.nibblesLeft -= 1;
          G.waitTimer = 0.7 + rand() * 1.5;
          ripple(b.x, 0.8);
          splashAt(b.x, SURFACE, 4);
          sfx.nibble();
          say('A nibble… wait for the real bite.');
        } else {
          G.biteWindow = 0.9;
          G.biteAge = 0;
          ripple(b.x, 1.7);
          splashAt(b.x, SURFACE, 12);
          sfx.bite();
          say('BITE! Press SPACE!');
        }
      }
    }
  }

  if (G.mode === 'fight' && G.fight) updateFight(dt);
}

// ------------------------------------------------------------------ palette
// Sky keyframes across the day: [t, top, horizon, waterTop, waterDeep, sun]
const SKY = [
  [0.0, '#2c4a73', '#f2a65a', '#2e6f8e', '#123a52', '#ffb703'],
  [0.22, '#3d7ea6', '#bfe3ee', '#2f88a8', '#174e66', '#fff3b0'],
  [0.5, '#2f7fc4', '#cdeffd', '#2596b8', '#155e75', '#fffbe6'],
  [0.76, '#4a6fa5', '#f7c873', '#2c7d9b', '#14425e', '#ffd166'],
  [0.93, '#3b3f6b', '#f4845f', '#245a7d', '#0f2f47', '#fb8500'],
  [1.0, '#141b38', '#5b4a7a', '#16324a', '#081c2c', '#e0e7ff'],
];
function hexRgb(hex) {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}
function mixColor(a, b, t) {
  const ca = hexRgb(a);
  const cb = hexRgb(b);
  return `rgb(${ca.map((v, i) => Math.round(lerp(v, cb[i], t))).join(',')})`;
}
function skyAt(t) {
  for (let i = 0; i < SKY.length - 1; i++) {
    if (t <= SKY[i + 1][0]) {
      const k = (t - SKY[i][0]) / (SKY[i + 1][0] - SKY[i][0]);
      return SKY[i].slice(1).map((c, j) => mixColor(c, SKY[i + 1][j + 1], k));
    }
  }
  return SKY[SKY.length - 1].slice(1);
}

// ------------------------------------------------------------------- render
function draw() {
  const scale = Math.min(canvas.width / W, canvas.height / H);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#081c2c';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(scale, 0, 0, scale, (canvas.width - W * scale) / 2, (canvas.height - H * scale) / 2);
  if (G.shake > 0) ctx.translate((rand() - 0.5) * G.shake, (rand() - 0.5) * G.shake);

  const t = clamp(G.time / DAY_SECONDS, 0, 1);
  const [skyTop, horizon, waterTop, waterDeep, sunColor] = skyAt(t);
  drawSky(t, skyTop, horizon, sunColor);
  drawWater(t, waterTop, waterDeep, horizon);
  drawDock(t);
  drawAngler();
  drawLineAndBobber();
  drawParticles();
  drawHud();
  if (G.mode === 'title') drawTitle();
  if (G.mode === 'caught' && G.lastCatch) drawCatchCard();
  if (G.mode === 'dayend') drawDayEnd();
  if (G.overlay === 'shop') drawShop();
  if (G.overlay === 'log') drawLog();
  if (G.overlay === 'pause') drawPause();
}

function drawSky(t, skyTop, horizon, sunColor) {
  const grad = ctx.createLinearGradient(0, 0, 0, SURFACE);
  grad.addColorStop(0, skyTop);
  grad.addColorStop(1, horizon);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, SURFACE);

  // Stars fade in as the day dies.
  if (t > 0.8) {
    ctx.fillStyle = `rgba(255,255,255,${(t - 0.8) * 3.2})`;
    for (let i = 0; i < 70; i++) {
      const x = (i * 173.3) % W;
      const y = (i * 97.7) % 260;
      ctx.fillRect(x, y, 2, 2);
    }
  }

  // Sun arcs from the left pines to the right cliff, then a pale moon.
  const sunX = lerp(170, 1110, t);
  const sunY = SURFACE - 60 - Math.sin(t * Math.PI) * 270;
  const glow = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 150);
  glow.addColorStop(0, sunColor);
  glow.addColorStop(1, 'transparent');
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = glow;
  ctx.fillRect(sunX - 160, sunY - 160, 320, 320);
  ctx.globalAlpha = 1;
  ctx.fillStyle = sunColor;
  ctx.beginPath();
  ctx.arc(sunX, sunY, t > 0.97 ? 22 : 34, 0, 6.29);
  ctx.fill();

  // Drifting clouds, tinted by the hour.
  ctx.fillStyle = t > 0.85 ? 'rgba(40,44,80,0.75)' : 'rgba(255,255,255,0.82)';
  for (let i = 0; i < 6; i++) {
    const cx = ((i * 263 + G.clock * (5 + i * 1.7)) % (W + 320)) - 160;
    const cy = 52 + (i % 3) * 46;
    cloud(cx, cy, 0.75 + (i % 3) * 0.28);
  }

  // Layered hills and pine ridges.
  ridge(300, 46, '#2d5a63', 0.55, 11);
  ridge(348, 60, '#1e463f', 0.8, 23);
  pines(0, 392, 13, '#173d33');
  pines(1010, 396, 9, '#14352c');

  // Birds crossing in the morning and afternoon.
  if (t < 0.8) {
    ctx.strokeStyle = 'rgba(20,40,55,0.75)';
    ctx.lineWidth = 2.4;
    for (let i = 0; i < 5; i++) {
      const bx = ((G.clock * 26 + i * 64) % (W + 200)) - 100;
      const by = 96 + Math.sin(G.clock * 2 + i) * 9 + (i % 2) * 22;
      const flap = Math.sin(G.clock * 9 + i * 1.7) * 5;
      ctx.beginPath();
      ctx.moveTo(bx - 11, by + flap);
      ctx.quadraticCurveTo(bx - 3, by - 4, bx, by);
      ctx.quadraticCurveTo(bx + 3, by - 4, bx + 11, by + flap);
      ctx.stroke();
    }
  }
}

function cloud(x, y, s) {
  ctx.beginPath();
  ctx.ellipse(x, y, 58 * s, 20 * s, 0, 0, 6.29);
  ctx.ellipse(x - 34 * s, y + 6 * s, 36 * s, 15 * s, 0, 0, 6.29);
  ctx.ellipse(x + 38 * s, y + 5 * s, 40 * s, 16 * s, 0, 0, 6.29);
  ctx.ellipse(x + 4 * s, y - 13 * s, 38 * s, 18 * s, 0, 0, 6.29);
  ctx.fill();
}

function ridge(baseY, amp, color, alpha, seedOff) {
  ctx.fillStyle = color;
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.moveTo(0, SURFACE);
  for (let x = 0; x <= W; x += 32) {
    const y = baseY - Math.abs(Math.sin(x * 0.004 + seedOff)) * amp - Math.sin(x * 0.013 + seedOff * 2) * 14;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(W, SURFACE);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;
}

function pines(startX, baseY, count, color) {
  ctx.fillStyle = color;
  for (let i = 0; i < count; i++) {
    const x = startX + i * 30 + ((i * 37) % 13);
    const hgt = 52 + ((i * 53) % 44);
    ctx.fillRect(x - 2.5, baseY - 12, 5, 14);
    for (let tier = 0; tier < 3; tier++) {
      const wdt = 30 - tier * 7;
      const y = baseY - 10 - tier * (hgt / 3.4);
      ctx.beginPath();
      ctx.moveTo(x - wdt / 2, y);
      ctx.lineTo(x + wdt / 2, y);
      ctx.lineTo(x, y - hgt / 2.6);
      ctx.closePath();
      ctx.fill();
    }
  }
}

function drawWater(t, waterTop, waterDeep, horizon) {
  const grad = ctx.createLinearGradient(0, SURFACE, 0, H);
  grad.addColorStop(0, waterTop);
  grad.addColorStop(1, waterDeep);
  ctx.fillStyle = grad;
  ctx.fillRect(0, SURFACE, W, H - SURFACE);

  // Sun glitter path on the surface.
  const sunX = lerp(170, 1110, t);
  ctx.fillStyle = horizon;
  for (let i = 0; i < 46; i++) {
    const y = SURFACE + 5 + (i * 37) % 120;
    const spread = 26 + (y - SURFACE) * 0.85;
    const x = sunX + Math.sin(i * 12.9 + G.clock * 1.8) * spread;
    ctx.globalAlpha = 0.16 + 0.13 * Math.sin(G.clock * 3 + i * 2.1);
    ctx.fillRect(x - 14 - (i % 4) * 7, y, 28 + (i % 4) * 14, 2.4);
  }
  ctx.globalAlpha = 1;

  // Light rays slanting into the depths.
  ctx.fillStyle = 'rgba(255,244,200,0.05)';
  for (let i = 0; i < 5; i++) {
    const x = 460 + i * 175 + Math.sin(G.clock * 0.4 + i) * 16;
    ctx.beginPath();
    ctx.moveTo(x, SURFACE);
    ctx.lineTo(x + 54, SURFACE);
    ctx.lineTo(x + 150, H);
    ctx.lineTo(x + 40, H);
    ctx.closePath();
    ctx.fill();
  }

  // Depth-zone markers: three buoys naming the water you are casting into.
  const zones = [[520, 'SHALLOWS'], [785, 'MID-WATER'], [1080, 'DEEP SHELF']];
  ctx.textAlign = 'center';
  for (const [x, label] of zones) {
    const bobY = SURFACE + Math.sin(G.clock * 2 + x) * 2.4;
    ctx.fillStyle = '#e4572e';
    ctx.beginPath();
    ctx.arc(x, bobY - 4, 7, 0, 6.29);
    ctx.fill();
    ctx.fillStyle = '#fff7e8';
    ctx.fillRect(x - 7, bobY - 6, 14, 3.4);
    ctx.font = '700 12px Georgia, serif';
    ctx.fillStyle = 'rgba(240,250,255,0.78)';
    ctx.fillText(label, x, SURFACE + 26);
    ctx.strokeStyle = 'rgba(255,255,255,0.13)';
    ctx.setLineDash([3, 7]);
    ctx.beginPath();
    ctx.moveTo(x + 130, SURFACE + 8);
    ctx.lineTo(x + 130, H - 14);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Seabed, stones, weed and reeds.
  ctx.fillStyle = 'rgba(8,34,48,0.55)';
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 40) ctx.lineTo(x, H - 26 - Math.sin(x * 0.011 + 4) * 13);
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fill();
  for (let i = 0; i < 26; i++) {
    const x = 390 + (i * 127) % 850;
    const sway = Math.sin(G.clock * 1.3 + i * 1.9) * 7;
    ctx.strokeStyle = i % 3 ? 'rgba(46,139,110,0.8)' : 'rgba(90,169,162,0.85)';
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(x, H - 30);
    ctx.quadraticCurveTo(x + sway * 0.4, H - 78, x + sway, H - 112 - (i % 4) * 13);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(120,140,150,0.5)';
  for (let i = 0; i < 12; i++) {
    ctx.beginPath();
    ctx.ellipse(420 + (i * 211) % 800, H - 34 - (i % 3) * 6, 17 + (i % 4) * 6, 8, 0, 0, 6.29);
    ctx.fill();
  }

  // Ambient fish, then the one that matters.
  for (const fish of ambient) {
    const y = fish.y + Math.sin(G.clock * 1.8 + fish.wob) * 7;
    drawFish(fish.x, y, 44 * fish.size, fish.dir, fish.species, 0.5);
  }
  if (G.mode === 'waiting' && G.shadow) {
    const s = G.shadow;
    drawFish(s.x, s.y, 58 + s.species.rarity * 9, s.x < (G.bobber?.x ?? 0) ? 1 : -1, s.species, 0.92);
  }
  if (G.mode === 'fight' && G.fight) {
    const f = G.fight;
    const dir = f.phase === 'surge' ? f.surgeDir : (f.fishX > 430 ? -1 : 1);
    drawFish(f.fishX, f.fishY, 62 + Math.min(46, f.kg * 6), dir, f.species, 1, true);
    if (f.phase === 'telegraph') {
      ctx.font = '900 30px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffdf6b';
      ctx.fillText('!', f.fishX, f.fishY - 52);
    }
  }

  // Surface line and ripples.
  ctx.strokeStyle = 'rgba(235,250,255,0.65)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = 0; x <= W; x += 16) {
    const y = SURFACE + Math.sin(x * 0.03 + G.clock * 2.2) * 1.8;
    if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  for (const r of G.ripples) {
    ctx.strokeStyle = `rgba(240,252,255,${0.55 * (1 - r.age / 1.6)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(r.x, SURFACE + 3, r.r, r.r * 0.24, 0, 0, 6.29);
    ctx.stroke();
  }

  // Lily pads near the dock.
  for (let i = 0; i < 5; i++) {
    const x = 392 + i * 44 + Math.sin(G.clock + i) * 3;
    ctx.fillStyle = '#2e7d5b';
    ctx.beginPath();
    ctx.ellipse(x, SURFACE + 6 + (i % 2) * 9, 17, 5.5, 0, 0.4, 5.9);
    ctx.fill();
    if (i === 2) {
      ctx.fillStyle = '#f7a8c4';
      ctx.beginPath();
      ctx.arc(x + 4, SURFACE + 1, 5, 0, 6.29);
      ctx.fill();
    }
  }

  // Fireflies once the light goes.
  if (t > 0.72) {
    for (let i = 0; i < 26; i++) {
      const x = 360 + ((i * 167 + Math.sin(G.clock * 0.7 + i * 2.4) * 40) % 880);
      const y = 360 + ((i * 71) % 130) + Math.cos(G.clock * 1.1 + i) * 12;
      const glow = 0.35 + 0.65 * Math.abs(Math.sin(G.clock * 1.6 + i * 1.3));
      ctx.fillStyle = `rgba(255,225,130,${glow * (t - 0.72) * 3})`;
      ctx.beginPath();
      ctx.arc(x, y, 2.4, 0, 6.29);
      ctx.fill();
    }
  }
}

// A fish drawn from its species card: body plan, colours, markings, crown.
function drawFish(x, y, size, dir, species, alpha, thrash = false) {
  const wiggle = Math.sin(G.clock * (thrash ? 15 : 6) + x * 0.02) * (thrash ? 0.22 : 0.1);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(dir, 1);
  ctx.rotate(wiggle * 0.4);
  ctx.globalAlpha = alpha;
  const len = size;
  const depthRatio = { slim: 0.3, deep: 0.46, long: 0.24, round: 0.56, eel: 0.17 }[species.shape] || 0.36;
  const hgt = len * depthRatio;

  // Tail.
  ctx.fillStyle = species.fin;
  ctx.beginPath();
  ctx.moveTo(-len * 0.42, 0);
  ctx.lineTo(-len * 0.68, -hgt * 0.72 + wiggle * len * 0.24);
  ctx.lineTo(-len * 0.6, 0);
  ctx.lineTo(-len * 0.68, hgt * 0.72 + wiggle * len * 0.24);
  ctx.closePath();
  ctx.fill();

  // Body.
  const grad = ctx.createLinearGradient(0, -hgt, 0, hgt);
  grad.addColorStop(0, species.body);
  grad.addColorStop(0.72, species.body);
  grad.addColorStop(1, species.belly);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(-len * 0.48, 0);
  ctx.quadraticCurveTo(-len * 0.1, -hgt, len * 0.34, -hgt * 0.52);
  ctx.quadraticCurveTo(len * 0.52, -hgt * 0.1, len * 0.52, 0);
  ctx.quadraticCurveTo(len * 0.52, hgt * 0.14, len * 0.32, hgt * 0.56);
  ctx.quadraticCurveTo(-len * 0.12, hgt, -len * 0.48, 0);
  ctx.fill();

  // Dorsal fin.
  ctx.fillStyle = species.fin;
  ctx.beginPath();
  ctx.moveTo(-len * 0.18, -hgt * 0.78);
  ctx.quadraticCurveTo(len * 0.02, -hgt * 1.35, len * 0.22, -hgt * 0.62);
  ctx.quadraticCurveTo(0, -hgt * 0.7, -len * 0.18, -hgt * 0.78);
  ctx.fill();

  ctx.save();
  ctx.clip();
  if (species.stripes) {
    ctx.fillStyle = 'rgba(70,35,15,0.45)';
    for (let i = 0; i < 4; i++) ctx.fillRect(-len * 0.3 + i * len * 0.17, -hgt, len * 0.07, hgt * 2);
  }
  if (species.spots) {
    ctx.fillStyle = 'rgba(40,26,18,0.5)';
    for (let i = 0; i < 9; i++) {
      ctx.beginPath();
      ctx.arc(-len * 0.34 + (i % 5) * len * 0.17, -hgt * 0.4 + Math.floor(i / 5) * hgt * 0.62, len * 0.035, 0, 6.29);
      ctx.fill();
    }
  }
  if (species.patches) {
    ctx.fillStyle = species.fin;
    ctx.beginPath();
    ctx.ellipse(-len * 0.08, -hgt * 0.3, len * 0.2, hgt * 0.55, 0.4, 0, 6.29);
    ctx.ellipse(len * 0.3, hgt * 0.25, len * 0.13, hgt * 0.4, -0.3, 0, 6.29);
    ctx.fill();
  }
  if (species.plates) {
    ctx.strokeStyle = 'rgba(30,40,55,0.55)';
    ctx.lineWidth = 2.4;
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.moveTo(-len * 0.36 + i * len * 0.18, -hgt * 0.7);
      ctx.lineTo(-len * 0.36 + i * len * 0.18, hgt * 0.7);
      ctx.stroke();
    }
  }
  ctx.restore();

  // Gill, eye, mouth, whiskers, crown.
  ctx.strokeStyle = 'rgba(0,0,0,0.28)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(len * 0.3, 0, hgt * 0.62, -1.1, 1.1);
  ctx.stroke();
  ctx.fillStyle = '#10222e';
  ctx.beginPath();
  ctx.arc(len * 0.38, -hgt * 0.22, Math.max(2.2, len * 0.045), 0, 6.29);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(len * 0.395, -hgt * 0.27, Math.max(0.9, len * 0.016), 0, 6.29);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath();
  ctx.arc(len * 0.5, hgt * 0.08, len * 0.05, 0.4, 2.4);
  ctx.stroke();
  if (species.whiskers) {
    ctx.strokeStyle = species.belly;
    ctx.lineWidth = 2;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(len * 0.48, hgt * 0.16 * s);
      ctx.quadraticCurveTo(len * 0.66, hgt * 0.3 * s, len * 0.6, hgt * 0.62 * s);
      ctx.stroke();
    }
  }
  if (species.crown) {
    ctx.fillStyle = '#ffe45e';
    ctx.strokeStyle = '#d9930d';
    ctx.lineWidth = 1.6;
    const cx = len * 0.3;
    const cy = -hgt * 0.72;
    ctx.beginPath();
    ctx.moveTo(cx - 13, cy);
    ctx.lineTo(cx - 13, cy - 13);
    ctx.lineTo(cx - 5, cy - 5);
    ctx.lineTo(cx, cy - 17);
    ctx.lineTo(cx + 5, cy - 5);
    ctx.lineTo(cx + 13, cy - 13);
    ctx.lineTo(cx + 13, cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function drawDock(t) {
  // Rocky bank behind the planks.
  ctx.fillStyle = '#274b4a';
  ctx.beginPath();
  ctx.moveTo(0, SURFACE + 30);
  ctx.lineTo(0, 330);
  ctx.quadraticCurveTo(120, 300, 250, 348);
  ctx.quadraticCurveTo(330, 378, DOCK_END + 26, SURFACE + 30);
  ctx.closePath();
  ctx.fill();

  // Posts going into the water.
  ctx.fillStyle = '#4a3421';
  for (const x of [70, 190, 322]) ctx.fillRect(x, 396, 15, 128);

  // Plank deck.
  for (let i = 0; i < 9; i++) {
    ctx.fillStyle = i % 2 ? '#8a5a33' : '#7c4f2b';
    ctx.fillRect(18 + i * 37, 392, 34, 15);
  }
  ctx.fillStyle = '#5d3c20';
  ctx.fillRect(14, 407, DOCK_END, 8);

  // Stall awning and crates on the left: where the day is sold.
  ctx.fillStyle = '#5d3c20';
  ctx.fillRect(38, 300, 8, 94);
  ctx.fillRect(150, 300, 8, 94);
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = i % 2 ? '#e4572e' : '#f7ede2';
    ctx.beginPath();
    ctx.moveTo(24 + i * 24, 302);
    ctx.lineTo(48 + i * 24, 302);
    ctx.lineTo(42 + i * 24, 272);
    ctx.lineTo(30 + i * 24, 272);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#a9743f';
  ctx.fillRect(44, 356, 52, 36);
  ctx.fillRect(104, 364, 44, 28);
  ctx.strokeStyle = '#6e4a26';
  ctx.lineWidth = 2.4;
  ctx.strokeRect(44, 356, 52, 36);
  ctx.strokeRect(104, 364, 44, 28);
  ctx.font = '700 13px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffe9c9';
  ctx.fillText('FISH STALL', 98, 336);

  // Bucket of the day's catch beside the angler.
  ctx.fillStyle = '#3d6e8f';
  ctx.beginPath();
  ctx.moveTo(196, 392);
  ctx.lineTo(202, 362);
  ctx.lineTo(232, 362);
  ctx.lineTo(238, 392);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#7fc4de';
  ctx.beginPath();
  ctx.ellipse(217, 362, 15, 4, 0, 0, 6.29);
  ctx.fill();
  if (G.caught.length > 0) {
    drawFish(217, 358, 25, 1, G.caught[G.caught.length - 1].species, 1);
  }

  // Two lantern posts; they take over as the light fails.
  for (const x of [176, 336]) {
    ctx.fillStyle = '#3c2a18';
    ctx.fillRect(x - 3, 292, 6, 102);
    const lit = clamp((t - 0.55) * 2.4, 0.12, 1);
    const glow = ctx.createRadialGradient(x, 282, 2, x, 282, 74);
    glow.addColorStop(0, `rgba(255,196,86,${0.75 * lit})`);
    glow.addColorStop(1, 'transparent');
    ctx.fillStyle = glow;
    ctx.fillRect(x - 78, 204, 156, 156);
    ctx.fillStyle = '#2b1d10';
    ctx.fillRect(x - 10, 266, 20, 30);
    ctx.fillStyle = `rgba(255,214,120,${0.35 + lit * 0.65})`;
    ctx.fillRect(x - 6.5, 271, 13, 20);
    ctx.fillStyle = '#2b1d10';
    ctx.beginPath();
    ctx.moveTo(x - 13, 266);
    ctx.lineTo(x + 13, 266);
    ctx.lineTo(x, 254);
    ctx.closePath();
    ctx.fill();
  }
}

function drawAngler() {
  const x = 262;
  const feet = 392;
  const breathe = Math.sin(G.clock * 2.1) * 1.6;
  const lean = G.charging ? -G.charge * 7 : G.mode === 'fight' ? 6 + rodBend() * 7 : 2;

  // Legs and boots.
  ctx.fillStyle = '#33475b';
  ctx.fillRect(x - 13, feet - 46, 11, 44);
  ctx.fillRect(x + 4, feet - 46, 11, 44);
  ctx.fillStyle = '#2b1d10';
  ctx.fillRect(x - 16, feet - 6, 17, 7);
  ctx.fillRect(x + 3, feet - 6, 17, 7);

  // Coat.
  ctx.fillStyle = '#c65d3b';
  ctx.beginPath();
  ctx.moveTo(x - 19 + lean * 0.4, feet - 44);
  ctx.quadraticCurveTo(x - 22 + lean, feet - 96 + breathe, x - 6 + lean, feet - 104 + breathe);
  ctx.lineTo(x + 15 + lean, feet - 102 + breathe);
  ctx.quadraticCurveTo(x + 22 + lean * 0.5, feet - 70, x + 18, feet - 44);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#a34a2c';
  ctx.fillRect(x - 2 + lean * 0.7, feet - 102 + breathe, 4, 56);

  // Head, hat and scarf.
  const hy = feet - 118 + breathe;
  ctx.fillStyle = '#f2c49b';
  ctx.beginPath();
  ctx.arc(x + 4 + lean, hy, 14.5, 0, 6.29);
  ctx.fill();
  ctx.fillStyle = '#e8b23a';
  ctx.beginPath();
  ctx.ellipse(x + 4 + lean, hy - 9, 24, 6.5, -0.08, 0, 6.29);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x + 4 + lean, hy - 10, 13.5, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = '#2e7d5b';
  ctx.fillRect(x - 8 + lean, hy + 11, 26, 8);
  ctx.fillStyle = '#10222e';
  ctx.beginPath();
  ctx.arc(x + 13 + lean, hy - 1, 2, 0, 6.29);
  ctx.fill();

  // Arms to the rod handle.
  const handX = x + 34 + lean;
  const handY = feet - 84 + breathe;
  ctx.strokeStyle = '#c65d3b';
  ctx.lineWidth = 11;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x + 12 + lean, feet - 94 + breathe);
  ctx.quadraticCurveTo(x + 30 + lean, feet - 76, handX, handY);
  ctx.stroke();
  ctx.fillStyle = '#f2c49b';
  ctx.beginPath();
  ctx.arc(handX, handY, 6, 0, 6.29);
  ctx.fill();

  // The rod itself, bending with charge and tension.
  const tip = rodTip();
  const bend = rodBend();
  ctx.strokeStyle = '#6e4a26';
  ctx.lineWidth = 4.4;
  ctx.beginPath();
  ctx.moveTo(handX - 12, handY + 9);
  ctx.quadraticCurveTo(
    lerp(handX, tip.x, 0.55),
    lerp(handY, tip.y, 0.55) - 22 + bend * 58,
    tip.x, tip.y,
  );
  ctx.stroke();
  ctx.strokeStyle = '#8a5a33';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(lerp(handX, tip.x, 0.62), lerp(handY, tip.y, 0.62) - 14 + bend * 44);
  ctx.quadraticCurveTo(lerp(handX, tip.x, 0.85), lerp(handY, tip.y, 0.85) + bend * 30, tip.x, tip.y);
  ctx.stroke();
  // Reel.
  ctx.fillStyle = '#d9dee3';
  ctx.beginPath();
  ctx.arc(handX - 4, handY + 12, 7, 0, 6.29);
  ctx.fill();
  ctx.strokeStyle = '#5d6b76';
  ctx.lineWidth = 2;
  ctx.stroke();
}

function drawLineAndBobber() {
  const tip = rodTip();
  if (!G.bobber) {
    // Idle line hangs from the tip with the hook swaying.
    const sway = Math.sin(G.clock * 1.9) * 9;
    ctx.strokeStyle = 'rgba(245,250,252,0.8)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.quadraticCurveTo(tip.x + 26 + sway, tip.y + 52, tip.x + 34 + sway, tip.y + 96);
    ctx.stroke();
    ctx.fillStyle = '#e4572e';
    ctx.beginPath();
    ctx.arc(tip.x + 34 + sway, tip.y + 100, 5, 0, 6.29);
    ctx.fill();
    ctx.fillStyle = '#fff7e8';
    ctx.fillRect(tip.x + 29 + sway, tip.y + 98, 10, 3.4);
    return;
  }
  const b = G.bobber;
  ctx.strokeStyle = G.mode === 'fight' && G.fight && G.fight.tension > 0.84
    ? 'rgba(255,120,90,0.95)' : 'rgba(245,250,252,0.88)';
  ctx.lineWidth = G.mode === 'fight' ? 2 : 1.6;
  ctx.beginPath();
  ctx.moveTo(tip.x, tip.y);
  const sag = G.mode === 'fight' ? 6 : 42;
  ctx.quadraticCurveTo((tip.x + b.x) / 2, Math.min(tip.y, b.y) + sag, b.x, b.y - 4);
  ctx.stroke();
  if (G.mode === 'waiting' || G.mode === 'fight') {
    // Leader down to the hook under the bobber.
    ctx.strokeStyle = 'rgba(245,250,252,0.5)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(b.x, b.y + 4);
    ctx.lineTo(b.x + Math.sin(G.clock * 2.2) * 5, b.y + 58);
    ctx.stroke();
  }
  // Bobber.
  ctx.fillStyle = '#e4572e';
  ctx.beginPath();
  ctx.arc(b.x, b.y, 8, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = '#fff7e8';
  ctx.beginPath();
  ctx.arc(b.x, b.y, 8, 0, Math.PI);
  ctx.fill();
  ctx.strokeStyle = 'rgba(90,40,20,0.5)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(b.x, b.y, 8, 0, 6.29);
  ctx.stroke();
  ctx.fillStyle = '#ffd166';
  ctx.fillRect(b.x - 1.6, b.y - 17, 3.2, 10);

  if (G.biteWindow > 0) {
    const pulse = 1 + Math.sin(G.clock * 18) * 0.14;
    ctx.save();
    ctx.translate(b.x, b.y - 56);
    ctx.scale(pulse, pulse);
    ctx.font = '900 34px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffdf6b';
    ctx.strokeStyle = 'rgba(90,40,0,0.85)';
    ctx.lineWidth = 5;
    ctx.strokeText('BITE!', 0, 0);
    ctx.fillText('BITE!', 0, 0);
    ctx.restore();
  }
}

function drawParticles() {
  for (const p of G.particles) {
    const fade = 1 - p.age / p.life;
    ctx.fillStyle = p.kind === 'drop' ? `rgba(220,244,255,${fade * 0.9})` : `rgba(255,214,110,${fade})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r * fade + 0.6, 0, 6.29);
    ctx.fill();
  }
  ctx.textAlign = 'center';
  for (const f of G.floaters) {
    ctx.globalAlpha = 1 - f.age / 1.8;
    ctx.font = '900 25px Georgia, serif';
    ctx.fillStyle = f.color;
    ctx.strokeStyle = 'rgba(60,35,0,0.8)';
    ctx.lineWidth = 4;
    ctx.strokeText(f.text, f.x, f.y);
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------------- HUD
function panel(x, y, w, h, radius = 18) {
  ctx.fillStyle = 'rgba(9,32,46,0.88)';
  ctx.strokeStyle = 'rgba(255,209,102,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fill();
  ctx.stroke();
}

function drawHud() {
  if (G.mode === 'title') return;
  panel(16, 14, 470, 58, 14);
  ctx.textAlign = 'left';
  ctx.font = '900 24px Georgia, serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText(`${G.coins} coins`, 34, 51);
  ctx.font = '700 19px Georgia, serif';
  ctx.fillStyle = '#eaf6fb';
  const kg = G.caught.reduce((s, c) => s + c.kg, 0);
  ctx.fillText(`Caught ${G.caught.length}  ·  ${kg.toFixed(1)} kg`, 196, 50);
  if (G.combo >= 2) {
    ctx.fillStyle = '#ffb703';
    ctx.fillText(`Combo x${G.combo}`, 392, 50);
  }

  // Day clock: a sun sliding along its arc.
  panel(516, 14, 330, 58, 14);
  const t = clamp(G.time / DAY_SECONDS, 0, 1);
  ctx.strokeStyle = 'rgba(234,246,251,0.4)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(548, 56);
  ctx.quadraticCurveTo(681, 14, 814, 56);
  ctx.stroke();
  ctx.fillStyle = '#ffd166';
  ctx.beginPath();
  ctx.arc(lerp(548, 814, t), 56 - Math.sin(t * Math.PI) * 21, 8, 0, 6.29);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.font = '900 20px Georgia, serif';
  ctx.fillStyle = '#eaf6fb';
  ctx.fillText(phaseName(), 681, 65);

  const buttons = [['SHOP  B', 1010], ['LOG  L', 1106], ['II  P', 1190]];
  for (const [label, bx] of buttons) {
    panel(bx, 14, 80, 38, 10);
    ctx.font = '800 14px Georgia, serif';
    ctx.fillStyle = '#eaf6fb';
    ctx.fillText(label, bx + 40, 38);
  }

  // Context hint along the bottom.
  const hint = hintText();
  if (hint) {
    ctx.font = '700 19px Georgia, serif';
    const wdt = ctx.measureText(hint).width + 44;
    panel((W - wdt) / 2, H - 54, wdt, 40, 12);
    ctx.fillStyle = '#f4fbff';
    ctx.fillText(hint, W / 2, H - 27);
  }
  if (G.messageT > 0 && G.message) {
    ctx.font = '800 21px Georgia, serif';
    const wdt = ctx.measureText(G.message).width + 48;
    panel((W - wdt) / 2, 84, wdt, 42, 12);
    ctx.fillStyle = '#ffe9b8';
    ctx.fillText(G.message, W / 2, 112);
  }

  if (G.mode === 'idle' && G.charging) drawChargeMeter();
  if (G.mode === 'fight' && G.fight) drawFightMeters();
  drawCatchFeed();
}

function hintText() {
  if (G.overlay === 'shop') return 'Click a price or press 1–4 to buy · B to close';
  if (G.overlay === 'log') return 'Your log book · L to close';
  if (G.overlay === 'pause') return 'Paused · P to keep fishing';
  switch (G.mode) {
    case 'idle': return G.charging ? 'Release to cast — farther is deeper!' : 'Hold SPACE or mouse to charge a cast · ←/→ aim';
    case 'flying': return 'There it goes…';
    case 'waiting': return G.biteWindow > 0 ? 'NOW! Press SPACE to hook it!' : 'Watch the bobber. Nibbles lie; the BITE does not.';
    case 'fight': return G.fight?.phase === 'surge' ? 'SURGE! Let go of the reel!' : 'Hold to reel · release when it surges';
    case 'caught': return 'Press SPACE to cast again';
    default: return '';
  }
}

function drawChargeMeter() {
  const x = 430;
  const y = 640;
  const wdt = 420;
  panel(x - 16, y - 38, wdt + 32, 66, 12);
  ctx.textAlign = 'left';
  ctx.font = '800 14px Georgia, serif';
  ctx.fillStyle = '#eaf6fb';
  ctx.fillText('CAST POWER', x, y - 16);
  const grad = ctx.createLinearGradient(x, 0, x + wdt, 0);
  grad.addColorStop(0, '#7fd08c');
  grad.addColorStop(0.55, '#ffd166');
  grad.addColorStop(1, '#fb8500');
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath();
  ctx.roundRect(x, y - 6, wdt, 16, 8);
  ctx.fill();
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(x, y - 6, Math.max(10, wdt * G.charge), 16, 8);
  ctx.fill();
  ctx.font = '700 13px Georgia, serif';
  ctx.fillStyle = '#cfe8f2';
  ctx.fillText('SHALLOWS', x, y + 24);
  ctx.textAlign = 'center';
  ctx.fillText('MID-WATER', x + wdt * 0.55, y + 24);
  ctx.textAlign = 'right';
  ctx.fillText('DEEP SHELF', x + wdt, y + 24);
}

function drawFightMeters() {
  const f = G.fight;
  panel(430, 554, 560, 104, 14);
  ctx.textAlign = 'left';
  ctx.font = '900 19px Georgia, serif';
  ctx.fillStyle = RARITY_COLORS[f.species.rarity];
  ctx.fillText(`${f.species.name} · ${f.kg.toFixed(2)} kg · ${f.dist.toFixed(1)} m out`, 452, 584);

  // Tension bar with a danger zone at the right end.
  ctx.font = '800 13px Georgia, serif';
  ctx.fillStyle = '#eaf6fb';
  ctx.fillText('LINE TENSION', 452, 608);
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath();
  ctx.roundRect(452, 614, 360, 15, 7);
  ctx.fill();
  ctx.fillStyle = 'rgba(228,64,46,0.55)';
  ctx.fillRect(452 + 360 * 0.84, 614, 360 * 0.16, 15);
  ctx.fillStyle = f.tension > 0.84 ? '#ff5a3c' : f.tension > 0.6 ? '#ffb703' : '#7fd08c';
  ctx.beginPath();
  ctx.roundRect(452, 614, Math.max(9, 360 * clamp(f.tension, 0, 1)), 15, 7);
  ctx.fill();
  if (f.phase === 'surge') {
    ctx.fillStyle = '#ff8a70';
    ctx.font = '900 15px Georgia, serif';
    ctx.fillText('SURGE!', 826, 627);
  } else if (f.phase === 'telegraph') {
    ctx.fillStyle = '#ffdf6b';
    ctx.font = '900 15px Georgia, serif';
    ctx.fillText('about to run…', 826, 627);
  }

  // Fish stamina.
  ctx.font = '800 13px Georgia, serif';
  ctx.fillStyle = '#eaf6fb';
  ctx.fillText('FISH STAMINA', 452, 648);
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath();
  ctx.roundRect(576, 636, 236, 12, 6);
  ctx.fill();
  ctx.fillStyle = '#6db3f2';
  ctx.beginPath();
  ctx.roundRect(576, 636, Math.max(8, 236 * clamp(f.stamina / 1.4, 0, 1)), 12, 6);
  ctx.fill();
}

// The last three catches, pinned under the HUD like a tally board.
function drawCatchFeed() {
  const recent = G.caught.slice(-3).reverse();
  if (!recent.length || G.overlay !== 'none') return;
  panel(16, 84, 252, 34 + recent.length * 30, 12);
  ctx.textAlign = 'left';
  ctx.font = '800 13px Georgia, serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText("TODAY'S TALLY", 32, 106);
  recent.forEach((c, i) => {
    const y = 132 + i * 30;
    drawFish(52, y - 5, 34, 1, c.species, 1);
    ctx.font = '700 14.5px Georgia, serif';
    ctx.fillStyle = '#eaf6fb';
    ctx.fillText(`${c.species.name}`, 82, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffd166';
    ctx.fillText(`${c.coins}c`, 252, y);
    ctx.textAlign = 'left';
  });
}

// ------------------------------------------------------------------ screens
function drawTitle() {
  ctx.fillStyle = 'rgba(6,24,38,0.34)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.font = '900 84px Georgia, serif';
  ctx.fillStyle = '#fff7e8';
  ctx.strokeStyle = 'rgba(60,35,0,0.65)';
  ctx.lineWidth = 8;
  ctx.strokeText('LANTERN COVE', W / 2 + 130, 168);
  ctx.fillText('LANTERN COVE', W / 2 + 130, 168);
  ctx.font = 'italic 700 27px Georgia, serif';
  ctx.fillStyle = '#ffe9b8';
  ctx.fillText('one day of fishing, dawn to dark', W / 2 + 130, 208);

  panel(W / 2 - 90, 244, 600, 252, 20);
  ctx.textAlign = 'left';
  const rows = [
    ['CAST', 'Hold SPACE, release to throw. Farther = deeper, rarer.'],
    ['HOOK', 'Nibbles lie. Strike when BITE! flashes — fast pays 1.5x.'],
    ['REEL', 'Hold to reel. Let go when it surges, or the line snaps.'],
    ['STALL', 'Catches sell by the kilo. B buys gear, L opens the log.'],
    ['DUSK', 'Golden-hour fish pay more. The Lantern King waits deep.'],
  ];
  rows.forEach(([head, body], i) => {
    const y = 292 + i * 42;
    ctx.font = '900 17px Georgia, serif';
    ctx.fillStyle = '#ffd166';
    ctx.fillText(head, W / 2 - 58, y);
    ctx.font = '600 16.5px Georgia, serif';
    ctx.fillStyle = '#eaf6fb';
    ctx.fillText(body, W / 2 + 96, y);
  });
  const pulse = 0.72 + Math.sin(G.clock * 3.4) * 0.28;
  ctx.textAlign = 'center';
  ctx.font = '900 26px Georgia, serif';
  ctx.fillStyle = `rgba(255,209,102,${pulse})`;
  ctx.fillText('Press SPACE to start the day', W / 2 + 130, 556);
}

function drawCatchCard() {
  const c = G.lastCatch;
  const s = c.species;
  panel(452, 176, 470, 300, 22);
  ctx.textAlign = 'center';
  ctx.font = '900 17px Georgia, serif';
  ctx.fillStyle = RARITY_COLORS[s.rarity];
  ctx.fillText(`${RARITY_NAMES[s.rarity].toUpperCase()}${c.perfect ? ' · PERFECT HOOK' : ''}`, 687, 216);
  drawFish(687, 292, 210, 1, s, 1);
  ctx.font = '900 36px Georgia, serif';
  ctx.fillStyle = '#fff7e8';
  ctx.fillText(s.name, 687, 382);
  ctx.font = '700 21px Georgia, serif';
  ctx.fillStyle = '#cfe8f2';
  ctx.fillText(`${c.kg.toFixed(2)} kg · from the ${DEPTH_NAMES[s.depth].toLowerCase()}`, 687, 416);
  ctx.font = '900 25px Georgia, serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText(`Sold at the stall for ${c.coins} coins`, 687, 452);
}

function drawShop() {
  ctx.fillStyle = 'rgba(6,24,38,0.55)';
  ctx.fillRect(0, 0, W, H);
  panel(330, 118, 620, 520, 22);
  ctx.textAlign = 'center';
  ctx.font = '900 38px Georgia, serif';
  ctx.fillStyle = '#fff7e8';
  ctx.fillText('The Dock Stall', 640, 176);
  ctx.font = '700 19px Georgia, serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText(`You have ${G.coins} coins · today's catch has earned ${G.earned}`, 640, 208);
  GEAR.forEach((item, i) => {
    const y = 252 + i * 82;
    const level = G.gear[item.id];
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.beginPath();
    ctx.roundRect(362, y, 556, 66, 13);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.font = '900 21px Georgia, serif';
    ctx.fillStyle = '#eaf6fb';
    ctx.fillText(`${i + 1}. ${item.name}`, 386, y + 30);
    ctx.font = '600 15.5px Georgia, serif';
    ctx.fillStyle = '#a9c9d8';
    ctx.fillText(item.blurb, 386, y + 54);
    // Level pips.
    for (let p = 0; p < 3; p++) {
      ctx.fillStyle = p < level ? '#ffd166' : 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.arc(664 + p * 24, y + 34, 8, 0, 6.29);
      ctx.fill();
    }
    const maxed = level >= 3;
    const price = maxed ? null : item.prices[level];
    const afford = !maxed && G.coins >= price;
    ctx.fillStyle = maxed ? 'rgba(127,208,140,0.85)' : afford ? '#e8a33d' : 'rgba(120,130,140,0.7)';
    ctx.beginPath();
    ctx.roundRect(760, y + 8, 140, 50, 11);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.font = '900 19px Georgia, serif';
    ctx.fillStyle = '#1d2b12';
    ctx.fillText(maxed ? 'TOP QUALITY' : `${price} coins`, 830, y + 40);
  });
  ctx.font = '700 16px Georgia, serif';
  ctx.fillStyle = '#a9c9d8';
  ctx.fillText('The stallkeeper nods. "Dusk fish pay best, friend."', 640, 614);
}

function drawLog() {
  ctx.fillStyle = 'rgba(6,24,38,0.55)';
  ctx.fillRect(0, 0, W, H);
  panel(270, 96, 740, 540, 22);
  ctx.textAlign = 'center';
  ctx.font = '900 38px Georgia, serif';
  ctx.fillStyle = '#fff7e8';
  ctx.fillText('Log Book', 640, 152);
  const found = new Set(G.caught.map((c) => c.species.id)).size;
  ctx.font = '700 18px Georgia, serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText(`${found} of ${SPECIES.length} species found · ${G.caught.length} fish · ${G.earned} coins earned`, 640, 184);
  SPECIES.forEach((s, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const x = 306 + col * 244;
    const y = 214 + row * 104;
    const mine = G.caught.filter((c) => c.species.id === s.id);
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.beginPath();
    ctx.roundRect(x, y, 228, 92, 12);
    ctx.fill();
    if (mine.length) {
      drawFish(x + 56, y + 36, 72, 1, s, 1);
      ctx.textAlign = 'left';
      ctx.font = '900 16.5px Georgia, serif';
      ctx.fillStyle = RARITY_COLORS[s.rarity];
      ctx.fillText(s.name, x + 104, y + 30);
      ctx.font = '700 14.5px Georgia, serif';
      ctx.fillStyle = '#eaf6fb';
      const best = Math.max(...mine.map((c) => c.kg));
      ctx.fillText(`x${mine.length} · best ${best.toFixed(2)} kg`, x + 104, y + 54);
      ctx.fillStyle = '#a9c9d8';
      ctx.fillText(DEPTH_NAMES[s.depth], x + 104, y + 76);
    } else {
      drawFish(x + 56, y + 36, 72, 1, s, 0.16);
      ctx.textAlign = 'left';
      ctx.font = '900 16.5px Georgia, serif';
      ctx.fillStyle = '#7d97a6';
      ctx.fillText('???', x + 104, y + 30);
      ctx.font = '700 14.5px Georgia, serif';
      ctx.fillText(`${DEPTH_NAMES[s.depth]} · ${['dawn', 'midday', 'dusk'][s.hours[0]]}`, x + 104, y + 54);
      ctx.fillStyle = RARITY_COLORS[s.rarity];
      ctx.fillText(RARITY_NAMES[s.rarity], x + 104, y + 76);
    }
  });
}

function drawPause() {
  ctx.fillStyle = 'rgba(6,24,38,0.55)';
  ctx.fillRect(0, 0, W, H);
  panel(440, 250, 400, 190, 20);
  ctx.textAlign = 'center';
  ctx.font = '900 40px Georgia, serif';
  ctx.fillStyle = '#fff7e8';
  ctx.fillText('Paused', 640, 322);
  ctx.font = '700 18px Georgia, serif';
  ctx.fillStyle = '#cfe8f2';
  ctx.fillText('The cove waits. Press P to keep fishing.', 640, 362);
  ctx.fillText('M sound · B stall · L log book', 640, 396);
}

function dayGrade() {
  if (G.earned >= 900) return ['S', 'A legend of the cove. The stallkeeper frames your tally.'];
  if (G.earned >= 600) return ['A', 'A fine day. The lanterns burn a little brighter for you.'];
  if (G.earned >= 380) return ['B', 'A good honest day on the dock.'];
  if (G.earned >= 200) return ['C', 'Supper is sorted, at least.'];
  return ['D', 'The fish keep their secrets today. Tomorrow, then.'];
}

function drawDayEnd() {
  ctx.fillStyle = 'rgba(6,18,34,0.45)';
  ctx.fillRect(0, 0, W, H);
  panel(360, 92, 560, 540, 24);
  ctx.textAlign = 'center';
  ctx.font = '900 42px Georgia, serif';
  ctx.fillStyle = '#fff7e8';
  ctx.fillText('The Day Is Done', 640, 156);
  const [grade, verdict] = dayGrade();
  ctx.font = '900 92px Georgia, serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText(grade, 640, 262);
  ctx.font = 'italic 700 19px Georgia, serif';
  ctx.fillStyle = '#ffe9b8';
  ctx.fillText(verdict, 640, 300);

  const kg = G.caught.reduce((s, c) => s + c.kg, 0);
  const best = G.caught.reduce((a, c) => (c.kg > (a?.kg ?? 0) ? c : a), null);
  const found = new Set(G.caught.map((c) => c.species.id)).size;
  const lines = [
    ['Fish caught', `${G.caught.length} (${kg.toFixed(1)} kg)`],
    ['Coins earned', `${G.earned}`],
    ['Species found', `${found} of ${SPECIES.length}`],
    ['Best catch', best ? `${best.species.name}, ${best.kg.toFixed(2)} kg` : '—'],
    ['Longest combo', `x${G.bestCombo}`],
  ];
  lines.forEach(([label, value], i) => {
    const y = 352 + i * 40;
    ctx.textAlign = 'left';
    ctx.font = '700 19px Georgia, serif';
    ctx.fillStyle = '#a9c9d8';
    ctx.fillText(label, 440, y);
    ctx.textAlign = 'right';
    ctx.font = '900 20px Georgia, serif';
    ctx.fillStyle = '#eaf6fb';
    ctx.fillText(value, 840, y);
  });
  if (best) drawFish(640, 566, 120, 1, best.species, 1);
  ctx.textAlign = 'center';
  ctx.font = '900 22px Georgia, serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText('Press SPACE for a new dawn', 640, 618);
}

// ------------------------------------------------------------- staged shots
// ?shot=fight|cast|shop|title builds a deterministic scene for screenshots.
function stageShot(name) {
  const byId = (id) => SPECIES.find((s) => s.id === id);
  const seedCatch = (id, kg, coins, perfect = false) =>
    G.caught.push({ species: byId(id), kg, coins, perfect });
  if (name === 'title') {
    G.time = DAY_SECONDS * 0.08;
    return;
  }
  G.started = true;
  if (name === 'fight') {
    G.time = DAY_SECONDS * 0.86;
    G.coins = 214;
    G.earned = 189;
    G.combo = 3;
    seedCatch('trout', 1.42, 48, true);
    seedCatch('carp', 2.35, 52);
    seedCatch('bream', 1.18, 33);
    G.bobber = { x: 838, y: SURFACE, depth: 2, bob: 0 };
    G.mode = 'fight';
    G.fight = {
      species: byId('king'), kg: 6.84, perfect: true,
      dist: 10.2, maxDist: 17.2, stamina: 0.82, tension: 0.58,
      phase: 'surge', phaseT: 9, surgeDir: 1,
      fishX: 838, fishY: SURFACE - 66, leap: 0.5, slackT: 0, creakT: 0,
    };
    say('The Lantern King! Hold to reel — ease off when it surges!');
  } else if (name === 'cast') {
    G.time = DAY_SECONDS * 0.44;
    G.coins = 96;
    G.earned = 71;
    seedCatch('perch', 0.62, 11);
    seedCatch('koi', 1.35, 86, true);
    G.bobber = { x: 742, y: SURFACE, depth: 1, bob: 1 };
    G.shadow = { species: byId('trout'), x: 700, y: SURFACE + 78, approach: 0.9 };
    G.mode = 'waiting';
    G.biteWindow = 0.8;
    G.biteAge = 0.1;
    ripple(742, 1.7);
    splashAt(742, SURFACE, 10);
    say('BITE! Press SPACE!');
  } else if (name === 'shop') {
    G.time = DAY_SECONDS * 0.68;
    G.coins = 268;
    G.earned = 243;
    G.gear = { rod: 1, line: 1, lure: 0, lamp: 2 };
    seedCatch('minnow', 0.21, 3);
    seedCatch('pike', 2.48, 74);
    seedCatch('sturgeon', 5.1, 265);
    seedCatch('eel', 0.74, 43);
    G.mode = 'idle';
    G.overlay = 'shop';
  } else if (name === 'log') {
    G.time = DAY_SECONDS * 0.55;
    G.coins = 154;
    G.earned = 402;
    seedCatch('minnow', 0.24, 3);
    seedCatch('perch', 0.71, 13);
    seedCatch('carp', 2.9, 64);
    seedCatch('trout', 1.6, 54, true);
    seedCatch('koi', 1.9, 122);
    seedCatch('catfish', 4.2, 160);
    G.mode = 'idle';
    G.overlay = 'log';
  }
}

// --------------------------------------------------------------------- loop
const shot = params.get('shot');
if (shot) stageShot(shot);

let lastTs = performance.now();
function frame(ts) {
  const dt = Math.min(0.05, (ts - lastTs) / 1000);
  lastTs = ts;
  if (!shot || shot === 'title') update(dt);
  else { G.clock += dt; G.messageT = Math.max(0, G.messageT - dt); }
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// A small handle for automated play-tests and screenshot staging.
window.__lanternCove = {
  state: () => ({
    mode: G.mode, overlay: G.overlay, coins: G.coins, earned: G.earned,
    caught: G.caught.length, time: Math.round(G.time), combo: G.combo,
    bite: G.biteWindow > 0,
    fight: G.fight ? { dist: +G.fight.dist.toFixed(2), tension: +G.fight.tension.toFixed(2), phase: G.fight.phase } : null,
  }),
  ready: true,
};
