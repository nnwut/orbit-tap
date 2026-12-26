/**
 * Hazard wave patterns. New patterns unlock as survival time grows so the
 * endless run keeps introducing fresh threats on top of the speed/gap curves.
 *
 * Angles are relative to a random base (radians). Darts travel inward from
 * the edge of the arena and cross the player's orbit ring.
 */

export interface DartSpec {
  /** Seconds to wait before the dart becomes visible. */
  delay?: number;
  /** Angle relative to the wave base. Ignored when `aimed` is true. */
  angle?: number;
  /** Angular drift in rad/s while travelling inward (curving darts). */
  angVel?: number;
  /** Multiplier applied to the current base hazard speed. */
  speedMul?: number;
  /** When true the dart locks onto the player's angle at spawn and waits. */
  aimed?: boolean;
}

export interface WaveDef {
  id: string;
  /** Survival time (seconds) before this pattern enters the pool. */
  unlock: number;
  weight: number;
  /** Multiplier applied to the base wave gap after this wave. */
  gapMul: number;
  make(base: number): DartSpec[];
}

export const WAVES: WaveDef[] = [
  {
    id: 'single',
    unlock: 0,
    weight: 3.0,
    gapMul: 1.0,
    make: (base) => [{ angle: base }],
  },
  {
    id: 'double',
    unlock: 12,
    weight: 2.2,
    gapMul: 1.0,
    make: (base) => [
      { angle: base - 1.15 },
      { angle: base + 1.15, delay: 0.08 },
    ],
  },
  {
    id: 'triple',
    unlock: 28,
    weight: 1.8,
    gapMul: 1.08,
    make: (base) => [0, 1, 2].map((i) => ({
      angle: base + (i * Math.PI * 2) / 3,
      delay: i * 0.09,
    })),
  },
  {
    id: 'curve',
    unlock: 46,
    weight: 1.7,
    gapMul: 1.05,
    make: (base) => [
      { angle: base, angVel: 0.6 },
      { angle: base + Math.PI, angVel: -0.6, delay: 0.15 },
    ],
  },
  {
    id: 'aimed',
    unlock: 64,
    weight: 1.6,
    gapMul: 0.95,
    make: () => [{ aimed: true }],
  },
  {
    id: 'wall',
    unlock: 84,
    weight: 1.5,
    gapMul: 1.12,
    make: (base) => [0, 0.3, 0.6, 0.9].map((o, i) => ({
      angle: base + o,
      delay: i * 0.06,
    })),
  },
  {
    id: 'spiral',
    unlock: 105,
    weight: 1.45,
    gapMul: 1.3,
    make: (base) => Array.from({ length: 7 }, (_, i) => ({
      angle: base + i * 0.85,
      delay: i * 0.15,
    })),
  },
];

/** Patterns available at survival time `t`. */
export function availableWaves(t: number): WaveDef[] {
  return WAVES.filter((w) => t >= w.unlock);
}

/**
 * Weighted random pick among the unlocked waves. Avoids repeating the same
 * pattern twice in a row once more than one pattern is available.
 */
export function pickWave(t: number, rng: () => number = Math.random, lastId?: string): WaveDef {
  const pool = availableWaves(t);
  const filtered = pool.length > 1 && lastId ? pool.filter((w) => w.id !== lastId) : pool;
  const candidates = filtered.length > 0 ? filtered : pool;
  let total = 0;
  for (const w of candidates) total += w.weight;
  let roll = rng() * total;
  for (const w of candidates) {
    roll -= w.weight;
    if (roll <= 0) return w;
  }
  return candidates[candidates.length - 1];
}
