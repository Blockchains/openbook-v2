import { defineConfig } from "vite";
import path from "node:path";

export default defineConfig({
  root: "app",
  base: "/dapps/openbook-v2/",
  define: {
    global: "globalThis",
    "process.env": {},
  },
  resolve: {
    alias: {
      buffer: "buffer",
      crypto: path.resolve(__dirname, "src/crypto-shim.ts"),
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
  },
});
