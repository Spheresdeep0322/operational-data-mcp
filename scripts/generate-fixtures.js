/**
 * One-shot fixture generator. Run once to (re)create examples/production.json
 * and examples/downtime.json. The output is committed; users do not need to
 * run this.
 *
 *   node scripts/generate-fixtures.js
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, "..", "examples");

const ASSETS = [
  { id: "LINE-A-FILLER", target: 4800 },
  { id: "LINE-A-LIDDER", target: 4800 },
  { id: "LINE-B-CARTONER", target: 800 },
];

const DAYS = 3;
const HOURS = DAYS * 24;
const START = new Date("2026-06-01T06:00:00Z");

// Pre-planned downtime windows (cause codes mirror common MES vocab).
const DOWNTIME = [
  // Line A wash-down at the end of day 1
  { asset_id: "LINE-A-FILLER", start: "2026-06-02T02:00:00Z", minutes: 90, cause_code: "CIP_WASHDOWN", note: "Scheduled clean-in-place" },
  { asset_id: "LINE-A-LIDDER", start: "2026-06-02T02:00:00Z", minutes: 90, cause_code: "CIP_WASHDOWN", note: "Scheduled clean-in-place" },
  // Flavor changeover mid-day 2
  { asset_id: "LINE-A-FILLER", start: "2026-06-02T18:00:00Z", minutes: 45, cause_code: "CHANGEOVER", note: "Vanilla -> chocolate" },
  { asset_id: "LINE-A-LIDDER", start: "2026-06-02T18:00:00Z", minutes: 45, cause_code: "CHANGEOVER", note: "Vanilla -> chocolate" },
  // Lidder jam mid-day 3
  { asset_id: "LINE-A-LIDDER", start: "2026-06-03T14:30:00Z", minutes: 22, cause_code: "JAM", note: "Lid feeder jam" },
  // Cartoner film fault on day 2
  { asset_id: "LINE-B-CARTONER", start: "2026-06-02T11:15:00Z", minutes: 38, cause_code: "FILM_FAULT", note: "Shrink film web break" },
  // Cartoner short downtime to swap pallet
  { asset_id: "LINE-B-CARTONER", start: "2026-06-03T09:00:00Z", minutes: 8, cause_code: "PALLET_SWAP", note: "Outfeed pallet swap" },
];

function downtimeMinutesInHour(assetId, hourStart) {
  // Return how many minutes the asset was down inside this hour.
  const hourMs = 3600 * 1000;
  const hStart = hourStart.getTime();
  const hEnd = hStart + hourMs;
  let down = 0;
  for (const d of DOWNTIME) {
    if (d.asset_id !== assetId) continue;
    const dStart = new Date(d.start).getTime();
    const dEnd = dStart + d.minutes * 60 * 1000;
    const overlap = Math.max(0, Math.min(hEnd, dEnd) - Math.max(hStart, dStart));
    down += overlap / (60 * 1000);
  }
  return Math.min(60, down);
}

// Deterministic pseudo-random so the fixture is stable.
function mulberry32(seed) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generate() {
  const production = [];
  const rng = mulberry32(20260601);

  for (const asset of ASSETS) {
    for (let h = 0; h < HOURS; h++) {
      const ts = new Date(START.getTime() + h * 3600 * 1000);
      const downMin = downtimeMinutesInHour(asset.id, ts);
      const runMin = 60 - downMin;
      // Baseline: small ±3% noise around the prorated target.
      const noise = 1 + (rng() - 0.5) * 0.06;
      let count = Math.round(asset.target * (runMin / 60) * noise);

      // Inject a couple of anomalies the find_anomalies tool can catch.
      // Day 3, hour 8 on Line A filler: brief speed-loss
      if (asset.id === "LINE-A-FILLER" && ts.toISOString() === "2026-06-03T14:00:00Z") {
        count = Math.round(count * 0.55);
      }
      // Day 2, hour 16 on Line B cartoner: brief overspeed (operator override)
      if (asset.id === "LINE-B-CARTONER" && ts.toISOString() === "2026-06-02T22:00:00Z") {
        count = Math.round(count * 1.18);
      }

      production.push({
        timestamp: ts.toISOString(),
        asset_id: asset.id,
        count,
      });
    }
  }

  const downtime = DOWNTIME.map((d) => ({
    asset_id: d.asset_id,
    start: d.start,
    minutes: d.minutes,
    cause_code: d.cause_code,
    note: d.note,
  }));

  return { production, downtime };
}

const { production, downtime } = generate();
await fs.writeFile(path.join(outDir, "production.json"), JSON.stringify(production, null, 2));
await fs.writeFile(path.join(outDir, "downtime.json"), JSON.stringify(downtime, null, 2));
console.log(`Wrote ${production.length} production rows, ${downtime.length} downtime events.`);
