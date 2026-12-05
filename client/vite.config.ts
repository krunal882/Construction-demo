import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "API_PROXY_");
  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: 5173,
      strictPort: true,
      proxy: {
        "/api/socket.io": {
          target: env.API_PROXY_TARGET || "http://localhost:4000",
          ws: true,
        },
        "/api": { target: env.API_PROXY_TARGET || "http://localhost:4000" },
      },
    },
  };
});
