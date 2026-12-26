import { defineConfig } from 'vite';

// Relative base so the same build works on GitHub Pages project sites,
// itch.io HTML5 uploads, and inside the Capacitor Android wrapper.
export default defineConfig({
  base: './',
  build: {
    target: 'es2020',
    outDir: 'dist',
    assetsDir: 'assets',
  },
});
