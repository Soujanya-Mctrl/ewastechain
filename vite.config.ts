import { defineConfig, loadEnv, type Plugin } from 'vite';
import {
  createFaucetMiddleware,
  createOperatorMiddleware,
  createVideosMiddleware,
  createVotesMiddleware,
} from './server/faucet.mjs';

function readOnlyBackendPlugin(env: Record<string, string>): Plugin {
  const faucetMiddleware = createFaucetMiddleware(env, process.cwd());
  const operatorMiddleware = createOperatorMiddleware(env, process.cwd());
  const votesMiddleware = createVotesMiddleware(env, process.cwd());
  const videosMiddleware = createVideosMiddleware(env, process.cwd());
  const healthMiddleware = (_req: unknown, res: { statusCode: number; setHeader(name: string, value: string): void; end(body: string): void }) => {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ ok: true, service: 'ewastechain-backend', network: 'base-sepolia' }));
  };
  return {
    name: 'ewastechain-readonly-backend',
    configureServer(server) {
      server.middlewares.use('/api/faucet', faucetMiddleware);
      server.middlewares.use('/api/role-action', operatorMiddleware);
      server.middlewares.use('/api/votes', votesMiddleware);
      server.middlewares.use('/api/videos', videosMiddleware);
      server.middlewares.use('/api/health', healthMiddleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/faucet', faucetMiddleware);
      server.middlewares.use('/api/role-action', operatorMiddleware);
      server.middlewares.use('/api/votes', votesMiddleware);
      server.middlewares.use('/api/videos', videosMiddleware);
      server.middlewares.use('/api/health', healthMiddleware);
    },
  };
}

/**
 * The local API exposes aggregate vote reads only. Faucet funding, operator signing,
 * vote changes, and all video access return 403 until authenticated ownership exists.
 */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [readOnlyBackendPlugin(env)],
    server: {
      fs: {
        deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.burners/**'],
      },
    },
    build: {
      chunkSizeWarningLimit: 5000,
    },
  };
});
