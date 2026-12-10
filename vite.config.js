import { defineConfig } from 'vite';
import { devPerfLogPlugin } from './tools/viteDevPerfPlugin.js';

export default defineConfig({
  plugins: [devPerfLogPlugin()],
  server: {
    port: 3000,
    open: true,
    host: true
  },
  build: {
    target: 'esnext',
    outDir: 'dist'
  }
});
