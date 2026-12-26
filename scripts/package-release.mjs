#!/usr/bin/env node
/**
 * Packages the production build (`dist/`) into downloadable release assets:
 *
 *   release/orbit-tap-offline.html  single-file build, double-click to play offline
 *   release/orbit-tap-web.zip       static site bundle (itch.io / any web host)
 *
 * Run with `npm run release:build` (builds first, then packages).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const out = path.join(root, 'release');

if (!fs.existsSync(path.join(dist, 'index.html'))) {
  console.error('dist/index.html not found — run `npm run build` first.');
  process.exit(1);
}

fs.mkdirSync(out, { recursive: true });

/* ---------------------- 1. Single-file offline HTML ---------------------- */

let html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const readAsset = (rel) => fs.readFileSync(path.join(dist, rel.replace(/^\.\//, '')), 'utf8');

// Inline the stylesheet.
html = html.replace(
  /<link\s+rel="stylesheet"[^>]*href="\.\/([^"]+)"[^>]*>/g,
  (_m, href) => `<style>\n${readAsset(href)}\n</style>`,
);

// Inline the module bundle.
html = html.replace(
  /<script\s+type="module"[^>]*src="\.\/([^"]+)"[^>]*><\/script>/g,
  (_m, src) => `<script type="module">\n${readAsset(src).replace(/<\/script/gi, '<\\/script')}\n</script>`,
);

// Inline the favicon so the single file has no external requests.
const faviconPath = path.join(dist, 'favicon.svg');
if (fs.existsSync(faviconPath)) {
  const favicon = fs.readFileSync(faviconPath).toString('base64');
  html = html.replace(
    /<link\s+rel="icon"[^>]*>/,
    `<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,${favicon}" />`,
  );
}

// These reference sibling files that don't exist next to a standalone HTML file.
html = html
  .replace(/\s*<link\s+rel="manifest"[^>]*>/g, '')
  .replace(/\s*<link\s+rel="apple-touch-icon"[^>]*>/g, '');

const offlinePath = path.join(out, 'orbit-tap-offline.html');
fs.writeFileSync(offlinePath, html);
console.log(`wrote ${path.relative(root, offlinePath)} (${(fs.statSync(offlinePath).size / 1024).toFixed(1)} kB)`);

/* --------------------------- 2. Web zip bundle --------------------------- */

const zipPath = path.join(out, 'orbit-tap-web.zip');
fs.rmSync(zipPath, { force: true });
execFileSync('zip', ['-r', '-q', '-9', zipPath, '.'], { cwd: dist });
console.log(`wrote ${path.relative(root, zipPath)} (${(fs.statSync(zipPath).size / 1024).toFixed(1)} kB)`);
