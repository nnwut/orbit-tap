/** Safe localStorage helpers (private mode / blocked storage never crashes the game). */

export interface BestRecord {
  score: number;
  time: number;
  stars: number;
}

const BEST_KEY = 'orbit-tap.best.v1';
const MUTE_KEY = 'orbit-tap.muted.v1';

export function readItem(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeItem(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}

export function removeItem(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

const read = readItem;
const write = writeItem;

export function loadBest(): BestRecord {
  const raw = read(BEST_KEY);
  if (!raw) return { score: 0, time: 0, stars: 0 };
  try {
    const parsed = JSON.parse(raw) as Partial<BestRecord>;
    return {
      score: Number.isFinite(parsed.score) ? Math.max(0, Math.floor(parsed.score as number)) : 0,
      time: Number.isFinite(parsed.time) ? Math.max(0, Number(parsed.time)) : 0,
      stars: Number.isFinite(parsed.stars) ? Math.max(0, Math.floor(parsed.stars as number)) : 0,
    };
  } catch {
    return { score: 0, time: 0, stars: 0 };
  }
}

export function saveBest(record: BestRecord): void {
  write(BEST_KEY, JSON.stringify(record));
}

export function hasBest(): boolean {
  return read(BEST_KEY) !== null;
}

export function loadMuted(): boolean {
  return read(MUTE_KEY) === '1';
}

export function saveMuted(muted: boolean): void {
  write(MUTE_KEY, muted ? '1' : '0');
}
