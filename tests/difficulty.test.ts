import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_TIER,
  PLAYER_OMEGA,
  STAR_LIFE,
  TAU,
  TIER_SECONDS,
  accentHueAt,
  formatScore,
  formatTime,
  hazardSpeedAt,
  multiplierAt,
  starIntervalAt,
  starValueAt,
  survivalRateAt,
  tierAt,
  waveGapAt,
} from '../src/difficulty.ts';
import { WAVES, availableWaves, pickWave } from '../src/waves.ts';

test('tier rises every 15 seconds and caps at MAX_TIER', () => {
  assert.equal(tierAt(0), 0);
  assert.equal(tierAt(TIER_SECONDS - 0.001), 0);
  assert.equal(tierAt(TIER_SECONDS), 1);
  assert.equal(tierAt(77), 5);
  assert.equal(tierAt(MAX_TIER * TIER_SECONDS), MAX_TIER);
  assert.equal(tierAt(10_000), MAX_TIER);
  assert.equal(tierAt(-5), 0);
});

test('score multiplier grows linearly and is capped', () => {
  assert.equal(multiplierAt(0), 1);
  assert.equal(multiplierAt(15), 1.25);
  assert.equal(multiplierAt(30), 1.5);
  assert.equal(multiplierAt(150), 3.5);
  assert.equal(multiplierAt(1_000_000), 3.5);
  assert.equal(multiplierAt(200), multiplierAt(1_000_000));
});

test('survival rate increases with time', () => {
  assert.equal(survivalRateAt(0), 10);
  assert.equal(survivalRateAt(15), 12.5);
  assert.equal(survivalRateAt(150), 35);
  assert.ok(survivalRateAt(300) >= survivalRateAt(150));
});

test('star value is always a whole number and rises with the multiplier', () => {
  assert.equal(starValueAt(0), 20);
  assert.equal(starValueAt(15), 25);
  assert.equal(starValueAt(30), 30);
  for (let t = 0; t <= 600; t += 0.5) {
    assert.equal(Number.isInteger(starValueAt(t)), true, `non-integer star value at t=${t}`);
  }
  assert.ok(starValueAt(150) > starValueAt(30));
});

test('hazard speed rises monotonically and approaches a finite cap', () => {
  assert.equal(hazardSpeedAt(0), 0.9);
  assert.ok(hazardSpeedAt(0) < 1.45 / (Math.PI / PLAYER_OMEGA), 'opening darts must travel slower than half a lap');
  let previous = -Infinity;
  for (let t = 0; t <= 600; t += 1) {
    const v = hazardSpeedAt(t);
    assert.ok(v > previous, `speed must increase at t=${t}`);
    previous = v;
  }
  assert.ok(Math.abs(hazardSpeedAt(100_000) - 1.85) < 0.001);
  assert.ok(hazardSpeedAt(100_000) <= 1.85);
});

test('wave gap shrinks monotonically but never below its floor', () => {
  let previous = Infinity;
  for (let t = 0; t <= 600; t += 1) {
    const gap = waveGapAt(t);
    assert.ok(gap < previous, `gap must shrink at t=${t}`);
    assert.ok(gap >= 0.34);
    previous = gap;
  }
  assert.ok(Math.abs(waveGapAt(0) - 1.19) < 0.001);
  assert.ok(Math.abs(waveGapAt(100_000) - 0.34) < 0.001);
});

test('stars stay on the ring for a fixed lifetime and spawn faster over time', () => {
  assert.ok(STAR_LIFE >= 3 && STAR_LIFE <= 6);
  assert.equal(starIntervalAt(0), 2.7);
  assert.ok(starIntervalAt(100) < starIntervalAt(0));
  assert.equal(starIntervalAt(100_000), 1.4);
});

test('player completes a lap in under 3.2 seconds (feel check)', () => {
  const lap = TAU / PLAYER_OMEGA;
  assert.ok(lap > 2.5 && lap < 3.2, `lap time was ${lap}`);
});

test('accent hue keeps shifting across tiers', () => {
  assert.equal(accentHueAt(0), 192);
  assert.ok(accentHueAt(150) > accentHueAt(0));
  assert.equal(accentHueAt(100_000), accentHueAt(150));
});

test('formatTime and formatScore helpers', () => {
  assert.equal(formatTime(0), '0:00');
  assert.equal(formatTime(7.9), '0:07');
  assert.equal(formatTime(65), '1:05');
  assert.equal(formatTime(-3), '0:00');
  assert.equal(formatScore(0), '0');
  assert.equal(formatScore(999), '999');
  assert.equal(formatScore(1250), '1.250');
  assert.equal(formatScore(1234567.9), '1.234.567');
});

test('waves unlock progressively and every pattern is valid', () => {
  const ids = new Set<string>();
  let lastUnlock = -1;
  for (const wave of WAVES) {
    assert.equal(ids.has(wave.id), false, `duplicate id ${wave.id}`);
    ids.add(wave.id);
    assert.ok(wave.unlock > lastUnlock, 'unlock times must be increasing');
    lastUnlock = wave.unlock;
    assert.ok(wave.weight > 0);
    assert.ok(wave.gapMul > 0);
    const darts = wave.make(1.23);
    assert.ok(darts.length >= 1, `${wave.id} must spawn at least one dart`);
    for (const d of darts) {
      assert.ok((d.delay ?? 0) >= 0);
      assert.ok(Math.abs(d.angVel ?? 0) <= 1, 'angular drift stays gentle');
      assert.ok((d.speedMul ?? 1) > 0);
      if (!d.aimed) assert.equal(typeof d.angle, 'number');
    }
  }
  assert.deepEqual(availableWaves(0).map((w) => w.id), ['single']);
  assert.equal(availableWaves(105).length, WAVES.length);
  assert.equal(availableWaves(10_000).length, WAVES.length);
});

test('pickWave never returns a locked pattern and avoids immediate repeats', () => {
  let seed = 42;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  const allowedAt5 = new Set(availableWaves(5).map((w) => w.id));
  for (let i = 0; i < 200; i++) {
    assert.ok(allowedAt5.has(pickWave(5, rng).id));
  }

  const all = new Set(WAVES.map((w) => w.id));
  for (const lastId of all) {
    for (let i = 0; i < 100; i++) {
      const picked = pickWave(10_000, rng, lastId).id;
      assert.notEqual(picked, lastId);
    }
  }
});
