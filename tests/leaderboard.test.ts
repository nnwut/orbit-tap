import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkName,
  checkScore,
  expectedSurvivalPoints,
  isPlausibleScore,
  levelForTime,
  maxStarsForTime,
  normalizeName,
  scoreBounds,
} from '../src/scoreValidation.ts';
import {
  DEFAULT_NICKNAME,
  LOCAL_LIMIT,
  formatBoardDate,
  getLocalScores,
  getNickname,
  insertLocalScore,
  recordLocalScore,
  renameLocalScore,
  saveNickname,
  sortLocalScores,
  type LocalScore,
} from '../src/leaderboard.ts';
import { MAX_TIER, TIER_SECONDS, starIntervalAt, survivalRateAt } from '../src/difficulty.ts';

/* --------------------------- Name validation --------------------------- */

test('normalizeName trims, collapses whitespace and normalizes unicode', () => {
  assert.equal(normalizeName('  Rina   A  '), 'Rina A');
  assert.equal(normalizeName('Ｒｉｎａ'), 'Rina');
  assert.equal(normalizeName('   '), '');
});

test('checkName accepts normal nicknames and returns the normalized form', () => {
  assert.deepEqual(checkName('  Rina_01 '), { ok: true, name: 'Rina_01' });
  assert.deepEqual(checkName('Jürgen'), { ok: true, name: 'Jürgen' });
  assert.deepEqual(checkName('小明'), { ok: true, name: '小明' });
  assert.deepEqual(checkName('A.B-C'), { ok: true, name: 'A.B-C' });
  assert.deepEqual(checkName('123456789012'), { ok: true, name: '123456789012' });
});

test('checkName rejects too short, too long and unsupported characters', () => {
  assert.deepEqual(checkName(''), { ok: false, code: 'invalid_name' });
  assert.deepEqual(checkName('A'), { ok: false, code: 'invalid_name' });
  assert.deepEqual(checkName('   A   '), { ok: false, code: 'invalid_name' });
  assert.deepEqual(checkName('1234567890123'), { ok: false, code: 'invalid_name' });
  assert.deepEqual(checkName('Rina!'), { ok: false, code: 'invalid_name' });
  assert.deepEqual(checkName('<script>'), { ok: false, code: 'invalid_name' });
  assert.deepEqual(checkName('Rina🌸'), { ok: false, code: 'invalid_name' });
});

test('checkName blocks crude words case-insensitively, including inside names', () => {
  assert.deepEqual(checkName('bangsat'), { ok: false, code: 'name_blocked' });
  assert.deepEqual(checkName('Si Anjing'), { ok: false, code: 'name_blocked' });
  assert.deepEqual(checkName('FuCkMe'), { ok: false, code: 'name_blocked' });
});

/* --------------------------- Score validation -------------------------- */

test('expectedSurvivalPoints matches integrating the survival rate', () => {
  for (const t of [0, 5, 14.5, 15, 29.9, 30, 75, 150, 160, 600]) {
    // Midpoint integration of the piecewise-constant rate.
    const steps = 20000;
    const dt = t / steps;
    let area = 0;
    for (let i = 0; i < steps; i++) area += survivalRateAt((i + 0.5) * dt) * dt;
    assert.ok(
      Math.abs(expectedSurvivalPoints(t) - area) < 0.01,
      `t=${t}: expected ${expectedSurvivalPoints(t)}, integrated ${area}`,
    );
  }
});

test('expectedSurvivalPoints is continuous at tier boundaries and caps the multiplier', () => {
  for (let tier = 1; tier <= MAX_TIER; tier++) {
    const t = tier * TIER_SECONDS;
    const before = expectedSurvivalPoints(t - 1e-6);
    const after = expectedSurvivalPoints(t);
    assert.ok(Math.abs(after - before) < 1e-4, `tier ${tier} boundary jumps`);
  }
  const diffAtCap = expectedSurvivalPoints(200) - expectedSurvivalPoints(150);
  // After MAX_TIER the rate stays at 10 * 3.5 = 35 points/s.
  assert.ok(Math.abs(diffAtCap - 35 * 50) < 1e-6);
});

test('maxStarsForTime follows the first 2.4 s spawn and the 1.4 s minimum interval', () => {
  assert.equal(maxStarsForTime(0), 0);
  assert.equal(maxStarsForTime(2.39), 0);
  assert.equal(maxStarsForTime(2.4), 1);
  assert.equal(maxStarsForTime(3.79), 1);
  assert.equal(maxStarsForTime(3.8), 2);
  for (const t of [10, 60, 300]) {
    assert.ok(starIntervalAt(t) >= 1.4);
  }
  // 5 minutes: 1 + floor((300 - 2.4) / 1.4) = 213 spawns at most.
  assert.equal(maxStarsForTime(300), 1 + Math.floor((300 - 2.4) / 1.4));
});

test('checkScore accepts genuine runs and rejects impossible ones', () => {
  // 12 s survived (120 points) + 2 stars at x1 (40) = 160.
  assert.equal(checkScore({ score: 160, time: 12, stars: 2 }), null);
  assert.equal(isPlausibleScore({ score: 160, time: 12, stars: 2 }), true);
  // Score rounded down from a fractional survival time (124.0) is still accepted.
  assert.equal(checkScore({ score: 164, time: 12.4, stars: 2 }), null);
  // High tier: 0..150 s across tiers 0..9 plus 10 s at x3.5 = 3537.5 survival points.
  const survival = expectedSurvivalPoints(160);
  assert.ok(Math.abs(survival - 3537.5) < 1e-6);
  // 3 stars at x3.5 are worth 70 each → 3747.5 (score is floored to 3747).
  assert.equal(checkScore({ score: 3747, time: 160, stars: 3 }), null);

  assert.equal(checkScore({ score: 999999, time: 10, stars: 0 }), 'score_out_of_range');
  assert.equal(checkScore({ score: 160 + 500, time: 12, stars: 2 }), 'score_out_of_range');
  assert.equal(checkScore({ score: 40, time: 12, stars: 0 }), 'score_out_of_range');
  assert.equal(checkScore({ score: 160, time: 3, stars: 5 }), 'invalid_stars');
  assert.equal(checkScore({ score: 40, time: 3, stars: 1.5 }), 'invalid_stars');
  assert.equal(checkScore({ score: 100.5, time: 10, stars: 0 }), 'invalid_score');
  assert.equal(checkScore({ score: -1, time: 10, stars: 0 }), 'invalid_score');
  assert.equal(checkScore({ score: 100, time: -1, stars: 0 }), 'invalid_time');
  assert.equal(checkScore({ score: 100, time: Number.NaN, stars: 0 }), 'invalid_time');
  assert.equal(checkScore({ score: 100, time: 10, stars: 0.2 }), 'invalid_stars');
});

test('scoreBounds brackets the survival integral and star values 20..70', () => {
  const { min, max } = scoreBounds(20, 2);
  const survival = expectedSurvivalPoints(20);
  assert.equal(min, Math.floor(survival) + 40 - 2);
  assert.equal(max, Math.ceil(survival) + 140 + 2);
  // The minimum score of a run with 0 stars is just the floored survival points.
  assert.equal(checkScore({ score: Math.floor(survival), time: 20, stars: 0 }), null);
  assert.equal(checkScore({ score: Math.floor(survival) - 3, time: 20, stars: 0 }), 'score_out_of_range');
});

test('levelForTime maps time to level numbers 1..11', () => {
  assert.equal(levelForTime(0), 1);
  assert.equal(levelForTime(14.99), 1);
  assert.equal(levelForTime(15), 2);
  assert.equal(levelForTime(150), 11);
  assert.equal(levelForTime(9999), 11);
  assert.equal(levelForTime(-5), 1);
});

/* ------------------------------ Local board ---------------------------- */

function sample(id: string, score: number, time = 10): LocalScore {
  return { id, name: id, score, time, stars: 0, level: levelForTime(time), date: 1_700_000_000_000 };
}

test('sortLocalScores orders by score, then time, then oldest first', () => {
  const list: LocalScore[] = [
    { ...sample('a', 100, 12), date: 200 },
    { ...sample('b', 200, 5), date: 300 },
    { ...sample('c', 100, 15), date: 400 },
    { ...sample('d', 100, 12), date: 100 },
  ];
  assert.deepEqual(
    sortLocalScores(list).map((e) => e.id),
    ['b', 'c', 'd', 'a'],
  );
  // The input is not mutated.
  assert.equal(list[0].id, 'a');
});

test('insertLocalScore computes the rank and trims the list to the local top 10', () => {
  const existing: LocalScore[] = Array.from({ length: LOCAL_LIMIT }, (_, i) =>
    sample(`old-${i}`, 100 + i * 10),
  );
  const top = insertLocalScore(existing, { name: 'Top', score: 999, time: 30, stars: 0 }, 'new-top', 5);
  assert.equal(top.rank, 1);
  assert.equal(top.entries.length, LOCAL_LIMIT);
  assert.equal(top.entries[0].id, 'new-top');
  assert.equal(top.entries[0].name, 'Top');
  assert.equal(top.entries[0].level, levelForTime(30));
  assert.equal(top.entries.at(-1)?.id, 'old-1');

  const low = insertLocalScore(existing, { name: 'Low', score: 1, time: 1, stars: 0 }, 'new-low', 5);
  assert.equal(low.rank, LOCAL_LIMIT + 1);
  assert.equal(low.entries.length, LOCAL_LIMIT);
  assert.ok(!low.entries.some((e) => e.id === 'new-low'));

  // An invalid nickname falls back to the default name.
  const fallback = insertLocalScore([], { name: '!', score: 10, time: 1, stars: 0 }, 'x', 5);
  assert.equal(fallback.entry.name, DEFAULT_NICKNAME);
});

test('formatBoardDate labels today, yesterday and older dates', () => {
  const now = new Date(2026, 11, 27, 15, 0, 0).getTime();
  const today = new Date(2026, 11, 27, 0, 5, 0).getTime();
  const yesterday = new Date(2026, 11, 26, 23, 55, 0).getTime();
  const earlierThisYear = new Date(2026, 2, 5, 12, 0, 0).getTime();
  const lastYear = new Date(2025, 2, 5, 12, 0, 0).getTime();
  assert.equal(formatBoardDate(today, now), 'Hari ini');
  assert.equal(formatBoardDate(yesterday, now), 'Kemarin');
  assert.equal(formatBoardDate(earlierThisYear, now), '05/03');
  assert.equal(formatBoardDate(lastYear, now), '05/03/2025');
});

test('local board, nickname and rename work against a fake localStorage', () => {
  const store = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, String(value)),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  };
  (globalThis as unknown as { window: unknown }).window = { localStorage };

  assert.deepEqual(getLocalScores(), []);
  assert.equal(getNickname(), '');

  const first = recordLocalScore({ name: 'Rina', score: 500, time: 40, stars: 2 }, 1000);
  assert.equal(first.rank, 1);
  const second = recordLocalScore({ name: 'Budi', score: 900, time: 60, stars: 1 }, 2000);
  assert.equal(second.rank, 1);
  const third = recordLocalScore({ name: 'Cici', score: 100, time: 10, stars: 0 }, 3000);
  assert.equal(third.rank, 3);

  let scores = getLocalScores();
  assert.deepEqual(
    scores.map((e) => [e.name, e.score]),
    [
      ['Budi', 900],
      ['Rina', 500],
      ['Cici', 100],
    ],
  );

  // Rename only touches the matching row and ignores invalid names.
  renameLocalScore(third.entry.id, '  Cici   Renamed ');
  renameLocalScore(third.entry.id, 'x');
  scores = getLocalScores();
  assert.equal(scores[2].name, 'Cici Renamed');

  saveNickname('  Rina  ');
  assert.equal(getNickname(), 'Rina');
  saveNickname('   ');
  assert.equal(getNickname(), '');

  // Corrupted storage never crashes and is ignored.
  store.set('orbit-tap.scores.v1', '{not json');
  assert.deepEqual(getLocalScores(), []);
  store.set('orbit-tap.scores.v1', JSON.stringify([{ id: 'bad' }, { ...scores[0], score: 77.9 }]));
  const parsed = getLocalScores();
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].score, 77);
});
