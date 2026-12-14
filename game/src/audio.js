// SALTWARDEN — tiny WebAudio synth. No audio files: every sound is a few
// oscillators shaped on the fly, so the game stays a handful of text files.

let ctx = null;
let muted = false;
let gestured = false;
// Browsers refuse an AudioContext before a user gesture; stay silent
// (and warning-free) until the first click or keypress unlocks audio.
window.addEventListener('pointerdown', () => { gestured = true; }, { once: true });
window.addEventListener('keydown', () => { gestured = true; }, { once: true });

function ensureCtx() {
  if (!gestured) return null;
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, dur, type = 'sine', gain = 0.12, slideTo = null, delay = 0) {
  if (muted) return;
  const ac = ensureCtx();
  if (!ac) return;
  const t0 = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const amp = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  amp.gain.setValueAtTime(gain, t0);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(amp).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

function noiseBurst(dur, gain = 0.16, delay = 0) {
  if (muted) return;
  const ac = ensureCtx();
  if (!ac) return;
  const t0 = ac.currentTime + delay;
  const len = Math.floor(ac.sampleRate * dur);
  const buffer = ac.createBuffer(1, len, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const filter = ac.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 900;
  const amp = ac.createGain();
  amp.gain.value = gain;
  src.connect(filter).connect(amp).connect(ac.destination);
  src.start(t0);
}

export const sfx = {
  select() { tone(660, 0.07, 'triangle', 0.06); },
  move() { tone(300, 0.12, 'sine', 0.05, 420); },
  swing() { noiseBurst(0.12, 0.08); tone(220, 0.1, 'sawtooth', 0.04, 110); },
  hit() { noiseBurst(0.18, 0.2); tone(140, 0.16, 'square', 0.08, 70); },
  crit() { noiseBurst(0.25, 0.24); tone(880, 0.2, 'square', 0.07, 440); },
  miss() { tone(520, 0.14, 'sine', 0.05, 260); },
  heal() { tone(523, 0.16, 'sine', 0.07); tone(784, 0.22, 'sine', 0.07, null, 0.1); },
  bomb() { noiseBurst(0.45, 0.3); tone(90, 0.4, 'sine', 0.2, 40); },
  shield() { tone(392, 0.18, 'triangle', 0.09); tone(587, 0.24, 'triangle', 0.08, null, 0.08); },
  death() { tone(330, 0.35, 'sawtooth', 0.06, 82); },
  turn() { tone(440, 0.1, 'triangle', 0.06); tone(587, 0.14, 'triangle', 0.06, null, 0.09); },
  victory() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.3, 'triangle', 0.1, null, i * 0.14)); },
  defeat() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.34, 'triangle', 0.09, null, i * 0.16)); },
};

export function setMuted(value) { muted = value; }
export function isMuted() { return muted; }
