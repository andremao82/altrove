// Suoni sintetizzati con WebAudio: nessun file audio da scaricare.
// Su iOS l'audio parte solo dopo un tocco dell'utente: unlock() va chiamato in un gestore di tocco.
let ctx = null;
let master = null;
let muted = localStorage.getItem('altrove.muted') === '1';

const SCALE = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0];

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
}

export function isMuted() { return muted; }
export function toggleMute() {
  muted = !muted;
  localStorage.setItem('altrove.muted', muted ? '1' : '0');
  if (master) master.gain.value = muted ? 0 : 0.5;
  return muted;
}

function note(freq, { when = 0, dur = 0.4, type = 'sine', vol = 0.18, glideTo = null } = {}) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + when;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.05);
}

let stepIdx = 0;
export const sfx = {
  step() {
    stepIdx = (stepIdx + 1) % 4;
    note(SCALE[[0, 2, 1, 3][stepIdx]] * 2, { dur: 0.12, type: 'triangle', vol: 0.05 });
  },
  rotate() {
    note(SCALE[0], { dur: 0.7, type: 'sine', vol: 0.14, glideTo: SCALE[4] });
    note(SCALE[2], { when: 0.08, dur: 0.6, type: 'triangle', vol: 0.06 });
  },
  press() {
    note(SCALE[1] * 2, { dur: 0.1, type: 'square', vol: 0.03 });
    note(SCALE[0], { when: 0.05, dur: 0.6, type: 'sine', vol: 0.12, glideTo: SCALE[3] });
  },
  blocked() { note(180, { dur: 0.18, type: 'triangle', vol: 0.08, glideTo: 140 }); },
  tap() { note(SCALE[5], { dur: 0.15, vol: 0.06 }); },
  win() { [0, 2, 4, 5, 7, 9].forEach((k, i) => note(SCALE[k], { when: i * 0.11, dur: 0.9, vol: 0.12 })); },
};
