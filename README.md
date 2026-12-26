# Orbit Tap — Endless Arcade

Game arcade hyper-casual **satu tap tanpa akhir**: orb kamu mengorbit inti, tap untuk berbalik arah, hindari dart merah yang masuk dari tepi, kumpulkan bintang emas, dan bertahan selama mungkin. Semakin lama bertahan, semakin cepat dan rumit serangannya.

Dibangun dengan **TypeScript + Canvas 2D murni** (tanpa engine, tanpa aset eksternal) dan di-bundle dengan **Vite**, jadi ringan (~28 kB JS + ~10 kB CSS, gzip lebih kecil lagi) dan siap dimainkan di ponsel maupun desktop.

**Main sekarang:** https://nnwut.github.io/orbit-tap/

**Download:** [GitHub Releases](https://github.com/nnwut/orbit-tap/releases/latest)

| Berkas | Keterangan |
| --- | --- |
| [`orbit-tap-offline.html`](https://github.com/nnwut/orbit-tap/releases/latest/download/orbit-tap-offline.html) | Satu file HTML (~45 kB) dengan CSS, JS, dan ikon sudah tertanam. Unduh, klik dua kali, langsung main — tanpa internet dan tanpa server. |
| [`orbit-tap-web.zip`](https://github.com/nnwut/orbit-tap/releases/latest/download/orbit-tap-web.zip) | Bundel situs statis (`index.html`, aset, ikon). Ekstrak ke hosting apa pun atau unggah ke itch.io sebagai game HTML5. |
| [`orbit-tap.apk`](https://github.com/nnwut/orbit-tap/releases/latest/download/orbit-tap.apk) | Aplikasi Android (Capacitor WebView), ~2 MB, untuk Android 8.0+ (API 26). Unduh di ponsel, izinkan "instal dari sumber tidak dikenal", lalu pasang. Ditandatangani dengan release key. |

<p align="center">
  <img src="docs/screenshots/menu.png" width="220" alt="Menu utama" />
  <img src="docs/screenshots/gameplay.png" width="220" alt="Permainan berjalan" />
  <img src="docs/screenshots/gameover.png" width="220" alt="Layar skor akhir" />
</p>

![Tampilan desktop](docs/screenshots/desktop.png)

<p align="center">
  <img src="docs/screenshots/android.png" width="560" alt="Orbit Tap berjalan sebagai aplikasi Android" />
</p>

## Fitur

- **Endless tanpa akhir** — tidak ada level terakhir; permainan berlanjut sampai kamu menabrak.
- **Kesulitan naik seiring waktu** — 11 tingkat (tiap 15 detik) yang menaikkan kecepatan dart, mempercepat gelombang, dan mempercepat kemunculan bintang. Kurva dibatasi (asimtotik) supaya tetap sulit tapi selalu bisa dilewati.
- **7 pola serangan** yang terbuka bertahap: `single`, `double`, `triple`, `curve`, `aimed`, `wall`, `spiral` (mulai 0 / 12 / 28 / 46 / 64 / 84 / 105 detik).
- **Sistem skor dengan multiplier** — poin bertahan hidup dan bintang dikali multiplier tingkat (×1.0 sampai ×3.5).
- **Pembukaan yang adil** — 10 detik pertama dart `single` diarahkan ke sisi yang mudah dihindari dengan kecepatan awal rendah.
- **Rekor tersimpan otomatis** di `localStorage`, lengkap dengan layar skor akhir (skor, waktu, bintang, rekor) dan tombol bagikan hasil.
- **Kontrol sentuh & keyboard**, jeda, dan tombol mute yang tersimpan.
- **Tampilan responsif** — potret, lanskap, dan desktop; menghormati `prefers-reduced-motion`.
- **PWA-ready** — manifest, ikon, dan `favicon` sudah disertakan sehingga bisa dipasang ke home screen.

## Kontrol

| Aksi | Sentuh / Mouse | Keyboard |
| --- | --- | --- |
| Mulai / main lagi | Tombol di layar | `Space` / `Enter` |
| Berbalik arah | Tap / klik arena | `Space`, panah, atau `WASD` |
| Jeda / lanjut | Tombol jeda | `P` / `Esc` |
| Mute / nyalakan suara | Tombol speaker | `M` |

## Skor & kesulitan

Semua kurva ada di [`src/difficulty.ts`](src/difficulty.ts) sebagai fungsi murni dari waktu bertahan `t` (detik), sehingga mudah diuji dan dipakai ulang.

| Tingkat | Waktu bertahan | Multiplier | Poin/detik | Bintang | Kecepatan dart | Jarak gelombang |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 0–14 dtk | ×1.0 | 10 | 20 | 0.90 R/s | 1.19 dtk |
| 2 | 15–29 dtk | ×1.25 | 12.5 | 25 | 1.07 R/s | 0.97 dtk |
| 3 | 30–44 dtk | ×1.5 | 15 | 30 | 1.21 R/s | 0.81 dtk |
| 4 | 45–59 dtk | ×1.75 | 17.5 | 35 | 1.33 R/s | 0.69 dtk |
| 5 | 60–74 dtk | ×2.0 | 20 | 40 | 1.42 R/s | 0.60 dtk |
| 6 | 75–89 dtk | ×2.25 | 22.5 | 45 | 1.50 R/s | 0.53 dtk |
| 7 | 90–104 dtk | ×2.5 | 25 | 50 | 1.56 R/s | 0.48 dtk |
| 8 | 105–119 dtk | ×2.75 | 27.5 | 55 | 1.62 R/s | 0.44 dtk |
| 9 | 120–134 dtk | ×3.0 | 30 | 60 | 1.66 R/s | 0.42 dtk |
| 10 | 135–149 dtk | ×3.25 | 32.5 | 65 | 1.69 R/s | 0.40 dtk |
| 11 | ≥150 dtk | ×3.5 | 35 | 70 | 1.72 R/s | 0.38 dtk |

- **Skor** = poin bertahan hidup (terus bertambah tiap detik) + poin bintang yang dikumpulkan.
- **Bintang** muncul tiap 2.7 → 1.4 detik (batas bawah tercapai sekitar 217 detik) dan hanya bertahan 4.2 detik di cincin orbit.
- **Kecepatan dart** (0.90 → 1.85 R/s) dan **jarak gelombang** (1.19 → 0.34 dtk) memakai kurva eksponensial sehingga meningkat cepat di awal lalu melandai (tidak pernah mustahil).
- Setelah tingkat 11 (150 detik), multiplier tetap ×3.5, tetapi kecepatan dan kerapatan serangan terus mendekati batas atasnya.

## Menjalankan secara lokal

Butuh Node.js 22+ (dikembangkan dengan Node 26).

```bash
npm install       # pasang dependensi
npm run dev       # server pengembangan di http://localhost:5173
npm test          # 12 unit test kurva skor & kesulitan
npm run build         # typecheck + build produksi ke dist/
npm run release:build # build + paketkan ke release/ (HTML offline & zip web)
npm run android:sync  # build + salin aset web ke proyek Android (npx cap sync android)
npm run android:apk   # build APK release ke android/app/build/outputs/apk/release/
npm run preview       # pratinjau hasil build
npm run typecheck     # cek tipe saja
```

Build memakai `base: './'` di [`vite.config.ts`](vite.config.ts), jadi folder `dist/` bisa langsung di-host di subpath mana pun (GitHub Pages, itch.io, atau dibungkus Capacitor).

## Deployment

- **GitHub Pages** — workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) berjalan otomatis setiap push ke `main`: install → unit test → build → deploy ke Pages.
- **GitHub Releases** — workflow [`.github/workflows/release.yml`](.github/workflows/release.yml) berjalan setiap tag `v*` di-push: test → build web → build APK Android (Capacitor + Gradle) → publikasi rilis dengan aset `orbit-tap-offline.html`, `orbit-tap-web.zip`, dan `orbit-tap.apk`. Rilis baru cukup dengan `npm version patch && git push --follow-tags`.
- **itch.io** — unggah `release/orbit-tap-web.zip` (atau isi folder `dist/`) sebagai game HTML5.

## Android (APK)

APK dibangun dengan [Capacitor](https://capacitorjs.com/) yang membungkus `dist/` dalam WebView native. Proyek native ada di [`android/`](android/), konfigurasi di [`capacitor.config.ts`](capacitor.config.ts).

| | |
| --- | --- |
| App ID | `io.github.nnwut.orbitap` |
| Nama aplikasi | Orbit Tap |
| Versi | mengikuti tag rilis (`v0.1.0` → `versionName 0.1.0`, `versionCode 100`) |
| Min / target SDK | 26 (Android 8.0) / 37 |
| Ikon & splash | kustom, digenerate ulang oleh `python3 scripts/android-assets.py` |

### Build lokal

Butuh JDK 21+ dan Android SDK (platform `android-37.0`, build-tools `37.0.0`, platform-tools).

```bash
export ANDROID_HOME="$HOME/.local/share/android-sdk"   # sesuaikan dengan lokasi SDK kamu
npm run android:apk
# hasil: android/app/build/outputs/apk/release/app-release.apk
```

Tanpa environment variable signing, perintah di atas menghasilkan APK release **unsigned** (atau pakai `cd android && ./gradlew assembleDebug` untuk APK debug yang langsung bisa dipasang).

### Signing

Build release yang ditandatangani membaca empat environment variable (tidak pernah di-commit):

| Variable | Isi |
| --- | --- |
| `ORBIT_TAP_KEYSTORE` | path file keystore `.jks` |
| `ORBIT_TAP_KEYSTORE_PASSWORD` | password keystore |
| `ORBIT_TAP_KEY_ALIAS` | alias key (`orbit-tap`) |
| `ORBIT_TAP_KEY_PASSWORD` | password key |

Workflow rilis memakai GitHub Secrets `ANDROID_KEYSTORE_BASE64` (keystore di-base64), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, dan `ANDROID_KEY_PASSWORD`. Jika secret tidak tersedia, workflow otomatis jatuh ke APK debug-signed supaya rilis tetap jalan.

> Simpan keystore dan password-nya di tempat aman. Untuk update lewat Play Store atau update langsung tanpa uninstall, APK berikutnya harus ditandatangani dengan key yang sama.

## Struktur proyek

```
.
├── index.html                  # Markup HUD, overlay menu/jeda/skor akhir, ikon SVG
├── public/                     # favicon, manifest PWA, ikon 192/512
├── src/
│   ├── main.ts                 # UI, event listener, loop requestAnimationFrame
│   ├── game.ts                 # State game (menu/playing/paused/dying/gameover) & render Canvas
│   ├── difficulty.ts           # Kurva skor, multiplier, kecepatan, jarak gelombang
│   ├── waves.ts                # 7 pola serangan & pemilih gelombang berbobot
│   ├── audio.ts                # Efek suara Web Audio (tanpa file audio)
│   ├── storage.ts              # Rekor & preferensi mute di localStorage
│   └── style.css               # Tampilan responsif & reduced motion
├── scripts/
│   ├── package-release.mjs     # Bikin HTML offline satu file & zip web di release/
│   └── android-assets.py       # Generate ikon launcher & splash Android
├── tests/
│   └── difficulty.test.ts      # Unit test kurva skor & kesulitan
├── capacitor.config.ts         # Konfigurasi Capacitor (appId, appName, webDir)
├── android/                    # Proyek Android native (Capacitor + Gradle)
├── docs/screenshots/           # Tangkapan layar untuk README
└── .github/workflows/
    ├── deploy.yml              # Test + build + deploy GitHub Pages (push ke main)
    └── release.yml             # Publikasi GitHub Release: HTML offline, zip web, APK (tag v*)
```

## Roadmap

- [x] **M1 — Game inti**: endless, kurva kesulitan, skor, 7 pola serangan, audio, rekor.
- [x] **M2 — Web siap publikasi**: build Vite, PWA manifest, GitHub Pages, unit test.
- [ ] **M3 — SDK portal game**: integrasi SDK portal (mis. CrazyGames / Poki) — iklan rewarded & interstitial, leaderboard, cloud save.
- [x] **M4a — Android wrapper**: Capacitor, ikon & splash kustom, signing release, build APK otomatis di GitHub Releases (diuji di Android 13 / Waydroid; target SDK 37).
- [ ] **M4b — Monetisasi & Play Store**: AdMob (banner & rewarded/interstitial), build AAB, publikasi Play Store.

## Lisensi

[MIT](LICENSE) © 2026 nnwut

---

### English summary

**Orbit Tap** is an endless one-tap arcade game: your orb orbits a core, tap to reverse direction, dodge incoming red darts, grab stars, and survive as long as you can. Difficulty scales with survival time across 11 levels (new hazard patterns unlock as you last longer), while score comes from survival time and stars multiplied by the tier multiplier (×1.0 up to ×3.5). Built with TypeScript + Canvas 2D and Vite, no game engine or external assets.

Play: https://nnwut.github.io/orbit-tap/ — Download: [Releases](https://github.com/nnwut/orbit-tap/releases/latest) (`orbit-tap-offline.html` is a single-file offline build; `orbit-tap-web.zip` is the static web bundle; `orbit-tap.apk` is the Android app built with Capacitor). For local development: `npm install && npm run dev`, `npm test` for unit tests, `npm run build` for production, `npm run release:build` to package web release assets, `npm run android:apk` to build a signed release APK.
