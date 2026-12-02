import { cpSync, mkdirSync } from "node:fs";
mkdirSync("dist/app/renderer", { recursive: true });
cpSync("src/app/renderer", "dist/app/renderer", { recursive: true });
cpSync("src/app/preload.cjs", "dist/app/preload.cjs");
