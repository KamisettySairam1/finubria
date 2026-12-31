import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api": "http://127.0.0.1:8000",
    },
  },
  build: {
    target: "es2022",
    cssCodeSplit: true,
    chunkSizeWarningLimit: 500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules")) {
            if (
              id.includes("react-dom") ||
              id.includes("react-router") ||
              id.includes("scheduler") ||
              id.includes("react-is") ||
              /node_modules[\\/]react[\\/]/.test(id)
            ) {
              return "vendor-react";
            }
            if (id.includes("@mui") || id.includes("@emotion")) {
              return "vendor-mui";
            }
            return undefined;
          }
          if (id.includes("src/i18n/locales/")) {
            return "app-locales";
          }
          return undefined;
        },
      },
    },
  },
});
