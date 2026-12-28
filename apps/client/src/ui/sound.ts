// Простые звуки интерфейса и боя через Web Audio API (без внешних файлов).
export type SoundKind = 'click' | 'hit' | 'heal' | 'victory' | 'defeat' | 'levelup' | 'buy' | 'travel';

type Tone = { freq: number; dur: number; type: OscillatorType; delay?: number; vol?: number };

const SOUNDS: Record<SoundKind, Tone[]> = {
  click: [{ freq: 520, dur: 0.05, type: 'triangle', vol: 0.05 }],
  hit: [
    { freq: 160, dur: 0.09, type: 'sawtooth', vol: 0.07 },
    { freq: 110, dur: 0.12, type: 'square', delay: 0.05, vol: 0.04 },
  ],
  heal: [
    { freq: 523, dur: 0.12, type: 'sine', vol: 0.06 },
    { freq: 659, dur: 0.14, type: 'sine', delay: 0.1, vol: 0.06 },
  ],
  victory: [
    { freq: 523, dur: 0.14, type: 'triangle', vol: 0.07 },
    { freq: 659, dur: 0.14, type: 'triangle', delay: 0.13, vol: 0.07 },
    { freq: 784, dur: 0.22, type: 'triangle', delay: 0.26, vol: 0.08 },
  ],
  defeat: [
    { freq: 330, dur: 0.18, type: 'sawtooth', vol: 0.06 },
    { freq: 262, dur: 0.2, type: 'sawtooth', delay: 0.18, vol: 0.06 },
    { freq: 196, dur: 0.3, type: 'sawtooth', delay: 0.36, vol: 0.06 },
  ],
  levelup: [
    { freq: 659, dur: 0.12, type: 'sine', vol: 0.07 },
    { freq: 784, dur: 0.12, type: 'sine', delay: 0.11, vol: 0.07 },
    { freq: 1047, dur: 0.3, type: 'sine', delay: 0.22, vol: 0.08 },
  ],
  buy: [
    { freq: 880, dur: 0.06, type: 'triangle', vol: 0.05 },
    { freq: 1175, dur: 0.09, type: 'triangle', delay: 0.06, vol: 0.05 },
  ],
  travel: [
    { freq: 300, dur: 0.12, type: 'sine', vol: 0.05 },
    { freq: 380, dur: 0.16, type: 'sine', delay: 0.1, vol: 0.05 },
  ],
};

let ctx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!ctx) {
    try {
      ctx = new Ctor();
    } catch {
      return null;
    }
  }
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => undefined);
  }
  return ctx;
}

export function playSound(kind: SoundKind, enabled: boolean): void {
  if (!enabled) return;
  const audio = getCtx();
  if (!audio) return;
  const now = audio.currentTime;
  for (const tone of SOUNDS[kind]) {
    try {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = tone.type;
      osc.frequency.setValueAtTime(tone.freq, now + (tone.delay ?? 0));
      const start = now + (tone.delay ?? 0);
      const vol = tone.vol ?? 0.05;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(vol, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + tone.dur);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(start);
      osc.stop(start + tone.dur + 0.02);
    } catch {
      // Звук не критичен для игры.
    }
  }
}
