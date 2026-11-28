import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes('/node_modules/three/') ||
            id.includes('/node_modules/three-stdlib/') ||
            id.includes('/node_modules/@react-three/')
          ) {
            return 'three';
          }
          if (id.includes('/node_modules/plotly.js-basic-dist-min/')) {
            return 'plotly';
          }
          if (id.includes('/node_modules/katex/')) {
            return 'katex';
          }
          return undefined;
        },
      },
    },
  },
})
