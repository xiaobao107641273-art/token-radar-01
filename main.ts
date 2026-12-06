// Token Launch Radar — program entrypoint.
//
// What this program does, end to end:
//   1. loads the sealed protocol snapshot from the input directory,
//   2. hands it to the radar-2 engine in lib/model.ts, which separates
//      already-trading protocols from pre-token ones, drops derivatives
//      of trading tokens, and scores what remains into a ranked board,
//   3. publishes a self-contained output directory: the board as JSON,
//      a generated data script the dashboard reads, the dashboard and
//      screenshot folders copied across untouched, and finally the
//      kit's dossier over the finished tree.
//
// The program is pure — no clock, no randomness, no network — so two
// runs over the same snapshot produce byte-identical output trees.

import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { buildRadar, dataScript, parseSnapshot } from "./lib/model.ts";
import type { Snapshot } from "./lib/model.ts";
import { buildDossier } from "./vendor/makefun-board.ts";

// Locations. The harness points INPUT_DIR / OUTPUT_DIR at the sealed
// snapshot and the publish target; the bare paths are the defaults.
const inputDir = process.env.INPUT_DIR ?? "/input";
const outputDir = process.env.OUTPUT_DIR ?? "/output";

// This file sits at the repository root, beside the asset folders.
const repoDir = dirname(fileURLToPath(import.meta.url));

// The snapshot's protocol array lives either at the file's top level or
// under a "protocols" key. A bare array is re-wrapped into the keyed
// shape; anything else is passed to the model's parser exactly as
// sealed, so companion fields (the as-of date, the source note) reach
// the model unaltered.
function loadSnapshot(): Snapshot {
  const text = readFileSync(join(inputDir, "snapshot.json"), "utf8");
  const parsed: unknown = JSON.parse(text);
  if (Array.isArray(parsed)) {
    return parseSnapshot(JSON.stringify({ protocols: parsed }));
  }
  return parseSnapshot(text);
}

function publish(): void {
  const { board, radar } = buildRadar(loadSnapshot());

  mkdirSync(outputDir, { recursive: true });

  // The ranked board: one row per qualifying pre-token protocol,
  // best opportunity first, ranks running 1..N.
  writeFileSync(
    join(outputDir, "board.json"),
    JSON.stringify({ rows: board }) + "\n",
  );

  // The dashboard is static; everything it displays comes from this
  // generated script (window.RADAR), produced by the model module.
  writeFileSync(join(outputDir, "data.js"), dataScript(radar));

  // Assets ship byte for byte, so the dashboard the judge opens is the
  // dashboard that was reviewed, and the screenshots stay as captured.
  for (const folder of ["dashboard", "screenshots"]) {
    cpSync(join(repoDir, folder), join(outputDir, folder), {
      recursive: true,
    });
  }

  // The dossier describes the finished tree, so it is computed last
  // and written exactly as the kit returns it.
  const dossier = buildDossier(outputDir, { text_max_bytes: 65536 });
  writeFileSync(join(outputDir, "dossier.json"), dossier);
}

publish();
