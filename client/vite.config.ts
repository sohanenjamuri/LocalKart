import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
export default defineConfig(({ mode }) => ({
  envDir: "..",
  plugins: [react(), tailwind()],
  server: {
    fs: {
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem}",
        "**/.git/**",
        "**/.local/**",
        "**/server/**",
      ],
    },
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": "http://127.0.0.1:" + loadEnv(mode, "..", "PORT").PORT,
      "/socket.io": {
        target: "http://127.0.0.1:" + loadEnv(mode, "..", "PORT").PORT,
        ws: true,
      },
    },
  },
}));
