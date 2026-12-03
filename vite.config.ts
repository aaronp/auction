import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `npm run build:single` inlines everything into one index.html (handy for sharing a playable demo).
export default defineConfig(({ mode }) => ({
  base: './', // relative asset URLs, so it works on GitHub Pages under /<repo>/
  plugins: mode === 'single' ? [react(), viteSingleFile()] : [react()],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
}));
