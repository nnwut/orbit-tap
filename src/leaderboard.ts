/**
 * Leaderboard data layer:
 *  - local top 10 runs in localStorage (always available, works offline),
 *  - optional global leaderboard through Supabase RPCs (no SDK, just fetch),
 *    with cached last result and a retry queue for failed submissions.
 *
 * Pure helpers (sorting, formatting) are exported for unit tests.
 */
import { readItem, removeItem, writeItem } from './storage.ts';
import { checkName, checkScore, levelForTime, NAME_MAX, normalizeName } from './scoreValidation.ts';

export type BoardPeriod = 'all' | 'week';
export type Platform = 'web' | 'android';

export interface RunInput {
  name: string;
  score: number;
  time: number;
  stars: number;
}

export interface LocalScore {
  id: string;
  name: string;
  score: number;
  time: number;
  stars: number;
  level: number;
  date: number;
}

export interface GlobalEntry {
  rank: number;
  name: string;
  score: number;
  time: number;
  stars: number;
  level: number;
  platform: string;
  achievedAt: string;
  isMe: boolean;
}

export interface BoardData {
  entries: GlobalEntry[];
  total: number;
  me: GlobalEntry | null;
  savedAt: number;
  /** True when served from the offline cache instead of a fresh response. */
  cached?: boolean;
}

export interface SubmitEntry {
  name: string;
  score: number;
  time: number;
  stars: number;
  level: number;
  platform: string;
  achievedAt: string;
}

export type SubmitErrorCode =
  | 'invalid_name'
  | 'name_blocked'
  | 'invalid_score'
  | 'invalid_time'
  | 'invalid_stars'
  | 'score_out_of_range'
  | 'invalid_device'
  | 'invalid_platform'
  | 'unavailable'
  | 'offline'
  | 'unknown';

export type SubmitOutcome =
  | { ok: true; updated: boolean; rank: number; entry: SubmitEntry | null }
  | { ok: false; code: SubmitErrorCode };

interface StoredRun extends RunInput {
  platform: Platform;
}

interface PendingRun extends StoredRun {
  at: number;
}

const DEVICE_KEY = 'orbit-tap.device.v1';
const NAME_KEY = 'orbit-tap.name.v1';
const SCORES_KEY = 'orbit-tap.scores.v1';
const PENDING_KEY = 'orbit-tap.pending.v1';
const CACHE_KEY = 'orbit-tap.boardcache.v1';

export const LOCAL_LIMIT = 10;
export const GLOBAL_LIMIT = 50;
export const DEFAULT_NICKNAME = 'Pemain';

/* ----------------------------- Pure helpers ----------------------------- */

export function sortLocalScores(list: readonly LocalScore[]): LocalScore[] {
  return [...list].sort(
    (a, b) => b.score - a.score || b.time - a.time || a.date - b.date,
  );
}

/** Inserts a run into the local board, returning the trimmed top list and its rank (1-based). */
export function insertLocalScore(
  list: readonly LocalScore[],
  run: RunInput,
  id: string,
  date: number,
): { entries: LocalScore[]; entry: LocalScore; rank: number } {
  const check = checkName(run.name);
  const entry: LocalScore = {
    id,
    name: check.ok ? check.name : DEFAULT_NICKNAME,
    score: Math.max(0, Math.floor(run.score)),
    time: Math.max(0, run.time),
    stars: Math.max(0, Math.floor(run.stars)),
    level: levelForTime(run.time),
    date,
  };
  const sorted = sortLocalScores([...list, entry]);
  const rank = sorted.findIndex((item) => item.id === id) + 1;
  return { entries: sorted.slice(0, LOCAL_LIMIT), entry, rank };
}

/** Compact date label for local rows: "Hari ini", "Kemarin", "27/12" or "27/12/2025". */
export function formatBoardDate(timestamp: number, now: number = Date.now()): string {
  const d = new Date(timestamp);
  const n = new Date(now);
  const dayStart = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((dayStart(n) - dayStart(d)) / 86_400_000);
  if (diffDays === 0) return 'Hari ini';
  if (diffDays === 1) return 'Kemarin';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return d.getFullYear() === n.getFullYear() ? `${dd}/${mm}` : `${dd}/${mm}/${d.getFullYear()}`;
}

/* ------------------------------ Identity ------------------------------- */

function randomUuid(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') return cryptoObj.randomUUID();
  const bytes = new Uint8Array(16);
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Stable anonymous device id used only to keep one best row per device. */
export function getDeviceId(): string {
  const stored = readItem(DEVICE_KEY);
  if (stored && UUID_RE.test(stored)) return stored;
  const id = randomUuid();
  writeItem(DEVICE_KEY, id);
  return id;
}

export function getNickname(): string {
  return readItem(NAME_KEY) ?? '';
}

export function saveNickname(name: string): void {
  const normalized = normalizeName(name);
  if (normalized) writeItem(NAME_KEY, normalized);
  else removeItem(NAME_KEY);
}

export function detectPlatform(): Platform {
  const cap = (globalThis as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) return 'android';
  return 'web';
}

/* ---------------------------- Local board ------------------------------ */

function parseLocalScores(raw: string | null): LocalScore[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: LocalScore[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      if (
        typeof r.id !== 'string' ||
        typeof r.name !== 'string' ||
        typeof r.score !== 'number' ||
        typeof r.time !== 'number' ||
        typeof r.stars !== 'number' ||
        typeof r.level !== 'number' ||
        typeof r.date !== 'number'
      ) {
        continue;
      }
      out.push({
        id: r.id,
        name: [...normalizeName(r.name)].slice(0, NAME_MAX).join('') || DEFAULT_NICKNAME,
        score: Math.max(0, Math.floor(r.score)),
        time: Math.max(0, r.time),
        stars: Math.max(0, Math.floor(r.stars)),
        level: Math.max(1, Math.min(11, Math.floor(r.level))),
        date: r.date,
      });
    }
    return sortLocalScores(out).slice(0, LOCAL_LIMIT);
  } catch {
    return [];
  }
}

export function getLocalScores(): LocalScore[] {
  return parseLocalScores(readItem(SCORES_KEY));
}

/** Adds a finished run to the local top 10. Returns its local rank (1-based). */
export function recordLocalScore(
  run: RunInput,
  now: number = Date.now(),
): { entries: LocalScore[]; entry: LocalScore; rank: number } {
  const existing = getLocalScores();
  const id = randomUuid();
  const result = insertLocalScore(existing, run, id, now);
  writeItem(SCORES_KEY, JSON.stringify(result.entries));
  return result;
}

/** Renames an existing local row (e.g. after the player types their nickname). */
export function renameLocalScore(id: string, name: string): void {
  const check = checkName(name);
  if (!check.ok) return;
  const entries = getLocalScores();
  let changed = false;
  for (const entry of entries) {
    if (entry.id === id && entry.name !== check.name) {
      entry.name = check.name;
      changed = true;
    }
  }
  if (changed) writeItem(SCORES_KEY, JSON.stringify(entries));
}

/* ------------------------------ Pending -------------------------------- */

function parsePending(raw: string | null): PendingRun | null {
  if (!raw) return null;
  try {
    const r = JSON.parse(raw) as Record<string, unknown>;
    if (
      typeof r.name !== 'string' ||
      typeof r.score !== 'number' ||
      typeof r.time !== 'number' ||
      typeof r.stars !== 'number'
    ) {
      return null;
    }
    return {
      name: r.name,
      score: Math.floor(r.score),
      time: r.time,
      stars: Math.floor(r.stars),
      platform: r.platform === 'android' ? 'android' : 'web',
      at: typeof r.at === 'number' ? r.at : Date.now(),
    };
  } catch {
    return null;
  }
}

export function getPendingRun(): PendingRun | null {
  return parsePending(readItem(PENDING_KEY));
}

function queuePendingRun(run: StoredRun): void {
  const existing = getPendingRun();
  if (!existing || run.score > existing.score || (run.score === existing.score && run.time > existing.time)) {
    const pending: PendingRun = { ...run, at: Date.now() };
    writeItem(PENDING_KEY, JSON.stringify(pending));
  }
}

export function clearPendingRun(): void {
  removeItem(PENDING_KEY);
}

/* ------------------------------- Cache --------------------------------- */

interface CacheEntry {
  entries: GlobalEntry[];
  total: number;
  me: GlobalEntry | null;
  savedAt: number;
}

function readCache(): Partial<Record<BoardPeriod, CacheEntry>> {
  const raw = readItem(CACHE_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Partial<Record<BoardPeriod, CacheEntry>> = {};
    for (const period of ['all', 'week'] as const) {
      const c = parsed[period] as Record<string, unknown> | undefined;
      if (c && Array.isArray(c.entries) && typeof c.savedAt === 'number') {
        out[period] = {
          entries: c.entries as GlobalEntry[],
          total: typeof c.total === 'number' ? c.total : (c.entries as unknown[]).length,
          me: (c.me as GlobalEntry | null) ?? null,
          savedAt: c.savedAt,
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function getCachedBoard(period: BoardPeriod): BoardData | null {
  const entry = readCache()[period];
  if (!entry) return null;
  return { ...entry, cached: true };
}

function saveCachedBoard(period: BoardPeriod, data: BoardData): void {
  const cache = readCache();
  cache[period] = { entries: data.entries, total: data.total, me: data.me, savedAt: data.savedAt };
  try {
    writeItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    /* ignore quota errors */
  }
}

/* ----------------------------- Supabase -------------------------------- */

const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
const SUPABASE_URL = (env.VITE_SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
const SUPABASE_KEY = (env.VITE_SUPABASE_ANON_KEY ?? '').trim();

/** True when the build was configured with a Supabase project. */
export function isGlobalEnabled(): boolean {
  return /^https?:\/\/[^\s]+$/i.test(SUPABASE_URL) && SUPABASE_KEY.length > 0;
}

class RpcError extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.name = 'RpcError';
    this.code = code;
  }
}

const KNOWN_ERRORS = new Set<SubmitErrorCode>([
  'invalid_name',
  'name_blocked',
  'invalid_score',
  'invalid_time',
  'invalid_stars',
  'score_out_of_range',
  'invalid_device',
  'invalid_platform',
  'unavailable',
  'offline',
]);

function toErrorCode(raw: string): SubmitErrorCode {
  return KNOWN_ERRORS.has(raw as SubmitErrorCode) ? (raw as SubmitErrorCode) : 'unknown';
}

async function postRpc<T>(fn: string, body: unknown, timeoutMs = 6500): Promise<T> {
  if (!isGlobalEnabled()) throw new RpcError('unavailable');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      let code = 'unknown';
      try {
        const data = (await res.json()) as { message?: unknown };
        if (typeof data.message === 'string') code = data.message;
      } catch {
        /* non-JSON error body */
      }
      throw new RpcError(code);
    }
    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof RpcError) throw err;
    throw new RpcError('offline');
  } finally {
    clearTimeout(timer);
  }
}

interface RawEntry {
  rank?: number;
  name?: string;
  score?: number;
  time_s?: number;
  stars?: number;
  level?: number;
  platform?: string;
  achieved_at?: string;
  is_me?: boolean;
}

interface RawBoard {
  entries?: RawEntry[];
  total?: number;
  me?: RawEntry | null;
}

interface RawSubmit {
  updated?: boolean;
  rank?: number;
  entry?: RawEntry | null;
}

function mapEntry(raw: RawEntry, meFallback = false): GlobalEntry {
  return {
    rank: Number(raw.rank) || 0,
    name: typeof raw.name === 'string' ? raw.name : DEFAULT_NICKNAME,
    score: Number(raw.score) || 0,
    time: Number(raw.time_s) || 0,
    stars: Number(raw.stars) || 0,
    level: Number(raw.level) || 1,
    platform: typeof raw.platform === 'string' ? raw.platform : 'web',
    achievedAt: typeof raw.achieved_at === 'string' ? raw.achieved_at : new Date().toISOString(),
    isMe: raw.is_me === true || meFallback,
  };
}

function mapSubmitEntry(raw: RawEntry): SubmitEntry {
  const mapped = mapEntry(raw, true);
  return {
    name: mapped.name,
    score: mapped.score,
    time: mapped.time,
    stars: mapped.stars,
    level: mapped.level,
    platform: mapped.platform,
    achievedAt: mapped.achievedAt,
  };
}

/**
 * Sends a finished run to the global board. Offline/unknown failures are
 * queued so the best unsent score is retried automatically later.
 */
export async function submitRun(
  run: RunInput,
  options: { queueOnOffline?: boolean } = {},
): Promise<SubmitOutcome> {
  const nameCheck = checkName(run.name);
  if (!nameCheck.ok) return { ok: false, code: nameCheck.code };
  const scoreError = checkScore(run);
  if (scoreError) return { ok: false, code: scoreError };
  if (!isGlobalEnabled()) return { ok: false, code: 'unavailable' };

  const payload: StoredRun = {
    name: nameCheck.name,
    score: Math.max(0, Math.floor(run.score)),
    time: run.time,
    stars: run.stars,
    platform: detectPlatform(),
  };

  try {
    const raw = await postRpc<RawSubmit>('submit_score', {
      p_device: getDeviceId(),
      p_name: payload.name,
      p_score: payload.score,
      p_time: payload.time,
      p_stars: payload.stars,
      p_platform: payload.platform,
    });
    const pending = getPendingRun();
    if (pending && pending.score <= payload.score) clearPendingRun();
    return {
      ok: true,
      updated: raw.updated === true,
      rank: Number(raw.rank) || 0,
      entry: raw.entry ? mapSubmitEntry(raw.entry) : null,
    };
  } catch (err) {
    const code = toErrorCode(err instanceof RpcError ? err.code : 'unknown');
    if (options.queueOnOffline !== false && (code === 'offline' || code === 'unknown')) {
      queuePendingRun(payload);
    }
    return { ok: false, code };
  }
}

let pendingFlush: Promise<SubmitOutcome | null> | null = null;

/** Retries the queued best run (if any). Safe to call often; deduplicates concurrent calls. */
export function flushPendingRun(): Promise<SubmitOutcome | null> {
  if (pendingFlush) return pendingFlush;
  const pending = getPendingRun();
  if (!pending || !isGlobalEnabled()) return Promise.resolve(null);
  pendingFlush = submitRun(pending, { queueOnOffline: false })
    .then((outcome) => {
      if (outcome.ok) {
        const current = getPendingRun();
        if (current && current.at === pending.at) clearPendingRun();
      } else if (outcome.code !== 'offline' && outcome.code !== 'unknown' && outcome.code !== 'unavailable') {
        // Permanently rejected (e.g. invalid data): drop it so it doesn't block the queue.
        clearPendingRun();
      }
      return outcome;
    })
    .finally(() => {
      pendingFlush = null;
    });
  return pendingFlush;
}

/**
 * Fetches the global board (top 50 + own rank). On network failure falls back
 * to the last cached response (flagged `cached: true`); throws only when no
 * cache exists or the feature is disabled.
 */
export async function loadLeaderboard(period: BoardPeriod): Promise<BoardData> {
  if (!isGlobalEnabled()) throw new RpcError('unavailable');
  try {
    const raw = await postRpc<RawBoard>('get_leaderboard', {
      p_limit: GLOBAL_LIMIT,
      p_days: period === 'week' ? 7 : null,
      p_device: getDeviceId(),
    });
    const data: BoardData = {
      entries: Array.isArray(raw.entries) ? raw.entries.map((e) => mapEntry(e)) : [],
      total: Number(raw.total) || 0,
      me: raw.me ? mapEntry(raw.me, true) : null,
      savedAt: Date.now(),
    };
    saveCachedBoard(period, data);
    return data;
  } catch (err) {
    const code = toErrorCode(err instanceof RpcError ? err.code : 'unknown');
    const cached = getCachedBoard(period);
    if (cached && (code === 'offline' || code === 'unknown')) return cached;
    throw new RpcError(code);
  }
}

/** Normalizes an error thrown by `loadLeaderboard` into a UI-friendly code. */
export function boardErrorCode(err: unknown): SubmitErrorCode {
  return toErrorCode(err instanceof RpcError ? err.code : 'unknown');
}
