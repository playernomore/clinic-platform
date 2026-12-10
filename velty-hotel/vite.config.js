// Plain JS on purpose: this app lives inside the clinic-platform repo, whose
// root tsconfig type-checks every .ts file but has no Vite types installed.
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // `npm run dev` serves the SPA; API calls go to `wrangler pages dev` on 8788.
    proxy: { "/api": "http://127.0.0.1:8788" },
  },
});
