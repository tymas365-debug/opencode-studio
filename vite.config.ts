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
  build: {
    // Vite 8 (Rolldown) splits vendors through codeSplitting groups. Keeping the
    // big, rarely changing libraries in their own chunks trims the main bundle
    // and lets the browser cache them across releases.
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "react", test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: "motion", test: /[\\/]node_modules[\\/]motion[\\/]/ },
            { name: "markdown", test: /[\\/]node_modules[\\/](react-markdown|remark-|micromark|mdast-|hast-|unist-|vfile|unified|bail|trough|zwitch|ccount|character-entities|property-information|space-separated-tokens|comma-separated-tokens|devlop|longest-streak|markdown-table|decode-named-character-reference|html-url-attributes|estree-util|is-plain-obj|trim-lines|stringify-entities)[^\\/]*[\\/]/ },
            { name: "icons", test: /[\\/]node_modules[\\/]lucide-react[\\/]/ },
          ],
        },
      },
    },
  },
})
