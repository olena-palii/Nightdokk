import type { SoundEvent } from '@/domain/types';

interface Tone {
  wave: OscillatorType;
  notes: readonly number[];
  noteSec: number;
}

const TONES: Record<SoundEvent, Tone> = {
  request: { wave: 'sine', notes: [660, 880], noteSec: 0.14 },
  ready: { wave: 'sine', notes: [523, 659, 784, 1047], noteSec: 0.1 },
  limit: { wave: 'triangle', notes: [392, 262], noteSec: 0.28 },
};

const PEAK_GAIN = 0.25;
const RESUME_TIMEOUT_MS = 300;

export async function playSound(event: SoundEvent, volume: number): Promise<boolean> {
  try {
    const audio = new AudioContext();
    try {
      await Promise.race([
        audio.resume(),
        new Promise<void>((resolve) => {
          setTimeout(resolve, RESUME_TIMEOUT_MS);
        }),
      ]);
      if (audio.state !== 'running') return false;
      await playTone(audio, TONES[event], volume);
      return true;
    } finally {
      await audio.close();
    }
  } catch {
    return false;
  }
}

async function playTone(audio: AudioContext, { wave, notes, noteSec }: Tone, volume: number) {
  const start = audio.currentTime;
  const end = start + notes.length * noteSec;
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  oscillator.type = wave;
  gain.gain.setValueAtTime(0, start);
  notes.forEach((frequency, index) => {
    const noteStart = start + index * noteSec;
    oscillator.frequency.setValueAtTime(frequency, noteStart);
    gain.gain.linearRampToValueAtTime(PEAK_GAIN * volume, noteStart + 0.01);
    gain.gain.linearRampToValueAtTime(0, noteStart + noteSec);
  });
  oscillator.connect(gain);
  gain.connect(audio.destination);
  await new Promise<void>((resolve) => {
    oscillator.onended = () => resolve();
    oscillator.start(start);
    oscillator.stop(end);
  });
}
