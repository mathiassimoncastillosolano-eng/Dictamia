import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
export default defineConfig({ plugins: [react(), tailwind()], test: { environment: 'jsdom', globals: true, setupFiles: ['./tests/setup.ts'], css: false, testTimeout: 60000 } });
