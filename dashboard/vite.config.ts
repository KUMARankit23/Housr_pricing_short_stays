import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The dashboard always calls the API at /api on its own origin.
// In development that is proxied to the local backend; in production
// vercel.json rewrites it to the backend project.
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/recharts') || id.includes('node_modules/d3-')) return 'charts'
          if (id.includes('node_modules/react')) return 'react'
          return undefined
        }
      }
    }
  },
  server: {
    host: 'localhost',
    port: 5177,
    strictPort: true,
    open: true,
    proxy: {
      '/api': {
        target: process.env.API_PROXY_TARGET || 'http://localhost:3001',
        changeOrigin: false
      }
    }
  }
})
