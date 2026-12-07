import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import { opencodeProxy } from "./server/opencode-proxy.mjs"
import { localApi } from "./server/app-control.mjs"

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "opencode-bridge",
      configureServer(server) {
        server.middlewares.use(localApi())
        server.middlewares.use(opencodeProxy())
      },
      configurePreviewServer(server) {
        server.middlewares.use(localApi())
        server.middlewares.use(opencodeProxy())
      },
    },
  ],
  server: {
    port: 5273,
    strictPort: true,
  },
})
