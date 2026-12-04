import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  optimizeDeps: { exclude: ['sqlocal'] },
  server: { fs: { allow: [fileURLToPath(new URL('../../', import.meta.url))] }, headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' } }
});
