import './style.css';
import { Game } from './game.ts';
import type { GameResult, GameState } from './game.ts';
import { Sfx } from './audio.ts';
import { loadBest, loadMuted, saveMuted } from './storage.ts';
import { formatScore, formatTime, multiplierAt } from './difficulty.ts';

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Elemen #${id} tidak ditemukan`);
  return node as T;
}

const app = el<HTMLDivElement>('app');
const canvas = el<HTMLCanvasElement>('game');
const hudScore = el<HTMLSpanElement>('hud-score');
const hudTime = el<HTMLSpanElement>('hud-time');
const hudMult = el<HTMLSpanElement>('hud-mult');
const btnPause = el<HTMLButtonElement>('btn-pause');
const btnMute = el<HTMLButtonElement>('btn-mute');
const btnMuteMenu = el<HTMLButtonElement>('btn-mute-menu');
const toast = el<HTMLDivElement>('toast');
const hint = el<HTMLDivElement>('hint');

const overlayMenu = el<HTMLElement>('overlay-menu');
const overlayPause = el<HTMLElement>('overlay-pause');
const overlayOver = el<HTMLElement>('overlay-over');

const menuBest = el<HTMLDivElement>('menu-best');
const menuBestValue = el<HTMLElement>('menu-best-value');
const btnStart = el<HTMLButtonElement>('btn-start');

const pauseScore = el<HTMLElement>('pause-score');
const btnResume = el<HTMLButtonElement>('btn-resume');
const btnRestartPause = el<HTMLButtonElement>('btn-restart-pause');
const btnMenuPause = el<HTMLButtonElement>('btn-menu-pause');

const cardOver = el<HTMLDivElement>('card-over');
const overKicker = el<HTMLParagraphElement>('over-kicker');
const overTitle = el<HTMLHeadingElement>('over-title');
const overScore = el<HTMLDivElement>('over-score');
const overSub = el<HTMLParagraphElement>('over-sub');
const overTime = el<HTMLElement>('over-time');
const overStars = el<HTMLElement>('over-stars');
const overBest = el<HTMLElement>('over-best');
const btnAgain = el<HTMLButtonElement>('btn-again');
const btnMenuOver = el<HTMLButtonElement>('btn-menu-over');
const btnShare = el<HTMLButtonElement>('btn-share');

const sfx = new Sfx();
sfx.setMuted(loadMuted());

let lastScore = -1;
let lastTime = -1;
let lastMultShown = -1;
let lastResult: GameResult | null = null;
let prevState: GameState = 'menu';
let flippedThisRun = false;
let toastTimer = 0;

const game = new Game(canvas, {
  sfx,
  reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  hooks: {
    onStateChange: applyState,
    onGameOver: showGameOver,
    onTierUp: (tier, mult) => {
      showToast(`Level ${tier + 1} · ${fmtMult(mult)}`);
    },
    onFirstFlip: () => {
      flippedThisRun = true;
      hint.classList.remove('show');
    },
  },
});

/* ------------------------------ Helpers ---------------------------- */

function fmtMult(mult: number): string {
  const s = (Math.round(mult * 100) / 100).toFixed(2).replace(/0+$/, '');
  return `×${s.endsWith('.') ? `${s}0` : s}`;
}

function refreshMenuBest(): void {
  const best = loadBest();
  menuBest.hidden = best.score <= 0;
  menuBestValue.textContent = formatScore(best.score);
}

function updateMuteButtons(): void {
  const muted = sfx.isMuted;
  const label = muted ? 'Nyalakan suara' : 'Matikan suara';
  for (const btn of [btnMute, btnMuteMenu]) {
    btn.querySelector('.ico-sound-on')?.toggleAttribute('hidden', muted);
    btn.querySelector('.ico-sound-off')?.toggleAttribute('hidden', !muted);
    btn.setAttribute('aria-label', label);
    btn.setAttribute('aria-pressed', String(muted));
    btn.title = `${label} (M)`;
  }
}

function setMuted(muted: boolean): void {
  sfx.setMuted(muted);
  saveMuted(muted);
  updateMuteButtons();
  if (!muted) {
    sfx.unlock();
    sfx.ui();
  }
}

function showToast(text: string, ms = 1500): void {
  toast.textContent = text;
  toast.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove('show'), ms);
}

/* --------------------------- State / screens ----------------------- */

function applyState(state: GameState): void {
  const wasPaused = prevState === 'paused';
  prevState = state;

  app.dataset.state = state;
  overlayMenu.hidden = state !== 'menu';
  overlayPause.hidden = state !== 'paused';
  overlayOver.hidden = state !== 'gameover';
  hint.classList.remove('show');

  // Never leave keyboard focus on a button that just hid with its overlay.
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body) active.blur();

  if (state === 'menu') {
    refreshMenuBest();
  } else if (state === 'paused') {
    pauseScore.textContent = formatScore(game.score);
  } else if (state === 'playing') {
    if (!wasPaused) {
      lastScore = -1;
      lastTime = -1;
      lastMultShown = -1;
      flippedThisRun = false;
    }
    if (loadBest().score === 0 && !flippedThisRun) hint.classList.add('show');
  }
}

function showGameOver(result: GameResult): void {
  lastResult = result;
  cardOver.classList.toggle('is-best', result.isBest);
  overKicker.textContent = result.isBest ? 'Rekor Baru!' : 'Game Over';
  overTitle.textContent = result.isBest ? 'Skor Terbaikmu' : 'Skor Akhir';
  overScore.textContent = formatScore(result.score);
  overSub.textContent = `Level ${Math.min(10, result.tier) + 1} · pengali ${fmtMult(multiplierAt(result.time))}`;
  overTime.textContent = formatTime(result.time);
  overStars.textContent = String(result.stars);
  overBest.textContent = formatScore(result.best);
}

function startGame(): void {
  sfx.unlock();
  sfx.start();
  game.start();
}

async function shareResult(): Promise<void> {
  if (!lastResult) return;
  const text = `Aku bertahan ${formatTime(lastResult.time)} dan dapat skor ${formatScore(lastResult.score)} di Orbit Tap! Bisa ngalahin?`;
  const url = `${location.origin}${location.pathname}`;

  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: 'Orbit Tap', text, url });
    } catch {
      /* dibatalkan pengguna */
    }
    return;
  }

  const payload = `${text} ${url}`;
  try {
    await navigator.clipboard.writeText(payload);
    showToast('Skor disalin! Tempel ke temanmu.');
    return;
  } catch {
    /* coba cara lama */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = payload;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    showToast(ok ? 'Skor disalin! Tempel ke temanmu.' : 'Tidak bisa menyalin otomatis.');
  } catch {
    showToast('Tidak bisa membagikan skor.');
  }
}

/* -------------------------------- HUD ------------------------------ */

function updateHud(): void {
  if (game.state !== 'playing' && game.state !== 'dying') return;

  if (game.score !== lastScore) {
    lastScore = game.score;
    hudScore.textContent = formatScore(game.score);
  }
  const whole = Math.floor(game.time);
  if (whole !== lastTime) {
    lastTime = whole;
    hudTime.textContent = formatTime(game.time);
  }
  if (game.mult !== lastMultShown) {
    lastMultShown = game.mult;
    hudMult.textContent = `Level ${game.tier + 1} · ${fmtMult(game.mult)}`;
    hudMult.classList.remove('bump');
    void hudMult.offsetWidth;
    hudMult.classList.add('bump');
  }
}

/* ------------------------------ Input ------------------------------ */

const FLIP_KEYS = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD']);

canvas.addEventListener('pointerdown', (e) => {
  if (game.state !== 'playing') return;
  e.preventDefault();
  sfx.unlock();
  game.flip();
});

overlayMenu.addEventListener('click', (e) => {
  // composedPath() still contains the button even if the click handler
  // re-rendered the button's children during this same event.
  if (e.composedPath().some((node) => node instanceof HTMLButtonElement)) return;
  startGame();
});

btnStart.addEventListener('click', startGame);
btnAgain.addEventListener('click', startGame);
btnRestartPause.addEventListener('click', startGame);
btnResume.addEventListener('click', () => {
  sfx.unlock();
  game.resume();
});
btnMenuPause.addEventListener('click', () => game.toMenu());
btnMenuOver.addEventListener('click', () => {
  sfx.ui();
  game.toMenu();
});
btnPause.addEventListener('click', () => {
  sfx.unlock();
  game.pause();
});
btnMute.addEventListener('click', () => setMuted(!sfx.isMuted));
btnMuteMenu.addEventListener('click', () => setMuted(!sfx.isMuted));
btnShare.addEventListener('click', () => {
  void shareResult();
});

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const code = e.code;

  if (code === 'KeyM') {
    setMuted(!sfx.isMuted);
    return;
  }

  const onButton = document.activeElement instanceof HTMLButtonElement;

  if (game.state === 'playing') {
    if (FLIP_KEYS.has(code)) {
      if (onButton && (code === 'Space' || code === 'Enter')) return;
      e.preventDefault();
      sfx.unlock();
      game.flip();
    } else if (code === 'KeyP' || code === 'Escape') {
      e.preventDefault();
      game.pause();
    }
  } else if (game.state === 'menu' || game.state === 'gameover') {
    if ((code === 'Space' || code === 'Enter') && !onButton) {
      e.preventDefault();
      startGame();
    }
  } else if (game.state === 'paused') {
    if (code === 'Space' || code === 'Enter' || code === 'KeyP' || code === 'Escape') {
      e.preventDefault();
      game.resume();
    }
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.state === 'playing') game.pause();
});

/* ----------------------------- Resize ------------------------------ */

let lastW = 0;
let lastH = 0;
let lastDpr = 0;

function resize(): void {
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(1, Math.round(rect.width || window.innerWidth));
  const h = Math.max(1, Math.round(rect.height || window.innerHeight));
  const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
  if (w === lastW && h === lastH && dpr === lastDpr) return;
  lastW = w;
  lastH = h;
  lastDpr = dpr;
  game.resize(w, h, dpr);
  lastScore = -1;
  lastTime = -1;
}

window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => window.setTimeout(resize, 120));
if ('ResizeObserver' in window) {
  new ResizeObserver(resize).observe(canvas);
}

/* ------------------------------ Loop ------------------------------- */

let lastFrame = performance.now();

function frame(now: number): void {
  const dt = (now - lastFrame) / 1000;
  lastFrame = now;
  game.update(dt);
  game.render();
  updateHud();
  requestAnimationFrame(frame);
}

updateMuteButtons();
applyState('menu');
resize();
requestAnimationFrame(frame);

// Development-only handle for automated smoke tests.
if (import.meta.env.DEV) {
  (window as unknown as { __orbitTap?: Game }).__orbitTap = game;
}
