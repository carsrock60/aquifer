type AudioContextCtor = typeof AudioContext;

interface WindowWithWebkitAudio extends Window {
  webkitAudioContext?: AudioContextCtor;
}

/**
 * Zero-asset procedural sound engine. Every cue is synthesized with oscillators and
 * short noise bursts, then shaped with filters and gain envelopes.
 */
export class AquiferAudio {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private enabled = true;

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (this.master && this.context) {
      this.master.gain.setTargetAtTime(enabled ? 0.8 : 0, this.context.currentTime, 0.015);
    }
  }

  /** Call from a user gesture to satisfy browser autoplay policies. */
  unlock(): void {
    if (!this.enabled) return;
    const context = this.ensureContext();
    if (context && context.state === "suspended") void context.resume();
  }

  private ensureContext(): AudioContext | null {
    if (this.context) return this.context;
    if (typeof window === "undefined") return null;
    const Ctor = window.AudioContext ?? (window as WindowWithWebkitAudio).webkitAudioContext;
    if (!Ctor) return null;
    try {
      const context = new Ctor();
      const master = context.createGain();
      master.gain.value = this.enabled ? 0.8 : 0;
      master.connect(context.destination);

      // Two seconds of white noise, generated once in memory.
      const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
      const channel = buffer.getChannelData(0);
      for (let i = 0; i < channel.length; i += 1) channel[i] = Math.random() * 2 - 1;

      this.context = context;
      this.master = master;
      this.noise = buffer;
      return context;
    } catch {
      return null;
    }
  }

  private ready(): { context: AudioContext; master: GainNode; noise: AudioBuffer } | null {
    if (!this.enabled) return null;
    const context = this.ensureContext();
    if (!context || !this.master || !this.noise) return null;
    if (context.state === "suspended") void context.resume();
    return { context, master: this.master, noise: this.noise };
  }

  private noiseSource(
    context: AudioContext,
    buffer: AudioBuffer,
    duration: number,
  ): AudioBufferSourceNode {
    const source = context.createBufferSource();
    source.buffer = buffer;
    const offset = Math.random() * Math.max(0.01, buffer.duration - duration - 0.02);
    source.start(context.currentTime, offset, duration + 0.02);
    return source;
  }

  /** Low-pass filtered mechanical key click. */
  reveal(variation = 0): void {
    const audio = this.ready();
    if (!audio) return;
    const { context, master, noise } = audio;
    const now = context.currentTime;
    const pitch = 1 + ((variation % 5) - 2) * 0.035;

    const click = this.noiseSource(context, noise, 0.035);
    const band = context.createBiquadFilter();
    band.type = "lowpass";
    band.frequency.value = 2600 * pitch;
    band.Q.value = 0.8;
    const clickGain = context.createGain();
    clickGain.gain.setValueAtTime(0.0001, now);
    clickGain.gain.exponentialRampToValueAtTime(0.22, now + 0.004);
    clickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.035);
    click.connect(band).connect(clickGain).connect(master);

    const body = context.createOscillator();
    body.type = "triangle";
    body.frequency.setValueAtTime(175 * pitch, now);
    body.frequency.exponentialRampToValueAtTime(112 * pitch, now + 0.03);
    const bodyGain = context.createGain();
    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.exponentialRampToValueAtTime(0.075, now + 0.003);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);
    body.connect(bodyGain).connect(master);
    body.start(now);
    body.stop(now + 0.05);
  }

  /** Damped ceramic tap for flag placement. */
  flag(placed = true): void {
    const audio = this.ready();
    if (!audio) return;
    const { context, master, noise } = audio;
    const now = context.currentTime;

    const tap = context.createOscillator();
    tap.type = "sine";
    tap.frequency.setValueAtTime(placed ? 1040 : 760, now);
    tap.frequency.exponentialRampToValueAtTime(placed ? 620 : 490, now + 0.055);
    const tapGain = context.createGain();
    tapGain.gain.setValueAtTime(0.0001, now);
    tapGain.gain.exponentialRampToValueAtTime(0.15, now + 0.004);
    tapGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
    tap.connect(tapGain).connect(master);
    tap.start(now);
    tap.stop(now + 0.09);

    const tick = this.noiseSource(context, noise, 0.02);
    const highpass = context.createBiquadFilter();
    highpass.type = "highpass";
    highpass.frequency.value = 2100;
    const tickGain = context.createGain();
    tickGain.gain.setValueAtTime(0.12, now);
    tickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.02);
    tick.connect(highpass).connect(tickGain).connect(master);
  }

  /** Quiet harmonic scale spread across a multi-cell flood reveal. */
  cascade(count: number): void {
    const audio = this.ready();
    if (!audio) return;
    const { context, master } = audio;
    const now = context.currentTime + 0.01;
    const notes = Math.min(8, Math.max(2, Math.round(Math.sqrt(count) + 1)));
    const base = 329.63 * (1 - ((count % 4) * 0.018));
    const ratios = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2, 9 / 4, 5 / 2];

    for (let i = 0; i < notes; i += 1) {
      const start = now + i * 0.032;
      const frequency = base * ratios[i % ratios.length];
      const voice = context.createOscillator();
      voice.type = "sine";
      voice.frequency.value = frequency;
      const gain = context.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.036, start + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.34);
      voice.connect(gain).connect(master);
      voice.start(start);
      voice.stop(start + 0.36);
    }
  }

  /** Deep sub-bass thump for detonation. */
  boom(): void {
    const audio = this.ready();
    if (!audio) return;
    const { context, master, noise } = audio;
    const now = context.currentTime;

    const sub = context.createOscillator();
    sub.type = "sine";
    sub.frequency.setValueAtTime(92, now);
    sub.frequency.exponentialRampToValueAtTime(31, now + 0.58);
    const subGain = context.createGain();
    subGain.gain.setValueAtTime(0.0001, now);
    subGain.gain.exponentialRampToValueAtTime(0.68, now + 0.012);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);
    sub.connect(subGain).connect(master);
    sub.start(now);
    sub.stop(now + 0.75);

    const rumble = this.noiseSource(context, noise, 0.4);
    const lowpass = context.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.setValueAtTime(260, now);
    lowpass.frequency.exponentialRampToValueAtTime(70, now + 0.35);
    const rumbleGain = context.createGain();
    rumbleGain.gain.setValueAtTime(0.0001, now);
    rumbleGain.gain.exponentialRampToValueAtTime(0.3, now + 0.008);
    rumbleGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);
    rumble.connect(lowpass).connect(rumbleGain).connect(master);
  }

  /** Restrained three-note resolution for a cleared field. */
  clear(): void {
    const audio = this.ready();
    if (!audio) return;
    const { context, master } = audio;
    const now = context.currentTime + 0.02;
    const notes = [392, 493.88, 587.33, 783.99];
    notes.forEach((frequency, index) => {
      const start = now + index * 0.085;
      const voice = context.createOscillator();
      voice.type = index === notes.length - 1 ? "triangle" : "sine";
      voice.frequency.value = frequency;
      const gain = context.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.06, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.52);
      voice.connect(gain).connect(master);
      voice.start(start);
      voice.stop(start + 0.55);
    });
  }

  /** Soft, low "not ready" tick for an unsatisfied chord or rejected action. */
  denied(): void {
    const audio = this.ready();
    if (!audio) return;
    const { context, master } = audio;
    const now = context.currentTime;
    const tone = context.createOscillator();
    tone.type = "sine";
    tone.frequency.setValueAtTime(190, now);
    tone.frequency.exponentialRampToValueAtTime(150, now + 0.06);
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.055, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    tone.connect(gain).connect(master);
    tone.start(now);
    tone.stop(now + 0.1);
  }
}

export const audio = new AquiferAudio();
