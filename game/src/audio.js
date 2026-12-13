// Tiny synthesized soundscape: no audio files, everything is oscillators and
// filtered noise made on the spot. Starts on the first user gesture.
let ctx = null;
let master = null;
export let muted = false;

export function wakeAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.5;
  master.connect(ctx.destination);
  startWater();
}

export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.5;
  return muted;
}

function tone(freq, dur, type = 'sine', vol = 0.2, slideTo = null, delay = 0) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  gain.gain.setValueAtTime(0, t0);
  gain.gain.linearRampToValueAtTime(vol, t0 + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

function noiseBurst(dur, filterFreq, vol, delay = 0, sweepTo = null) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(filterFreq, t0);
  if (sweepTo) filter.frequency.exponentialRampToValueAtTime(sweepTo, t0 + dur);
  filter.Q.value = 0.8;
  const gain = ctx.createGain();
  gain.gain.value = vol;
  src.connect(filter).connect(gain).connect(master);
  src.start(t0);
}

// A soft looping lap of water under everything.
function startWater() {
  const len = ctx.sampleRate * 3;
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    last = last * 0.97 + (Math.random() * 2 - 1) * 0.03;
    data[i] = last * 2.4;
  }
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 420;
  const gain = ctx.createGain();
  gain.gain.value = 0.16;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.14;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 0.07;
  lfo.connect(lfoGain).connect(gain.gain);
  src.connect(filter).connect(gain).connect(master);
  src.start();
  lfo.start();
}

export const sfx = {
  castCharge() { tone(220, 0.25, 'triangle', 0.05, 330); },
  castThrow() { noiseBurst(0.35, 1600, 0.12, 0, 500); },
  splash(big = false) { noiseBurst(big ? 0.5 : 0.3, big ? 700 : 1100, big ? 0.35 : 0.2, 0, 300); },
  nibble() { tone(880, 0.09, 'sine', 0.12, 660); },
  bite() { tone(1174, 0.14, 'triangle', 0.22, 880); tone(1568, 0.18, 'triangle', 0.16, 1174, 0.07); },
  hook() { noiseBurst(0.18, 900, 0.25, 0, 2400); tone(392, 0.2, 'triangle', 0.18, 587); },
  reelClick() { tone(1900, 0.03, 'square', 0.035); },
  strain() { tone(140, 0.22, 'sawtooth', 0.05, 110); },
  snap() { noiseBurst(0.12, 3000, 0.3, 0, 600); tone(220, 0.4, 'triangle', 0.15, 110, 0.05); },
  escape() { tone(523, 0.35, 'sine', 0.14, 262); },
  catchFanfare(rarity) {
    const base = [523, 587, 659, 784][rarity] || 523;
    [0, 4, 7, 12].forEach((semi, i) => tone(base * Math.pow(2, semi / 12), 0.34, 'triangle', 0.16, null, i * 0.09));
    if (rarity >= 2) [16, 19].forEach((semi, i) => tone(base * Math.pow(2, semi / 12), 0.5, 'sine', 0.14, null, 0.36 + i * 0.11));
  },
  coin() { tone(1568, 0.1, 'square', 0.06); tone(2093, 0.22, 'square', 0.06, null, 0.07); },
  buy() { tone(784, 0.12, 'triangle', 0.15); tone(1046, 0.2, 'triangle', 0.15, null, 0.09); },
  deny() { tone(196, 0.2, 'square', 0.07, 147); },
  ui() { tone(660, 0.06, 'sine', 0.07); },
  bird() { const f = 2200 + Math.random() * 900; tone(f, 0.14, 'sine', 0.045, f * 1.3); tone(f * 1.1, 0.12, 'sine', 0.04, f * 0.85, 0.16); },
  dayEnd() { [392, 523, 659, 523, 784].forEach((f, i) => tone(f, 0.5, 'triangle', 0.14, null, i * 0.22)); },
};
