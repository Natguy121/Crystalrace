import { defineConfig } from 'vite';

// The source page is game.html. `npm run build` also copies the built game to
// index.html and assets/ at the repository root, so GitHub Pages (serving the
// branch root) runs the built game rather than the raw source.
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2500,
    assetsInlineLimit: 0,
    rollupOptions: { input: 'game.html' },
  },
  server: { host: true, open: '/game.html' },
});
