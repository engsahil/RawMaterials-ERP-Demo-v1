import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
function offlineShell() {
  return {
    name: 'servixa-offline-shell',
    apply: 'build',
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: {
            'http-equiv': 'Content-Security-Policy',
            content:
              "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'none'; worker-src 'self'; manifest-src 'self'; object-src 'none'; form-action 'none'; base-uri 'self'",
          },
          injectTo: 'head-prepend',
        },
      ];
    },
    closeBundle() {
      const root = 'dist',
        files = readdirSync(root, { recursive: true, withFileTypes: true })
          .filter((f) => f.isFile())
          .map((f) => join(f.parentPath || f.path, f.name).slice(root.length + 1))
          .filter((f) => f !== 'sw.js');
      const hash = createHash('sha256');
      files.sort().forEach((f) => hash.update(readFileSync(join(root, f))));
      const worker = readFileSync('src/pwa/worker.js', 'utf8');
      hash.update(worker);
      const release = '1.1.0-' + hash.digest('hex').slice(0, 12);
      const sw =
        `const RELEASE = ${JSON.stringify(release)};\nconst SHELL_FILES = ${JSON.stringify(files)};\n` +
        worker;
      writeFileSync(join(root, 'sw.js'), sw);
    },
  };
}
export default defineConfig({
  base: './',
  plugins: [react(), offlineShell()],
  server: { host: '0.0.0.0', allowedHosts: true },
  preview: { host: '0.0.0.0', allowedHosts: true },
  build: { target: 'es2022', assetsInlineLimit: 0, sourcemap: false },
  worker: { format: 'es' },
});
