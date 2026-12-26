import { cloudflare } from "@cloudflare/vite-plugin";
import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
    plugins: [cloudflare()],
    resolve: {
        alias: {
            "@db": resolve(import.meta.dirname, "./src/db"),
            "@modules": resolve(import.meta.dirname, "./src/modules"),
            "@middlewares": resolve(import.meta.dirname, "./src/middlewares"),
            "@emails": resolve(import.meta.dirname, "./src/emails"),
            "@utils": resolve(import.meta.dirname, "./src/utils")
        }
    }
});
