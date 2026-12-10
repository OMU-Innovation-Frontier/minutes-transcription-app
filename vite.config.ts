import { defineConfig } from 'vitest/config';
import { ACCOUNT_LOGIN_SCRIPT } from './shared/accountOAuth';

export default defineConfig(({ mode }) => ({
  ...(mode === 'cloudflare' && {
    envDir: false,
    envPrefix: [],
  }),
  build: {
    ...(mode === 'cloudflare' && { outDir: 'dist-cloudflare' }),
    rollupOptions: {
      input: { main: 'index.html', accountLogin: 'src/account/accountLogin.ts' },
      output: {
        // The access gate allowlists this single browser entry before issuing a room session.
        entryFileNames: chunk => chunk.name === 'accountLogin' ? ACCOUNT_LOGIN_SCRIPT.slice(1) : 'assets/[name]-[hash].js',
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    restoreMocks: true,
  },
}));
