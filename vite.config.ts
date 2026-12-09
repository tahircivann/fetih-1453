import { defineConfig } from 'vite';

export default defineConfig({
  base: '/fetih-1453/',
  server: { port: 5173 },
  test: { include: ['tests/**/*.test.ts'] },
} as never);
