import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // changeOrigin must stay false: the server compares the Origin header with Host.
  server: { proxy: { '/api': { target: 'http://localhost:3000', changeOrigin: false } } },
});
