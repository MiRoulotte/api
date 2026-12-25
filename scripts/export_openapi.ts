import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import app from "../src/index";

const document = app.getOpenAPI31Document({
    openapi: "3.1.0",
    info: {
        title: "Mi Roulotte API",
        version: "1.0.0",
        description: "Backend API for Mi Roulotte travel blog and studio."
    }
});

const outputPath = resolve(process.cwd(), "openapi.json");

await writeFile(outputPath, `${JSON.stringify(document, null, 4)}\n`, "utf8");
console.log(`Exported OpenAPI 3.1 schema to ${outputPath}`);
