/**
 * src/client/audio/sfx.ts  (Task 23)
 * Zero external audio files — all SFX generated procedurally via Web Audio API.
 * AudioContext is lazy-initialised on first play (requires user gesture).
 *
 * Fix: ctx() resumes a suspended context (Chrome autoplay policy).
 */

let _ctx: AudioContext | null = null;
let _muted = false;

function ctx(): AudioContext {
  if (!_ctx) _ctx = new AudioContext();
  // Fix 4: resume if Chrome suspended the context before a user gesture
  if (_ctx.state === 'suspended') { void _ctx.resume(); }
  return _ctx;
}

export function isMuted(): boolean { return _muted; }
export function setMuted(v: boolean): void { _muted = v; }
export function toggleMuted(): boolean { _muted = !_muted; return _muted; }

/** Ramp a GainNode from 0→peak in attackSec, then 0 in decaySec. */
function envelope(ac: AudioContext, peak: number, attackSec: number, decaySec: number): GainNode {
  const g = ac.createGain();
  const now = ac.currentTime;
  g.gain.setValueAtTime(0, now);
  g.gain.linearRampToValueAtTime(peak, now + attackSec);
  g.gain.exponentialRampToValueAtTime(0.0001, now + attackSec + decaySec);
  return g;
}

// ---------------------------------------------------------------------------
// 1. Verify Pass — crystalline arcane emerald triad chime
// ---------------------------------------------------------------------------
export function playVerifyPassSfx(): void {
  if (_muted) return;
  const ac = ctx();
  const freqs = [523.25, 659.25, 783.99]; // C5–E5–G5 major triad
  freqs.forEach((freq, i) => {
    const osc = ac.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, ac.currentTime + i * 0.07);
    const g = envelope(ac, 0.18, 0.01, 0.55);
    osc.connect(g);
    g.connect(ac.destination);
    osc.start(ac.currentTime + i * 0.07);
    osc.stop(ac.currentTime + i * 0.07 + 0.7);
  });
}

// ---------------------------------------------------------------------------
// 2. Deadlock — descending dissonant sawtooth tritone buzz
// ---------------------------------------------------------------------------
export function playDeadlockSfx(): void {
  if (_muted) return;
  const ac = ctx();
  const freqs = [261.63, 369.99]; // C4 + F#4 tritone
  freqs.forEach((freq) => {
    const osc = ac.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, ac.currentTime);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.4, ac.currentTime + 0.9);
    const flt = ac.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(1800, ac.currentTime);
    flt.frequency.exponentialRampToValueAtTime(300, ac.currentTime + 0.9);
    const g = envelope(ac, 0.22, 0.015, 0.75);
    osc.connect(flt);
    flt.connect(g);
    g.connect(ac.destination);
    osc.start();
    osc.stop(ac.currentTime + 1.0);
  });
}

// ---------------------------------------------------------------------------
// 3. Phase Advance — eerie resonant bell sweep (round-keyed pitch)
// ---------------------------------------------------------------------------
export function playPhaseAdvanceSfx(round: number): void {
  if (_muted) return;
  const ac = ctx();
  const baseFreq = 220 * Math.pow(2, (round % 12) / 12); // chromatic ascent per round
  const osc = ac.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(baseFreq, ac.currentTime);
  osc.frequency.exponentialRampToValueAtTime(baseFreq * 2, ac.currentTime + 0.4);

  // Tremolo via frequency modulation
  const tremolo = ac.createOscillator();
  tremolo.type = 'sine';
  tremolo.frequency.setValueAtTime(6, ac.currentTime);
  const tremoloGain = ac.createGain();
  tremoloGain.gain.setValueAtTime(0.3, ac.currentTime);
  tremolo.connect(tremoloGain);
  // Connect tremolo to detune (safe — detune is always defined on OscillatorNode)
  tremoloGain.connect(osc.detune);

  const g = envelope(ac, 0.2, 0.01, 0.9);
  osc.connect(g);
  g.connect(ac.destination);
  osc.start();
  tremolo.start();
  osc.stop(ac.currentTime + 1.1);
  tremolo.stop(ac.currentTime + 1.1);
}

// ---------------------------------------------------------------------------
// 4. Vote Cast — crisp occult click/thud
// ---------------------------------------------------------------------------
export function playVoteCastSfx(): void {
  if (_muted) return;
  const ac = ctx();
  const bufLen = Math.floor(ac.sampleRate * 0.08);
  const buf = ac.createBuffer(1, bufLen, ac.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < bufLen; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / bufLen);
  const src = ac.createBufferSource();
  src.buffer = buf;

  const flt = ac.createBiquadFilter();
  flt.type = 'bandpass';
  flt.frequency.setValueAtTime(220, ac.currentTime);
  flt.Q.setValueAtTime(0.8, ac.currentTime);

  const g = envelope(ac, 0.35, 0.002, 0.07);
  src.connect(flt);
  flt.connect(g);
  g.connect(ac.destination);
  src.start();
}

// ---------------------------------------------------------------------------
// 5. Curse Applied — low sub-bass rumble + filtered noise sweep
// ---------------------------------------------------------------------------
export function playCurseAppliedSfx(): void {
  if (_muted) return;
  const ac = ctx();

  const sub = ac.createOscillator();
  sub.type = 'sine';
  sub.frequency.setValueAtTime(55, ac.currentTime);
  sub.frequency.exponentialRampToValueAtTime(28, ac.currentTime + 0.7);
  const subGain = envelope(ac, 0.4, 0.02, 0.65);
  sub.connect(subGain);
  subGain.connect(ac.destination);
  sub.start();
  sub.stop(ac.currentTime + 0.9);

  const nBufLen = Math.floor(ac.sampleRate * 0.9);
  const nBuf = ac.createBuffer(1, nBufLen, ac.sampleRate);
  const nData = nBuf.getChannelData(0);
  for (let i = 0; i < nBufLen; i++) nData[i] = Math.random() * 2 - 1;
  const nSrc = ac.createBufferSource();
  nSrc.buffer = nBuf;

  const flt = ac.createBiquadFilter();
  flt.type = 'lowpass';
  flt.frequency.setValueAtTime(600, ac.currentTime);
  flt.frequency.exponentialRampToValueAtTime(80, ac.currentTime + 0.8);
  flt.Q.setValueAtTime(4, ac.currentTime);

  const nGain = envelope(ac, 0.2, 0.05, 0.75);
  nSrc.connect(flt);
  flt.connect(nGain);
  nGain.connect(ac.destination);
  nSrc.start();
}
