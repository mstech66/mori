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
