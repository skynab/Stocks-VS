import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // The site is served from https://<user>.github.io/Stocks-VS/ on GitHub Pages.
  // Load data files with `${import.meta.env.BASE_URL}data/...` so paths work in dev and production.
  base: '/Stocks-VS/',
  build: {
    // ECharts alone is ~550 kB minified (~185 kB gzipped); it gets its own long-cached chunk.
    chunkSizeWarningLimit: 650,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'echarts', test: /node_modules[\\/](echarts|zrender)[\\/]/ },
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
          ],
        },
      },
    },
  },
})
