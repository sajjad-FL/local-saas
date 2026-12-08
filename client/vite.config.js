import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import prerenderCities from './scripts/prerender-cities.js';

export default defineConfig({
  // prerenderCities: static HTML for the /billing-software-<city> pages (see the script)
  plugins: [react(), prerenderCities()],
  server: { port: 5174, proxy: { '/api': 'http://localhost:4000' } },
});
