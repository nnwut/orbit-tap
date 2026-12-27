/**
 * Score & nickname validation shared by the client and mirrored in
 * `supabase/schema.sql` (submit_score / check_name) so obviously tampered
 * scores are rejected server-side too.
 *
 * Pure functions only — safe to unit test with `node --test`.
 */
import { MAX_TIER, TIER_SECONDS } from './difficulty.ts';

export const NAME_MIN = 2;
export const NAME_MAX = 12;
export const MAX_TIME_S = 86400;
export const MAX_STARS = 100000;
export const MAX_SCORE = 50_000_000;

const NAME_ALLOWED = /^[\p{L}\p{N} _.-]+$/u;
const NAME_BLOCKED =
  /(anjing|bangsat|bajingan|kontol|memek|ngentot|ngewe|peler|jembut|coli|titit|puki|babi|fuck|shit|bitch|cunt|dick|pussy|asshole|slut|whore|nigger|faggot)/iu;

export type NameErrorCode = 'invalid_name' | 'name_blocked';
export type NameCheck = { ok: true; name: string } | { ok: false; code: NameErrorCode };

/** Trims, collapses whitespace and normalizes unicode (same as normalize_name in SQL). */
export function normalizeName(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Validates a player name. On success returns the normalized name. */
export function checkName(raw: string): NameCheck {
  const name = normalizeName(raw);
  const length = [...name].length;
  if (length < NAME_MIN || length > NAME_MAX) return { ok: false, code: 'invalid_name' };
  if (!NAME_ALLOWED.test(name)) return { ok: false, code: 'invalid_name' };
  if (NAME_BLOCKED.test(name)) return { ok: false, code: 'name_blocked' };
  return { ok: true, name };
}

/** Clamps a survival time into the accepted range. */
function clampTime(time: number): number {
  if (!Number.isFinite(time) || time <= 0) return 0;
  return Math.min(time, MAX_TIME_S);
}

/**
 * Exact survival points accumulated after `time` seconds, matching the game loop
 * (`scoreFloat += survivalRateAt(t) * dt`). Multiplier rises by 0.25 every
 * TIER_SECONDS up to MAX_TIER.
 */
export function expectedSurvivalPoints(time: number): number {
  const t = clampTime(time);
  const m = Math.min(MAX_TIER, Math.floor(t / TIER_SECONDS));
  return (
    10 *
    (TIER_SECONDS * m * (1 + (m - 1) / 8) +
      (t - TIER_SECONDS * m) * (1 + 0.25 * m))
  );
}

/**
 * Upper bound on how many stars can have spawned by `time` seconds:
 * the first spawns at 2.4 s, then at least every 1.4 s.
 */
export function maxStarsForTime(time: number): number {
  const t = clampTime(time);
  if (t < 2.4) return 0;
  return 1 + Math.floor((t - 2.4) / 1.4);
}

/** Plausible score range for a run with the given time and collected stars. */
export function scoreBounds(time: number, stars: number): { min: number; max: number } {
  const safeStars = Math.max(0, Math.floor(Number.isFinite(stars) ? stars : 0));
  const expected = expectedSurvivalPoints(time);
  return {
    min: Math.floor(expected) + 20 * safeStars - 2,
    max: Math.ceil(expected) + 70 * safeStars + 2,
  };
}

export interface ScoreCheckInput {
  score: number;
  time: number;
  stars: number;
}

export type ScoreErrorCode =
  | 'invalid_score'
  | 'invalid_time'
  | 'invalid_stars'
  | 'score_out_of_range';

/** Returns null when the run looks legitimate, otherwise an error code. */
export function checkScore(input: ScoreCheckInput): ScoreErrorCode | null {
  const { score, time, stars } = input;
  if (!Number.isFinite(time) || time < 0 || time > MAX_TIME_S) return 'invalid_time';
  if (!Number.isFinite(stars) || stars < 0 || stars > MAX_STARS || !Number.isInteger(stars)) {
    return 'invalid_stars';
  }
  if (!Number.isFinite(score) || score < 0 || score > MAX_SCORE || !Number.isInteger(score)) {
    return 'invalid_score';
  }
  if (stars > maxStarsForTime(time) + 1) return 'invalid_stars';
  const { min, max } = scoreBounds(time, stars);
  if (score < min || score > max) return 'score_out_of_range';
  return null;
}

export function isPlausibleScore(input: ScoreCheckInput): boolean {
  return checkScore(input) === null;
}

/** Level number shown in the UI (1..11) derived from survival time. */
export function levelForTime(time: number): number {
  return Math.min(MAX_TIER + 1, Math.floor(clampTime(time) / TIER_SECONDS) + 1);
}
