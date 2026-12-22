import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true },
  // In development the API runs on 3001 (npm run server); Vite forwards /api to it.
  server: {
    proxy: {
      '/api': 'http://localhost:3001',
    },
  },
});
