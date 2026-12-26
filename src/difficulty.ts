/**
 * Endless difficulty & scoring curves.
 *
 * Pure functions only (no DOM), so they can be unit-tested with `node --test`
 * and reused by future platforms (web portal / Android wrapper).
 *
 * Time `t` is the number of seconds survived in a run.
 */

export const TAU = Math.PI * 2;

export const TIER_SECONDS = 15;
export const MAX_TIER = 10;
export const SURVIVAL_RATE = 10; // points per second at x1 multiplier
export const STAR_BASE = 20; // points per star at x1 multiplier (stays integer at every tier)

export const PLAYER_OMEGA = 2.15; // rad/s orbital speed of the player
export const STAR_LIFE = 4.2; // seconds a star stays on the ring

/** Difficulty tier, capped so the score multiplier never explodes. */
export function tierAt(t: number): number {
  const safe = Math.max(0, t);
  return Math.min(MAX_TIER, Math.floor(safe / TIER_SECONDS));
}

/** Score multiplier: x1.0, x1.25, x1.5, ... up to x3.5. */
export function multiplierAt(t: number): number {
  return 1 + 0.25 * tierAt(t);
}

/** Points earned per second of survival at time `t`. */
export function survivalRateAt(t: number): number {
  return SURVIVAL_RATE * multiplierAt(t);
}

/** Points earned for collecting a star at time `t`. */
export function starValueAt(t: number): number {
  return STAR_BASE * multiplierAt(t);
}

/**
 * Inward hazard speed in orbit-radii per second.
 * Starts at 0.9 R/s (slower than half a lap, so the opening darts are easy to
 * read) and approaches 1.85 R/s asymptotically (never impossible).
 */
export function hazardSpeedAt(t: number): number {
  return 0.9 + 0.95 * (1 - Math.exp(-Math.max(0, t) / 75));
}

/**
 * Base time in seconds between waves.
 * Starts at ~1.19 s and shrinks towards 0.34 s, so the game keeps getting
 * harder forever but the pressure stays bounded.
 */
export function waveGapAt(t: number): number {
  return 0.34 + 0.85 * Math.exp(-Math.max(0, t) / 50);
}

/** Seconds between star spawns. */
export function starIntervalAt(t: number): number {
  return Math.max(1.4, 2.7 - 0.006 * Math.max(0, t));
}

/** Shifts the hue of the background accent as tiers rise (continuous, not wrapped). */
export function accentHueAt(t: number): number {
  return 192 + tierAt(t) * 24;
}

/** Formats seconds as m:ss (e.g. 0:07, 1:23). */
export function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/** Formats integers with a dot thousands separator (1.250). */
export function formatScore(score: number): string {
  return Math.floor(score)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
