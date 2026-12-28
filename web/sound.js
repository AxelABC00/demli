// A teaspoon against thin glass, made from its overtones. No recordings.
let ctx = null;
export function clink(times = 3, loud = 0.16) {
  try { ctx ??= new AudioContext(); } catch { return; }
  if (ctx.state === 'suspended') ctx.resume();
  for (let i = 0; i < times; i++) {
    const t = ctx.currentTime + 0.03 + i * 0.23 + Math.random() * 0.015, out = ctx.createGain(); out.gain.value = loud * (1 - i * 0.22); out.connect(ctx.destination);
    for (const [f, a, d] of [[2310, 0.5, 0.42], [3970, 0.34, 0.3], [5860, 0.22, 0.2], [8240, 0.12, 0.11], [11900, 0.05, 0.05]]) {
      const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f * (1 + (Math.random() - 0.5) * 0.008); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + 0.0015); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(g).connect(out); o.start(t); o.stop(t + d + 0.02);
    }
  }
}
export function pouring(loud = 0.05) {
  try { ctx ??= new AudioContext(); } catch { return; }
  const n = ctx.sampleRate * 0.95, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / n);
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), t = ctx.currentTime + 0.8; s.buffer = b; f.type = 'bandpass'; f.Q.value = 1.6; f.frequency.setValueAtTime(1500, t); f.frequency.linearRampToValueAtTime(700, t + 1.2); g.gain.value = loud * 4; s.connect(f).connect(g).connect(ctx.destination); s.start(t);
}
