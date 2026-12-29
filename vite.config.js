import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  // Tauri loads the production bundle through its custom app protocol.
  // Relative asset URLs avoid root-path resolution failures in packaged builds.
  base: "./",
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ["**/src-tauri/target/**"],
    },
  },
  envPrefix: ["VITE_", "TAURI_ENV_*"],
  // Names stay readable so that a failure report says which function broke.
  esbuild: { minifyIdentifiers: false },
  build: { target: "es2021", sourcemap: false, chunkSizeWarningLimit: 1200 },
});
