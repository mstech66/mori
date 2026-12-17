let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === "suspended") {
    void sharedAudioCtx.resume();
  }
  return sharedAudioCtx;
}

/**
 * Synthesizes a subtle, tactile pencil-on-paper strikethrough scribble sound
 * using bandpass-filtered noise and a continuous scribble envelope.
 */
export function playPencilScribbleSound(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const duration = 0.46;
    const sampleRate = ctx.sampleRate;
    const frameCount = Math.floor(sampleRate * duration);
    const buffer = ctx.createBuffer(1, frameCount, sampleRate);
    const data = buffer.getChannelData(0);

    // Lightly correlated noise for a papery graphite grain
    let last = 0;
    for (let i = 0; i < frameCount; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.35 + white * 0.65;
      // Subtle rhythmic texture to evoke curved pencil strokes
      const tNorm = i / sampleRate;
      const strokeMod = 0.72 + 0.28 * Math.sin(tNorm * Math.PI * 18);
      data[i] = last * strokeMod;
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;

    // Shape the noise to sound like graphite friction on paper
    const highpass = ctx.createBiquadFilter();
    highpass.type = "highpass";
    highpass.frequency.setValueAtTime(650, ctx.currentTime);

    const bandpass = ctx.createBiquadFilter();
    bandpass.type = "bandpass";
    bandpass.Q.setValueAtTime(1.5, ctx.currentTime);
    bandpass.frequency.setValueAtTime(2350, ctx.currentTime);
    bandpass.frequency.linearRampToValueAtTime(1800, ctx.currentTime + duration);

    const gain = ctx.createGain();
    const t = ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.095, t + 0.035);
    gain.gain.exponentialRampToValueAtTime(0.065, t + 0.32);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    source.connect(highpass);
    highpass.connect(bandpass);
    bandpass.connect(gain);
    gain.connect(ctx.destination);

    source.start(t);
    source.stop(t + duration);
  } catch {
    // Ignore audio errors (e.g., restricted environments)
  }
}

/**
 * Synthesizes a warm, gentle ascending major-9th chime when all Today tasks are completed.
 */
export function playAllDoneCelebrationSound(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    // C5, E5, G5, B5, D6 — warm uplifting major 9th arpeggio
    const notes = [523.25, 659.25, 783.99, 987.77, 1174.66];
    const baseTime = ctx.currentTime + 0.08;

    notes.forEach((freq, idx) => {
      const start = baseTime + idx * 0.065;
      const duration = idx === notes.length - 1 ? 0.95 : 0.65;

      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);

      const harmonic = ctx.createOscillator();
      harmonic.type = "triangle";
      harmonic.frequency.setValueAtTime(freq * 2, start);

      const harmGain = ctx.createGain();
      harmGain.gain.setValueAtTime(0.0001, start);
      harmGain.gain.linearRampToValueAtTime(0.012, start + 0.015);
      harmGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);

      const masterGain = ctx.createGain();
      const peak = idx === notes.length - 1 ? 0.065 : 0.05;
      masterGain.gain.setValueAtTime(0.0001, start);
      masterGain.gain.linearRampToValueAtTime(peak, start + 0.02);
      masterGain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

      osc.connect(masterGain);
      harmonic.connect(harmGain);
      harmGain.connect(masterGain);
      masterGain.connect(ctx.destination);

      osc.start(start);
      osc.stop(start + duration);
      harmonic.start(start);
      harmonic.stop(start + 0.25);
    });
  } catch {
    // Ignore audio errors
  }
}
