/**
 * Dataset loader. Reads JSON files from a directory (defaults to the
 * bundled examples/ directory). Files expected:
 *   assets.json
 *   production.json
 *   downtime.json
 *
 * Each file is an array of records. Schemas are documented in the README.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DATA_DIR = path.resolve(__dirname, "..", "examples");

async function readJson(file) {
  const raw = await fs.readFile(file, "utf8");
  return JSON.parse(raw);
}

export async function loadDataset(dirOverride) {
  const dir = dirOverride ? path.resolve(dirOverride) : DEFAULT_DATA_DIR;
  const [assets, production, downtime] = await Promise.all([
    readJson(path.join(dir, "assets.json")),
    readJson(path.join(dir, "production.json")),
    readJson(path.join(dir, "downtime.json")),
  ]);
  return { dir, assets, production, downtime };
}
