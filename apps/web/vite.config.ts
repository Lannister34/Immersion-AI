import { join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defaultClientConditions, defineConfig } from 'vite';

import { readDevServerConfig } from './dev-server/read-dev-server-config.js';
import { refuseCrossSiteEditorLaunch } from './dev-server/refuse-cross-site-editor-launch.js';
import { refuseForeignNetworkCallers } from './dev-server/refuse-foreign-network-callers.js';
import { requireWebLogin } from './dev-server/require-web-login.js';

const devServerConfig = readDevServerConfig();
const webRoot = fileURLToPath(new URL('.', import.meta.url));
const workspaceRoot = fileURLToPath(new URL('../..', import.meta.url));
const contractsSource = join(workspaceRoot, 'packages', 'contracts', 'src');

export default defineConfig({
  plugins: [
    requireWebLogin({ password: devServerConfig.password }),
    react(),
    tailwindcss(),
    refuseForeignNetworkCallers(),
    refuseCrossSiteEditorLaunch(),
  ],
  resolve: {
    conditions: ['source', ...defaultClientConditions],
    alias: {
      '@immersion/contracts': contractsSource,
    },
  },
  server: {
    host: devServerConfig.host,
    port: devServerConfig.port,
    strictPort: true,
    cors: false,
    fs: {
      allow: [webRoot, contractsSource, join(workspaceRoot, 'node_modules')],
    },
    proxy: {
      '/api': {
        target: devServerConfig.apiProxyTarget,
        changeOrigin: true,
      },
    },
  },
});
