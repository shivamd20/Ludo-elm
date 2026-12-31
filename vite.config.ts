import { defineConfig } from "vite";
import elm from "vite-plugin-elm";

export default defineConfig({
  plugins: [elm()],
  build: { outDir: "dist/client", emptyOutDir: true, chunkSizeWarningLimit: 800 },
  // `npm run dev` runs the Worker alongside on 8787.
  server: { proxy: { "/api": { target: "http://localhost:8787", ws: true } } },
});
