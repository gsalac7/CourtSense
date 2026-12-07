import { defineConfig } from 'vite';

// GitHub Pages serves the site from /<repo-name>/, so asset paths must be relative.
export default defineConfig({
  base: './',
  worker: { format: 'es' },
});
