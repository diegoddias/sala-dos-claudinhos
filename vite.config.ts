import { defineConfig, type Plugin } from 'vite';
import { ensureToken } from './server/token.ts';

const PORT = process.env.SALA_PORT || 4777;
const API = `http://127.0.0.1:${PORT}`;

/** Em desenvolvimento o Vite serve a página: injeta o mesmo token que o servidor injetaria. */
function devToken(): Plugin {
  return {
    name: 'sala-token-dev',
    apply: 'serve',
    transformIndexHtml: (html) => html.replace('__SALA_TOKEN__', ensureToken()),
  };
}

export default defineConfig({
  root: 'web',
  plugins: [devToken()],
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022' },
  server: {
    host: '127.0.0.1',
    port: 5177,
    strictPort: true,
    proxy: {
      '/api': {
        target: API,
        changeOrigin: true,
        // o servidor só aceita a própria origem; no dev a página vem de :5177
        configure: (proxy: { on: (ev: 'proxyReq', fn: (req: import('node:http').ClientRequest) => void) => void }) => {
          proxy.on('proxyReq', (req) => {
            if (req.getHeader('origin')) req.setHeader('origin', API);
            if (req.getHeader('referer')) req.setHeader('referer', `${API}/`);
          });
        },
      },
    },
  },
  test: { root: '.', include: ['test/**/*.test.ts'] },
} as never);
