import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `npm run build` writes the UI straight into the Spring Boot "static" folder,
// so the backend serves everything from one port (8080).
export default defineConfig({
  plugins: [react()],
  base: './',
  build: { outDir: '../backend/src/main/resources/static', emptyOutDir: true },
  server: { port: 5173, proxy: { '/api': 'http://localhost:8080' } }
});
