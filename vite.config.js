import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { copyFileSync } from 'node:fs';
import { join } from 'node:path';
import heartbeat from './api/heartbeat.js';
/**
 * Production CSP and the retired-worker file. The only network connection the application may make is
 * the heartbeat: to its own origin, plus the origin of VITE_HEARTBEAT_URL when an independent
 * control-plane endpoint is configured (see docs/ONLINE_ONLY.md).
 */
function onlineShell(env) {
  let connect = "'self'";
  if (/^https?:\/\//i.test(env.VITE_HEARTBEAT_URL || ''))
    connect += ' ' + new URL(env.VITE_HEARTBEAT_URL).origin;
  let outDir = 'dist';
  return {
    name: 'servixa-online-shell',
    apply: 'build',
    configResolved: (config) => (outDir = config.build.outDir),
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: {
            'http-equiv': 'Content-Security-Policy',
            content: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src ${connect}; worker-src 'self'; manifest-src 'self'; object-src 'none'; form-action 'none'; base-uri 'self'`,
          },
          injectTo: 'head-prepend',
        },
      ];
    },
    // ./sw.js stays published as a self-removing worker so older offline installations are cleaned up.
    closeBundle() {
      copyFileSync('src/pwa/worker.js', join(outDir, 'sw.js'));
    },
  };
}
/** Serves the same heartbeat handler in `vite` and `vite preview` that Vercel serves from api/. */
function localHeartbeat() {
  const mount = (server) => server.middlewares.use('/api/heartbeat', heartbeat);
  return { name: 'servixa-local-heartbeat', configureServer: mount, configurePreview: mount };
}
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react(), onlineShell(loadEnv(mode, process.cwd(), 'VITE_')), localHeartbeat()],
  server: { host: '0.0.0.0', allowedHosts: true },
  preview: { host: '0.0.0.0', allowedHosts: true },
  build: { target: 'es2022', assetsInlineLimit: 0, sourcemap: false },
  worker: { format: 'es' },
}));
