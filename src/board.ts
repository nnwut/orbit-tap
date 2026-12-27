/**
 * Leaderboard overlay controller: tabs (Lokal | Global), period filter
 * (Semua waktu | Minggu ini), loading/empty/offline states and own-rank footer.
 * Uses DOM APIs + textContent everywhere so player names are never treated as HTML.
 */
import { formatScore, formatTime } from './difficulty.ts';
import {
  boardErrorCode,
  flushPendingRun,
  formatBoardDate,
  getLocalScores,
  getPendingRun,
  isGlobalEnabled,
  loadLeaderboard,
  type BoardData,
  type BoardPeriod,
  type LocalScore,
} from './leaderboard.ts';

export interface BoardOpenOptions {
  tab?: 'local' | 'global';
  highlightLocalId?: string;
}

export interface BoardUI {
  open(options?: BoardOpenOptions): void;
  close(): void;
  isOpen(): boolean;
}

export interface BoardHooks {
  onOpen?: () => void;
  onClose?: () => void;
  playUi?: () => void;
}

function byId<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Elemen #${id} tidak ditemukan`);
  return node as T;
}

export function createBoardUI(hooks: BoardHooks = {}): BoardUI {
  const overlay = byId<HTMLElement>('overlay-board');
  const btnClose = byId<HTMLButtonElement>('btn-board-close');
  const tabLocal = byId<HTMLButtonElement>('tab-local');
  const tabGlobal = byId<HTMLButtonElement>('tab-global');
  const filters = byId<HTMLDivElement>('board-filters');
  const panel = byId<HTMLDivElement>('board-panel');
  const stateEl = byId<HTMLParagraphElement>('board-state');
  const listEl = byId<HTMLOListElement>('board-list');
  const retryBtn = byId<HTMLButtonElement>('btn-board-retry');
  const noteEl = byId<HTMLParagraphElement>('board-note');
  const meEl = byId<HTMLDivElement>('board-me');
  const periodBtns = Array.from(filters.querySelectorAll<HTMLButtonElement>('[data-period]'));

  let open = false;
  let activeTab: 'local' | 'global' = 'local';
  let period: BoardPeriod = 'all';
  let highlightLocalId: string | null = null;
  let requestSeq = 0;
  let lastFocus: HTMLElement | null = null;

  function setState(text: string | null, options: { retry?: boolean } = {}): void {
    if (text) {
      stateEl.textContent = text;
      stateEl.hidden = false;
    } else {
      stateEl.textContent = '';
      stateEl.hidden = true;
    }
    retryBtn.hidden = options.retry !== true;
    listEl.hidden = Boolean(text);
  }

  function setSelectedTab(tab: 'local' | 'global'): void {
    activeTab = tab;
    const isLocal = tab === 'local';
    tabLocal.classList.toggle('is-active', isLocal);
    tabGlobal.classList.toggle('is-active', !isLocal);
    tabLocal.setAttribute('aria-selected', String(isLocal));
    tabGlobal.setAttribute('aria-selected', String(!isLocal));
    panel.setAttribute('aria-labelledby', isLocal ? 'tab-local' : 'tab-global');
    filters.hidden = isLocal || !isGlobalEnabled();
  }

  function updatePeriodButtons(): void {
    for (const btn of periodBtns) {
      const on = btn.dataset.period === period;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    }
  }

  function createRow(opts: {
    rank: number;
    name: string;
    meta: string;
    score: number;
    isMe: boolean;
  }): HTMLLIElement {
    const li = document.createElement('li');
    li.className = 'board-row';
    if (opts.isMe) li.classList.add('is-me');
    if (opts.rank >= 1 && opts.rank <= 3) li.classList.add(`rank-${opts.rank}`);

    const rank = document.createElement('span');
    rank.className = 'board-rank';
    rank.textContent = String(opts.rank);

    const main = document.createElement('div');
    main.className = 'board-main';

    const name = document.createElement('span');
    name.className = 'board-name';
    name.textContent = opts.name;

    const meta = document.createElement('span');
    meta.className = 'board-meta';
    meta.textContent = opts.meta;
    main.append(name, meta);

    const score = document.createElement('strong');
    score.className = 'board-score';
    score.textContent = formatScore(opts.score);

    li.append(rank, main, score);
    return li;
  }

  function renderLocal(): void {
    requestSeq++;
    setState(null);
    meEl.hidden = true;
    meEl.textContent = '';

    const entries: LocalScore[] = getLocalScores();
    if (entries.length === 0) {
      listEl.replaceChildren();
      setState('Belum ada skor. Main dulu, yuk!');
      noteEl.textContent = 'Skor tersimpan di perangkat ini (10 teratas).';
      return;
    }

    const rows = entries.map((entry, index) =>
      createRow({
        rank: index + 1,
        name: entry.name,
        meta: `${formatTime(entry.time)} · ${entry.stars} bintang · ${formatBoardDate(entry.date)}`,
        score: entry.score,
        isMe: highlightLocalId !== null && entry.id === highlightLocalId,
      }),
    );
    listEl.replaceChildren(...rows);
    noteEl.textContent = 'Skor tersimpan di perangkat ini · 10 teratas.';
  }

  function renderGlobalData(data: BoardData): void {
    const rows = data.entries.map((entry) =>
      createRow({
        rank: entry.rank,
        name: entry.name,
        meta: `${formatTime(entry.time)} · ${entry.stars} bintang`,
        score: entry.score,
        isMe: entry.isMe,
      }),
    );
    listEl.replaceChildren(...rows);

    if (data.entries.length === 0) {
      setState('Belum ada skor global. Jadilah yang pertama!');
    } else {
      setState(null);
    }

    if (data.me) {
      meEl.hidden = false;
      meEl.textContent = `Peringkatmu #${data.me.rank} · ${formatScore(data.me.score)} poin`;
    } else if (data.entries.length > 0) {
      meEl.hidden = false;
      meEl.textContent = 'Kamu belum masuk papan global. Kirim skormu dari layar Game Over!';
    } else {
      meEl.hidden = true;
      meEl.textContent = '';
    }

    if (data.cached) {
      noteEl.textContent = 'Mode offline · menampilkan data tersimpan.';
    } else {
      const who = data.total === 1 ? '1 pemain' : `${data.total} pemain`;
      noteEl.textContent = `${who} · diperbarui otomatis.`;
    }
  }

  async function renderGlobal(): Promise<void> {
    const seq = ++requestSeq;
    meEl.hidden = true;
    meEl.textContent = '';
    noteEl.textContent = '';

    if (!isGlobalEnabled()) {
      listEl.replaceChildren();
      setState('Papan skor global belum tersedia di build ini.');
      return;
    }

    const cachedNow = getPendingRun() !== null;
    setState('Memuat papan skor…');
    try {
      const data = await loadLeaderboard(period);
      if (seq !== requestSeq || !open || activeTab !== 'global') return;
      renderGlobalData(data);
    } catch (err) {
      if (seq !== requestSeq || !open || activeTab !== 'global') return;
      const code = boardErrorCode(err);
      listEl.replaceChildren();
      if (code === 'unavailable') {
        setState('Papan skor global belum tersedia di build ini.');
      } else if (code === 'offline' || code === 'unknown') {
        setState('Tidak bisa terhubung ke papan skor global. Periksa koneksi internetmu.');
        noteEl.textContent = 'Skor lokal tetap bisa dimainkan dan dilihat di tab Lokal.';
        retryBtn.hidden = false;
      } else {
        setState('Gagal memuat papan skor. Coba lagi sebentar lagi.', { retry: true });
      }
    }

    // Retry a previously failed submission, then refresh once so the player sees it.
    if (cachedNow) {
      void flushPendingRun().then((outcome) => {
        if (!outcome?.ok) return;
        if (seq !== requestSeq || !open || activeTab !== 'global') return;
        void renderGlobal();
      });
    }
  }

  function showActiveTab(): void {
    updatePeriodButtons();
    setSelectedTab(activeTab);
    if (activeTab === 'local') renderLocal();
    else void renderGlobal();
  }

  btnClose.addEventListener('click', () => {
    hooks.playUi?.();
    close();
  });

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) {
      hooks.playUi?.();
      close();
    }
  });

  tabLocal.addEventListener('click', () => {
    hooks.playUi?.();
    if (activeTab === 'local') return;
    setSelectedTab('local');
    renderLocal();
  });

  tabGlobal.addEventListener('click', () => {
    hooks.playUi?.();
    if (activeTab === 'global') return;
    setSelectedTab('global');
    updatePeriodButtons();
    void renderGlobal();
  });

  for (const btn of periodBtns) {
    btn.addEventListener('click', () => {
      hooks.playUi?.();
      const next = btn.dataset.period === 'week' ? 'week' : 'all';
      if (next === period) return;
      period = next;
      updatePeriodButtons();
      if (activeTab === 'global') void renderGlobal();
    });
  }

  retryBtn.addEventListener('click', () => {
    hooks.playUi?.();
    if (activeTab === 'global') void renderGlobal();
  });

  // Keep keyboard focus inside the dialog while it is open.
  overlay.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const focusables = Array.from(
      overlay.querySelectorAll<HTMLElement>('button:not([disabled]):not([hidden])'),
    ).filter((el) => el.offsetParent !== null);
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  });

  function openBoard(options: BoardOpenOptions = {}): void {
    if (open) return;
    open = true;
    highlightLocalId = options.highlightLocalId ?? null;
    lastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    activeTab = options.tab ?? (isGlobalEnabled() ? 'global' : 'local');
    overlay.hidden = false;
    showActiveTab();
    hooks.onOpen?.();
    const focusTarget = activeTab === 'local' ? tabLocal : tabGlobal;
    focusTarget.focus({ preventScroll: true });
  }

  function close(): void {
    if (!open) return;
    open = false;
    requestSeq++;
    overlay.hidden = true;
    hooks.onClose?.();
    const target = lastFocus;
    lastFocus = null;
    if (target && target.isConnected) target.focus({ preventScroll: true });
  }

  return {
    open: openBoard,
    close,
    isOpen: () => open,
  };
}
