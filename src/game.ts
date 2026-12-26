/**
 * Orbit Tap — core game.
 *
 * One-tap endless arcade: you orbit a glowing core and tap to reverse
 * direction. Incoming darts cross your orbit ring; surviving longer makes
 * everything faster, denser and introduces new wave patterns. Stars appear
 * on the ring for bonus score. There is no end — only your best run.
 */

import {
  TAU,
  accentHueAt,
  hazardSpeedAt,
  multiplierAt,
  starIntervalAt,
  starValueAt,
  survivalRateAt,
  tierAt,
  waveGapAt,
  STAR_LIFE,
  PLAYER_OMEGA,
} from './difficulty.ts';
import { pickWave } from './waves.ts';
import type { Sfx } from './audio.ts';
import { loadBest, saveBest } from './storage.ts';

export type GameState = 'menu' | 'playing' | 'paused' | 'dying' | 'gameover';

export interface GameResult {
  score: number;
  time: number;
  stars: number;
  tier: number;
  best: number;
  isBest: boolean;
}

export interface GameHooks {
  onStateChange?: (state: GameState) => void;
  onGameOver?: (result: GameResult) => void;
  onTierUp?: (tier: number, mult: number) => void;
  onFirstFlip?: () => void;
}

export interface GameOptions {
  sfx: Sfx;
  hooks?: GameHooks;
  reducedMotion?: boolean;
}

/* ------------------------------------------------------------------ */
/* Geometry (all ratios are relative to U = min(viewport width/height)) */
/* ------------------------------------------------------------------ */

const R_K = 0.3; // orbit radius
const CORE_K = 0.085; // core radius
const PLAYER_K = 0.034;
const HAZARD_K = 0.032;
const STAR_K = 0.037;
const WARN_K = 0.455; // radius of the off-screen warning markers
const SPAWN_R = 2.45; // hazard spawn distance in orbit radii
const CORE_ABSORB = CORE_K / R_K; // hazard disappears once inside the core
const TRAIL_LIFE = 0.24; // seconds
const FLIP_COOLDOWN = 0.05; // seconds
const DEATH_TIME = 0.9; // seconds of death animation before the result screen

/* ------------------------------------------------------------------ */
/* Entities                                                            */
/* ------------------------------------------------------------------ */

interface Hazard {
  angle: number;
  radius: number; // orbit radii
  speed: number; // orbit radii per second
  angVel: number; // rad/s
  delay: number; // seconds until it becomes visible
  wait: number; // seconds waiting at the edge (aimed telegraph)
  aimed: boolean;
}

interface RingStar {
  angle: number;
  life: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  drag: number;
}

interface RingFx {
  x: number;
  y: number;
  age: number;
  life: number;
  from: number;
  to: number;
  color: string; // "r,g,b"
  width: number;
}

interface Popup {
  x: number;
  y: number;
  text: string;
  age: number;
  life: number;
  color: string;
  size: number;
}

interface BgStar {
  x: number; // 0..1 normalized
  y: number;
  r: number;
  phase: number;
  speed: number;
  base: number;
  tw: number;
  vy: number;
  color: string;
}

interface Sprite {
  canvas: HTMLCanvasElement;
  size: number; // logical (CSS px) size
}

interface Sprites {
  player: Sprite;
  hazard: Sprite;
  star: Sprite;
  core: Sprite;
}

/* ------------------------------------------------------------------ */
/* Sprite helpers (pre-rendered for mobile performance)                */
/* ------------------------------------------------------------------ */

function beginSprite(logicalSize: number, scale: number) {
  const canvas = document.createElement('canvas');
  const px = Math.max(1, Math.ceil(logicalSize * scale));
  canvas.width = px;
  canvas.height = px;
  const g = canvas.getContext('2d')!;
  g.scale(px / logicalSize, px / logicalSize);
  return { canvas, g, size: logicalSize, m: logicalSize / 2 };
}

function makeGlowSprite(radius: number, rgb: string, alpha: number, scale: number): Sprite {
  const size = radius * 2;
  const { canvas, g, m } = beginSprite(size, scale);
  const grad = g.createRadialGradient(m, m, 0, m, m, radius);
  grad.addColorStop(0, `rgba(${rgb}, ${alpha})`);
  grad.addColorStop(0.42, `rgba(${rgb}, ${alpha * 0.45})`);
  grad.addColorStop(1, `rgba(${rgb}, 0)`);
  g.fillStyle = grad;
  g.beginPath();
  g.arc(m, m, radius, 0, TAU);
  g.fill();
  return { canvas, size };
}

function makeOrbSprite(radius: number, rgb: string, midColor: string, edgeColor: string, scale: number): Sprite {
  const glowR = radius * 3.2;
  const size = glowR * 2;
  const { canvas, g, m } = beginSprite(size, scale);

  const glow = g.createRadialGradient(m, m, 0, m, m, glowR);
  glow.addColorStop(0, `rgba(${rgb}, 0.68)`);
  glow.addColorStop(0.3, `rgba(${rgb}, 0.4)`);
  glow.addColorStop(0.62, `rgba(${rgb}, 0.12)`);
  glow.addColorStop(1, `rgba(${rgb}, 0)`);
  g.fillStyle = glow;
  g.fillRect(0, 0, size, size);

  const disc = g.createRadialGradient(m - radius * 0.3, m - radius * 0.3, radius * 0.08, m, m, radius);
  disc.addColorStop(0, '#ffffff');
  disc.addColorStop(0.5, midColor);
  disc.addColorStop(1, edgeColor);
  g.fillStyle = disc;
  g.beginPath();
  g.arc(m, m, radius, 0, TAU);
  g.fill();

  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.beginPath();
  g.arc(m - radius * 0.34, m - radius * 0.38, radius * 0.2, 0, TAU);
  g.fill();

  return { canvas, size };
}

function makeStarSprite(radius: number, scale: number): Sprite {
  const glowR = radius * 3.4;
  const size = glowR * 2;
  const { canvas, g, m } = beginSprite(size, scale);

  const glow = g.createRadialGradient(m, m, 0, m, m, glowR);
  glow.addColorStop(0, 'rgba(255, 205, 90, 0.75)');
  glow.addColorStop(0.3, 'rgba(255, 190, 70, 0.35)');
  glow.addColorStop(0.65, 'rgba(255, 170, 60, 0.1)');
  glow.addColorStop(1, 'rgba(255, 170, 60, 0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, size, size);

  g.save();
  g.translate(m, m);
  const outer = radius * 1.05;
  const inner = radius * 0.3;
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (i / 8) * TAU - Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
  const fill = g.createLinearGradient(0, -outer, 0, outer);
  fill.addColorStop(0, '#fff7d6');
  fill.addColorStop(0.5, '#ffd166');
  fill.addColorStop(1, '#ff9f43');
  g.fillStyle = fill;
  g.fill();
  g.strokeStyle = 'rgba(255, 250, 230, 0.9)';
  g.lineWidth = Math.max(1, radius * 0.08);
  g.lineJoin = 'round';
  g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.95)';
  g.beginPath();
  g.arc(0, 0, radius * 0.26, 0, TAU);
  g.fill();
  g.restore();

  return { canvas, size };
}

/* ------------------------------------------------------------------ */
/* Game                                                                */
/* ------------------------------------------------------------------ */

export class Game {
  state: GameState = 'menu';
  score = 0;
  time = 0;
  stars = 0;
  tier = 0;
  mult = 1;
  best = 0;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly sfx: Sfx;
  private readonly hooks: GameHooks;
  private readonly reducedMotion: boolean;

  // Layout
  private w = 1;
  private h = 1;
  private dpr = 1;
  private cx = 0;
  private cy = 0;
  private U = 1;
  private R = 1;
  private coreR = 1;
  private pR = 1;
  private hR = 1;
  private sR = 1;
  private warnR = 1;
  private sprites!: Sprites;

  // Run state
  private scoreFloat = 0;
  private playerAngle = -Math.PI / 2;
  private dir = 1;
  private trail: { a: number; life: number }[] = [];
  private hazards: Hazard[] = [];
  private ringStars: RingStar[] = [];
  private nextWaveIn = 0;
  private nextStarIn = 0;
  private lastWaveId: string | undefined;
  private firstFlipDone = false;
  private deathTimer = 0;

  // Presentation
  private clock = 0;
  private bgHue = 192;
  private bgStars: BgStar[] = [];
  private particles: Particle[] = [];
  private rings: RingFx[] = [];
  private popups: Popup[] = [];
  private corePulse = 0;
  private flipPop = 0;
  private flash = 0;
  private shake = 0;
  private shakeX = 0;
  private shakeY = 0;
  private flipCooldown = 0;

  constructor(canvas: HTMLCanvasElement, opts: GameOptions) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D is not supported in this browser.');
    this.ctx = ctx;
    this.sfx = opts.sfx;
    this.hooks = opts.hooks ?? {};
    this.reducedMotion = opts.reducedMotion ?? false;
    this.best = loadBest().score;
    this.buildBgStars();
  }

  /* ---------------------------- Public API --------------------------- */

  resize(width: number, height: number, dpr: number): void {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    const scale = Math.max(1, Math.min(dpr, 2));
    this.w = w;
    this.h = h;
    this.dpr = scale;
    this.canvas.width = Math.round(w * scale);
    this.canvas.height = Math.round(h * scale);
    this.cx = w / 2;
    this.cy = h / 2;
    this.U = Math.min(w, h);
    this.R = this.U * R_K;
    this.coreR = this.U * CORE_K;
    this.pR = this.U * PLAYER_K;
    this.hR = this.U * HAZARD_K;
    this.sR = this.U * STAR_K;
    this.warnR = this.U * WARN_K;
    this.sprites = {
      player: makeOrbSprite(this.pR, '95,230,255', '#b8f9ff', '#36c9ff', scale),
      hazard: makeGlowSprite(this.hR * 3.8, '255,77,109', 0.62, scale),
      star: makeStarSprite(this.sR, scale),
      core: makeOrbSprite(this.coreR, '80,200,255', '#b9f6ff', '#3aa8ff', scale),
    };
    this.buildBgStars();
  }

  start(): void {
    if (this.state === 'dying') return;
    this.resetRun();
    this.state = 'playing';
    this.hooks.onStateChange?.(this.state);
  }

  pause(): void {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.hooks.onStateChange?.(this.state);
  }

  resume(): void {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.hooks.onStateChange?.(this.state);
  }

  toMenu(): void {
    if (this.state === 'dying') return;
    this.hazards = [];
    this.ringStars = [];
    this.popups = [];
    this.score = 0;
    this.time = 0;
    this.tier = 0;
    this.mult = 1;
    this.dir = 1;
    this.state = 'menu';
    this.hooks.onStateChange?.(this.state);
  }

  /** Reverse orbit direction. Called on tap / click / key press. */
  flip(): void {
    if (this.state !== 'playing' || this.flipCooldown > 0) return;
    this.dir *= -1;
    this.flipCooldown = FLIP_COOLDOWN;
    this.flipPop = 1;

    const px = this.cx + Math.cos(this.playerAngle) * this.R;
    const py = this.cy + Math.sin(this.playerAngle) * this.R;
    this.rings.push({
      x: px, y: py, age: 0, life: 0.3,
      from: this.pR * 1.1, to: this.pR * 2.9, color: '125,249,255', width: 2,
    });
    this.spawnBurst(px, py, 5, ['#7df9ff', '#ffffff'], this.U * 0.32, 0.28);
    this.sfx.flip();

    if (!this.firstFlipDone) {
      this.firstFlipDone = true;
      this.hooks.onFirstFlip?.();
    }
  }

  /* ------------------------------ Update ----------------------------- */

  update(dtRaw: number): void {
    const dt = Math.max(0, Math.min(dtRaw, 1 / 30));
    this.clock += dt;
    this.updateBackground(dt);
    this.updateFx(dt);

    if (this.state === 'playing') {
      this.updatePlaying(dt);
    } else if (this.state === 'dying') {
      this.deathTimer -= dt;
      if (this.deathTimer <= 0) this.finishGameOver();
    } else if (this.state === 'menu' || this.state === 'gameover') {
      // Decorative slow orbit behind menus.
      this.playerAngle += 1.1 * dt;
      this.dir = 1;
      this.pushTrail();
    }
  }

  private resetRun(): void {
    this.time = 0;
    this.scoreFloat = 0;
    this.score = 0;
    this.stars = 0;
    this.tier = 0;
    this.mult = 1;
    this.playerAngle = -Math.PI / 2;
    this.dir = 1;
    this.trail = [];
    this.hazards = [];
    this.ringStars = [];
    this.particles = [];
    this.rings = [];
    this.popups = [];
    this.nextWaveIn = 1.7;
    this.nextStarIn = 2.4;
    this.lastWaveId = undefined;
    this.firstFlipDone = false;
    this.deathTimer = 0;
    this.corePulse = 0.9;
    this.flipPop = 0;
    this.flash = 0;
    this.shake = 0;
    this.flipCooldown = 0;
    this.bgHue = accentHueAt(0);
    this.best = loadBest().score;
  }

  private updatePlaying(dt: number): void {
    this.time += dt;
    this.scoreFloat += survivalRateAt(this.time) * dt;
    this.score = Math.floor(this.scoreFloat);

    // Difficulty tier & score multiplier.
    const newTier = tierAt(this.time);
    if (newTier > this.tier) {
      this.tier = newTier;
      this.mult = multiplierAt(this.time);
      this.handleTierUp();
    }

    // Orbit.
    this.playerAngle += this.dir * PLAYER_OMEGA * dt;
    this.pushTrail();

    // Waves.
    this.nextWaveIn -= dt;
    if (this.nextWaveIn <= 0) this.spawnWave();

    // Stars.
    this.nextStarIn -= dt;
    if (this.nextStarIn <= 0) this.spawnStar();

    const px = this.cx + Math.cos(this.playerAngle) * this.R;
    const py = this.cy + Math.sin(this.playerAngle) * this.R;

    // Collect / expire stars.
    for (let i = this.ringStars.length - 1; i >= 0; i--) {
      const s = this.ringStars[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.ringStars.splice(i, 1);
        continue;
      }
      const sx = this.cx + Math.cos(s.angle) * this.R;
      const sy = this.cy + Math.sin(s.angle) * this.R;
      if (Math.hypot(px - sx, py - sy) < this.pR * 0.95 + this.sR * 0.75) {
        this.ringStars.splice(i, 1);
        this.collectStar(sx, sy);
      }
    }

    // Move hazards & check collisions.
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const hz = this.hazards[i];
      if (hz.delay > 0) {
        hz.delay -= dt;
        if (hz.delay <= 0 && hz.aimed) hz.angle = this.playerAngle;
        continue;
      }
      if (hz.wait > 0) {
        hz.wait -= dt;
        continue;
      }
      hz.radius -= hz.speed * dt;
      hz.angle += hz.angVel * dt;

      if (hz.radius <= CORE_ABSORB) {
        // Absorbed by the core: harmless, little visual reward.
        this.hazards.splice(i, 1);
        this.corePulse = Math.min(1.25, this.corePulse + 0.18);
        const rPx = hz.radius * this.R;
        this.spawnBurst(
          this.cx + Math.cos(hz.angle) * rPx,
          this.cy + Math.sin(hz.angle) * rPx,
          4, ['#ff4d6d', '#ffb3c0'], this.U * 0.22, 0.25,
        );
        continue;
      }

      const hx = this.cx + Math.cos(hz.angle) * hz.radius * this.R;
      const hy = this.cy + Math.sin(hz.angle) * hz.radius * this.R;
      if (Math.hypot(px - hx, py - hy) < this.pR * 0.68 + this.hR * 0.78) {
        this.die();
        return;
      }
    }
  }

  private updateBackground(dt: number): void {
    for (const s of this.bgStars) {
      s.y += s.vy * dt;
      if (s.y > 1.02) s.y -= 1.04;
    }
    const targetHue = accentHueAt(this.state === 'playing' || this.state === 'dying' ? this.time : 0);
    this.bgHue += (targetHue - this.bgHue) * Math.min(1, dt * 2.5);
  }

  private updateFx(dt: number): void {
    for (let i = this.trail.length - 1; i >= 0; i--) {
      this.trail[i].life -= dt;
      if (this.trail[i].life <= 0) this.trail.splice(i, 1);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      const damping = Math.exp(-p.drag * dt);
      p.vx *= damping;
      p.vy *= damping;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dt;
      if (r.age >= r.life) this.rings.splice(i, 1);
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i];
      p.age += dt;
      p.y -= this.U * 0.075 * dt;
      if (p.age >= p.life) this.popups.splice(i, 1);
    }

    this.corePulse = Math.max(0, this.corePulse - dt * 2.0);
    this.flipPop = Math.max(0, this.flipPop - dt * 5.5);
    this.flash = Math.max(0, this.flash - dt * 2.6);
    this.flipCooldown = Math.max(0, this.flipCooldown - dt);

    if (this.shake > 0.05) {
      this.shake *= Math.exp(-dt * 9);
      this.shakeX = (Math.random() * 2 - 1) * this.shake;
      this.shakeY = (Math.random() * 2 - 1) * this.shake;
    } else {
      this.shake = 0;
      this.shakeX = 0;
      this.shakeY = 0;
    }
  }

  private pushTrail(): void {
    this.trail.push({ a: this.playerAngle, life: TRAIL_LIFE });
    if (this.trail.length > 80) this.trail.splice(0, this.trail.length - 80);
  }

  /* --------------------------- Spawn / rules ------------------------- */

  private spawnWave(): void {
    const wave = pickWave(this.time, Math.random, this.lastWaveId);
    this.lastWaveId = wave.id;

    const speed = hazardSpeedAt(this.time);
    let base = Math.random() * TAU;
    if (wave.id === 'single' && this.time < 10) {
      // Gentle opening: darts travel slower than half a lap, so landing them
      // opposite of where a player who never flips would be means they come
      // from near where the player started — easy to read and easy to avoid.
      const travel = (SPAWN_R - 1) / speed;
      const predicted = this.playerAngle + this.dir * PLAYER_OMEGA * travel;
      base = predicted + Math.PI + (Math.random() - 0.5) * 1.2;
    }

    for (const d of wave.make(base)) {
      this.hazards.push({
        angle: d.aimed ? this.playerAngle : base + (d.angle ?? 0),
        radius: SPAWN_R,
        speed: speed * (d.speedMul ?? 1),
        angVel: d.angVel ?? 0,
        delay: d.delay ?? 0,
        wait: d.aimed ? 0.6 : 0,
        aimed: d.aimed ?? false,
      });
    }

    this.nextWaveIn = Math.max(0.22, waveGapAt(this.time) * wave.gapMul);
  }

  private spawnStar(): void {
    for (let attempt = 0; attempt < 8; attempt++) {
      const angle = Math.random() * TAU;
      const clear = this.ringStars.every((s) => angularDistance(angle, s.angle) > 0.7);
      if (clear) {
        this.ringStars.push({ angle, life: STAR_LIFE });
        break;
      }
    }
    this.nextStarIn = starIntervalAt(this.time) + Math.random() * 0.5;
  }

  private collectStar(sx: number, sy: number): void {
    const value = Math.round(starValueAt(this.time));
    this.scoreFloat += value;
    this.score = Math.floor(this.scoreFloat);
    this.stars += 1;
    this.corePulse = Math.min(1.3, this.corePulse + 0.45);

    this.spawnBurst(sx, sy, 10, ['#ffd166', '#ffe9b0', '#ffb347'], this.U * 0.5, 0.5);
    this.rings.push({
      x: sx, y: sy, age: 0, life: 0.35,
      from: this.sR, to: this.sR * 2.7, color: '255,209,102', width: 2,
    });
    this.popups.push({
      x: sx, y: sy, text: `+${value}`, age: 0, life: 0.9,
      color: '#ffd166', size: this.U * 0.05,
    });
    this.sfx.star();
  }

  private handleTierUp(): void {
    this.corePulse = 1.25;
    this.flash = 0.6;
    if (!this.reducedMotion) this.shake = Math.max(this.shake, this.U * 0.009);
    this.rings.push({
      x: this.cx, y: this.cy, age: 0, life: 0.65,
      from: this.coreR * 1.1, to: this.R * 1.55, color: '150,210,255', width: 3,
    });
    this.sfx.tierUp();
    this.hooks.onTierUp?.(this.tier, this.mult);
  }

  private die(): void {
    if (this.state !== 'playing') return;
    const px = this.cx + Math.cos(this.playerAngle) * this.R;
    const py = this.cy + Math.sin(this.playerAngle) * this.R;

    this.state = 'dying';
    this.deathTimer = DEATH_TIME;
    this.spawnBurst(px, py, 48, ['#7df9ff', '#ffffff', '#ff4d6d', '#ffb3c0'], this.U * 0.95, 0.85);
    this.rings.push({
      x: px, y: py, age: 0, life: 0.55,
      from: this.pR, to: this.U * 0.36, color: '255,120,140', width: 3,
    });
    if (!this.reducedMotion) this.shake = this.U * 0.034;
    this.flash = 0.75;
    this.sfx.hit();
    this.hooks.onStateChange?.(this.state);
  }

  private finishGameOver(): void {
    const previousBest = loadBest().score;
    const isBest = this.score > previousBest;
    if (isBest) {
      saveBest({ score: this.score, time: this.time, stars: this.stars });
    }
    this.best = Math.max(previousBest, this.score);
    // Keep the result screen clean: no frozen hazards/stars behind the card.
    this.hazards = [];
    this.ringStars = [];
    this.popups = [];
    this.state = 'gameover';
    const result: GameResult = {
      score: this.score,
      time: this.time,
      stars: this.stars,
      tier: this.tier,
      best: this.best,
      isBest,
    };
    this.hooks.onStateChange?.(this.state);
    this.hooks.onGameOver?.(result);
  }

  private spawnBurst(x: number, y: number, count: number, colors: string[], speed: number, life: number): void {
    const n = this.reducedMotion ? Math.ceil(count / 2) : count;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const sp = speed * (0.35 + Math.random() * 0.65);
      this.particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: life * (0.6 + Math.random() * 0.4),
        maxLife: life,
        size: this.U * (0.006 + Math.random() * 0.008),
        color: colors[(Math.random() * colors.length) | 0],
        drag: 3,
      });
    }
    if (this.particles.length > 320) {
      this.particles.splice(0, this.particles.length - 320);
    }
  }

  private buildBgStars(): void {
    const count = Math.max(36, Math.min(120, Math.round((this.w * this.h) / 11000)));
    const stars: BgStar[] = [];
    for (let i = 0; i < count; i++) {
      stars.push({
        x: Math.random(),
        y: Math.random(),
        r: 0.5 + Math.random() * 1.3,
        phase: Math.random() * TAU,
        speed: 0.6 + Math.random() * 1.8,
        base: 0.14 + Math.random() * 0.3,
        tw: 0.12 + Math.random() * 0.3,
        vy: 0.002 + Math.random() * 0.008,
        color: Math.random() < 0.22 ? '#9fe9ff' : '#cfe3ff',
      });
    }
    this.bgStars = stars;
  }

  /* ------------------------------ Render ----------------------------- */

  render(): void {
    const g = this.ctx;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';

    this.renderBackground(g);

    g.save();
    g.translate(this.shakeX, this.shakeY);

    this.renderCore(g);
    this.renderOrbitRing(g);
    this.renderStars(g);
    this.renderHazards(g);
    if (this.state !== 'dying') this.renderPlayer(g);
    this.renderFx(g);

    g.restore();

    if (this.flash > 0) {
      g.fillStyle = `rgba(255,255,255,${Math.min(0.5, this.flash * 0.36)})`;
      g.fillRect(0, 0, this.w, this.h);
    }
  }

  private renderBackground(g: CanvasRenderingContext2D): void {
    const { w, h, cx, cy } = this;
    g.fillStyle = '#050817';
    g.fillRect(0, 0, w, h);

    const hue = ((this.bgHue % 360) + 360) % 360;
    const rad = Math.max(w, h) * 0.72;
    const grad = g.createRadialGradient(cx, cy, 0, cx, cy, rad);
    grad.addColorStop(0, `hsla(${hue}, 85%, 55%, 0.2)`);
    grad.addColorStop(0.35, `hsla(${hue + 25}, 80%, 45%, 0.09)`);
    grad.addColorStop(1, 'hsla(230, 80%, 10%, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);

    for (const s of this.bgStars) {
      const alpha = s.base + s.tw * (0.5 + 0.5 * Math.sin(this.clock * s.speed + s.phase));
      g.globalAlpha = Math.max(0, alpha);
      g.fillStyle = s.color;
      g.beginPath();
      g.arc(s.x * w, s.y * h, s.r, 0, TAU);
      g.fill();
    }
    g.globalAlpha = 1;

    const vg = g.createRadialGradient(cx, cy, Math.min(w, h) * 0.25, cx, cy, Math.hypot(w, h) * 0.62);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.55)');
    g.fillStyle = vg;
    g.fillRect(0, 0, w, h);
  }

  private renderCore(g: CanvasRenderingContext2D): void {
    const { cx, cy, clock } = this;
    const pulse = 1 + 0.045 * Math.sin(clock * 3.2) + this.corePulse * 0.22;
    const core = this.sprites.core;
    const dw = core.size * pulse;
    g.drawImage(core.canvas, cx - dw / 2, cy - dw / 2, dw, dw);

    const hue = ((this.bgHue % 360) + 360) % 360;
    g.save();
    g.translate(cx, cy);
    g.lineCap = 'round';

    for (let i = 0; i < 2; i++) {
      const dirSign = i === 0 ? 1 : -1;
      const rot = clock * 0.55 * dirSign + i * 1.3;
      g.strokeStyle = `hsla(${hue + i * 35}, 95%, 72%, 0.55)`;
      g.lineWidth = Math.max(1.5, this.U * 0.004);
      g.beginPath();
      g.arc(0, 0, this.coreR * 1.62, rot, rot + 1.1);
      g.stroke();
      g.beginPath();
      g.arc(0, 0, this.coreR * 1.62, rot + Math.PI, rot + Math.PI + 1.1);
      g.stroke();
    }

    g.setLineDash([Math.max(1, this.U * 0.004), Math.max(5, this.U * 0.02)]);
    g.lineDashOffset = -clock * 12;
    g.strokeStyle = `hsla(${hue}, 90%, 78%, 0.35)`;
    g.lineWidth = Math.max(1.2, this.U * 0.003);
    g.beginPath();
    g.arc(0, 0, this.coreR * 2.0, 0, TAU);
    g.stroke();
    g.restore();
  }

  private renderOrbitRing(g: CanvasRenderingContext2D): void {
    const { cx, cy, R, clock } = this;
    const hue = ((this.bgHue % 360) + 360) % 360;

    g.save();
    g.strokeStyle = 'rgba(140, 180, 255, 0.14)';
    g.lineWidth = Math.max(1.2, this.U * 0.003);
    g.beginPath();
    g.arc(cx, cy, R, 0, TAU);
    g.stroke();

    // Dotted ring flowing in the current orbit direction.
    g.strokeStyle = `hsla(${hue}, 95%, 72%, 0.42)`;
    g.lineWidth = Math.max(1.6, this.U * 0.004);
    g.lineCap = 'round';
    g.setLineDash([1.2, Math.max(10, this.U * 0.03)]);
    g.lineDashOffset = -clock * 16 * this.dir * (this.state === 'playing' ? 1 : 0.6);
    g.beginPath();
    g.arc(cx, cy, R, 0, TAU);
    g.stroke();
    g.restore();
  }

  private renderStars(g: CanvasRenderingContext2D): void {
    const { cx, cy, R, clock } = this;
    const sprite = this.sprites.star;
    for (const s of this.ringStars) {
      const x = cx + Math.cos(s.angle) * R;
      const y = cy + Math.sin(s.angle) * R;
      const fade = s.life < 1 ? 0.45 + 0.55 * Math.abs(Math.sin(s.life * 16)) : 1;

      g.save();
      g.globalAlpha = fade;

      const spin = clock * 1.3 + s.angle;
      g.save();
      g.translate(x, y);
      g.rotate(spin);
      g.drawImage(sprite.canvas, -sprite.size / 2, -sprite.size / 2, sprite.size, sprite.size);
      g.restore();

      // Lifetime ring.
      const frac = Math.max(0, Math.min(1, s.life / STAR_LIFE));
      g.strokeStyle = 'rgba(255, 209, 102, 0.8)';
      g.lineWidth = Math.max(1.5, this.U * 0.004);
      g.lineCap = 'round';
      g.beginPath();
      g.arc(x, y, this.sR * 1.55, -Math.PI / 2, -Math.PI / 2 + TAU * frac);
      g.stroke();
      g.restore();
    }
  }

  private renderHazards(g: CanvasRenderingContext2D): void {
    const { cx, cy, clock, U } = this;
    const glow = this.sprites.hazard;
    const s = this.hR;

    for (const hz of this.hazards) {
      if (hz.delay > 0) continue;
      const rPx = hz.radius * this.R;
      const nx = Math.cos(hz.angle);
      const ny = Math.sin(hz.angle);

      if (rPx > this.warnR) {
        // Off-screen warning marker on the marker ring.
        const wx = cx + nx * this.warnR;
        const wy = cy + ny * this.warnR;
        const tx = -ny;
        const ty = nx;
        const len = Math.max(6, U * 0.016);
        const blink = 0.4 + 0.45 * (0.5 + 0.5 * Math.sin(clock * (hz.wait > 0 ? 26 : 11) + hz.angle * 3));

        g.save();
        g.strokeStyle = `rgba(255, 77, 109, ${blink})`;
        g.fillStyle = `rgba(255, 77, 109, ${blink * 0.35})`;
        g.lineWidth = Math.max(2, U * 0.006);
        g.lineCap = 'round';
        g.lineJoin = 'round';
        g.beginPath();
        g.moveTo(wx + tx * len * 0.75, wy + ty * len * 0.75);
        g.lineTo(wx - nx * len, wy - ny * len);
        g.lineTo(wx - tx * len * 0.75, wy - ty * len * 0.75);
        g.stroke();
        g.beginPath();
        g.arc(wx, wy, len * 0.9, 0, TAU);
        g.fill();

        if (hz.wait > 0) {
          // Aimed dart charging up: telegraph a dashed line across the ring.
          g.strokeStyle = 'rgba(255, 100, 125, 0.38)';
          g.lineWidth = Math.max(1.5, U * 0.004);
          g.setLineDash([6, 7]);
          g.lineDashOffset = -clock * 40;
          g.beginPath();
          g.moveTo(wx, wy);
          g.lineTo(cx + nx * this.coreR * 1.2, cy + ny * this.coreR * 1.2);
          g.stroke();
        }
        g.restore();
        continue;
      }

      const x = cx + nx * rPx;
      const y = cy + ny * rPx;

      g.save();
      g.translate(x, y);

      g.globalCompositeOperation = 'lighter';
      g.drawImage(glow.canvas, -glow.size / 2, -glow.size / 2, glow.size, glow.size);
      g.globalCompositeOperation = 'source-over';

      g.rotate(hz.angle); // local +x points outward from the core

      // Motion streak behind the dart.
      const streak = g.createLinearGradient(s * 0.5, 0, s * 3.4, 0);
      streak.addColorStop(0, 'rgba(255, 77, 109, 0.55)');
      streak.addColorStop(1, 'rgba(255, 77, 109, 0)');
      g.strokeStyle = streak;
      g.lineWidth = s * 0.55;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(s * 0.6, 0);
      g.lineTo(s * 3.2, 0);
      g.stroke();

      if (hz.wait > 0) {
        g.globalAlpha = 0.55 + 0.45 * Math.abs(Math.sin(clock * 22));
      }

      // Dart body (notched chevron pointing inward).
      g.beginPath();
      g.moveTo(-s * 1.35, 0);
      g.lineTo(s * 0.8, -s * 0.82);
      g.lineTo(s * 0.42, 0);
      g.lineTo(s * 0.8, s * 0.82);
      g.closePath();
      g.fillStyle = '#ff4d6d';
      g.fill();
      g.strokeStyle = 'rgba(255, 225, 230, 0.85)';
      g.lineWidth = Math.max(1, s * 0.12);
      g.lineJoin = 'round';
      g.stroke();

      g.restore();
    }
  }

  private renderPlayer(g: CanvasRenderingContext2D): void {
    const { cx, cy, R } = this;

    if (this.trail.length > 1) {
      g.save();
      g.globalCompositeOperation = 'lighter';
      for (const t of this.trail) {
        const f = t.life / TRAIL_LIFE;
        const x = cx + Math.cos(t.a) * R;
        const y = cy + Math.sin(t.a) * R;
        g.fillStyle = `rgba(110, 235, 255, ${0.17 * f * f})`;
        g.beginPath();
        g.arc(x, y, this.pR * (0.45 + 0.55 * f), 0, TAU);
        g.fill();
      }
      g.restore();
    }

    const px = cx + Math.cos(this.playerAngle) * R;
    const py = cy + Math.sin(this.playerAngle) * R;
    const sp = this.sprites.player;
    const dw = sp.size * (1 + this.flipPop * 0.28);
    g.drawImage(sp.canvas, px - dw / 2, py - dw / 2, dw, dw);
  }

  private renderFx(g: CanvasRenderingContext2D): void {
    // Expanding rings.
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (const r of this.rings) {
      const f = r.age / r.life;
      const eased = 1 - (1 - f) * (1 - f);
      const rad = r.from + (r.to - r.from) * eased;
      g.strokeStyle = `rgba(${r.color}, ${(1 - f) * 0.6})`;
      g.lineWidth = r.width * (1 - f * 0.5);
      g.beginPath();
      g.arc(r.x, r.y, rad, 0, TAU);
      g.stroke();
    }

    // Particles.
    for (const p of this.particles) {
      const f = Math.max(0, p.life / p.maxLife);
      g.globalAlpha = f;
      g.fillStyle = p.color;
      g.beginPath();
      g.arc(p.x, p.y, p.size * (0.4 + 0.6 * f), 0, TAU);
      g.fill();
    }
    g.restore();

    // Floating score popups.
    for (const p of this.popups) {
      const f = p.age / p.life;
      const a = f < 0.15 ? f / 0.15 : 1 - (f - 0.15) / 0.85;
      g.save();
      g.globalAlpha = Math.max(0, a);
      g.font = `800 ${p.size}px ui-rounded, "Segoe UI", system-ui, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineJoin = 'round';
      g.lineWidth = Math.max(2, p.size * 0.16);
      g.strokeStyle = 'rgba(5, 8, 23, 0.8)';
      g.strokeText(p.text, p.x, p.y);
      g.fillStyle = p.color;
      g.fillText(p.text, p.x, p.y);
      g.restore();
    }
  }
}

/* ------------------------------------------------------------------ */
/* Small local helpers                                                 */
/* ------------------------------------------------------------------ */

function angularDistance(a: number, b: number): number {
  let d = Math.abs(a - b) % TAU;
  if (d > Math.PI) d = TAU - d;
  return d;
}
