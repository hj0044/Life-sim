import { defineConfig } from 'vite';

// GitHub Pages: https://<user>.github.io/Life-sim/
export default defineConfig({
  base: '/Life-sim/',
  test: {
    include: ['tests/**/*.test.js'],
    environment: 'node',
  },
});
