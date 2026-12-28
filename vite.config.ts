import { defineConfig } from 'vite';

// Relative base: the same build works on GitHub Pages and locally.
export default defineConfig({ base: './', build: { target: 'es2022', chunkSizeWarningLimit: 4000 } });
