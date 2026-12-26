/**
 * Tiny synthesized sound effects using WebAudio. No audio files to download,
 * so the game stays lightweight and works fully offline.
 */

interface ToneOptions {
  f0: number;
  f1?: number;
  dur: number;
  type?: OscillatorType;
  vol?: number;
  delay?: number;
}

export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private muted = false;

  get isMuted(): boolean {
    return this.muted;
  }

  /** Must be called from a user gesture (click/tap/keydown) at least once. */
  unlock(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext;
      if (!Ctor) return;
      try {
        this.ctx = new Ctor();
      } catch {
        return;
      }
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.9;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.9, this.ctx.currentTime, 0.02);
    }
  }

  private tone({ f0, f1, dur, type = 'sine', vol = 0.14, delay = 0 }: ToneOptions): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || this.muted) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t0);
    if (f1 && f1 !== f0) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + dur);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.04);
  }

  flip(): void {
    // Direction reversals alternate a soft upward / downward chirp.
    const up = Math.random() > 0.5;
    this.tone({ f0: up ? 520 : 700, f1: up ? 700 : 520, dur: 0.07, type: 'triangle', vol: 0.07 });
  }

  star(): void {
    this.tone({ f0: 880, dur: 0.09, type: 'triangle', vol: 0.1 });
    this.tone({ f0: 1318.5, dur: 0.1, type: 'triangle', vol: 0.09, delay: 0.06 });
    this.tone({ f0: 1760, dur: 0.16, type: 'sine', vol: 0.08, delay: 0.12 });
  }

  tierUp(): void {
    this.tone({ f0: 523.25, dur: 0.14, type: 'triangle', vol: 0.1 });
    this.tone({ f0: 659.25, dur: 0.14, type: 'triangle', vol: 0.1, delay: 0.09 });
    this.tone({ f0: 783.99, dur: 0.2, type: 'triangle', vol: 0.11, delay: 0.18 });
    this.tone({ f0: 1046.5, dur: 0.32, type: 'sine', vol: 0.1, delay: 0.27 });
  }

  start(): void {
    this.tone({ f0: 392, f1: 784, dur: 0.18, type: 'triangle', vol: 0.1 });
  }

  ui(): void {
    this.tone({ f0: 600, f1: 760, dur: 0.05, type: 'sine', vol: 0.06 });
  }

  hit(): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || this.muted) return;
    const t0 = ctx.currentTime;

    // Low thump.
    this.tone({ f0: 170, f1: 42, dur: 0.38, type: 'sine', vol: 0.3 });

    // Short filtered noise burst for impact texture.
    const length = Math.floor(ctx.sampleRate * 0.32);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 2;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1800, t0);
    filter.frequency.exponentialRampToValueAtTime(180, t0 + 0.3);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.24, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.32);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    src.start(t0);
    src.stop(t0 + 0.34);
  }
}
