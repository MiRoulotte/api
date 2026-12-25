import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
    resolve: {
        alias: {
            "@db": resolve(import.meta.dirname, "./src/db"),
            "@modules": resolve(import.meta.dirname, "./src/modules"),
            "@middlewares": resolve(import.meta.dirname, "./src/middlewares"),
            "@emails": resolve(import.meta.dirname, "./src/emails"),
            "@utils": resolve(import.meta.dirname, "./src/utils")
        }
    },
    test: {
        environment: "node"
    }
});
