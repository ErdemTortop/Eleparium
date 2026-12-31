import { defineConfig } from 'vite';
export default defineConfig({
  base: './', // works both inside the desktop app and on GitHub Pages
  clearScreen: false,
  server: { port: 5188, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
