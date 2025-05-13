// geojson-to-grid-optimized.ts
import fs from "fs/promises";
import rbush from "rbush";
import type { FeatureCollection, Feature, Polygon } from "geojson";
import { polygon } from "@turf/helpers";
import booleanIntersects from "@turf/boolean-intersects";
import bboxPolygon from "@turf/bbox-polygon";
import bbox from "@turf/bbox";
import { Worker, isMainThread, parentPort, workerData } from "worker_threads";

// Configuration
const GRID_SIZE = parseFloat(process.env.GRID_SIZE || "2.5");
const INPUT_FILE = process.env.INPUT_FILE || "./combined-now.json";
const OUTPUT_FILE = process.env.OUTPUT_FILE || `./grid-${GRID_SIZE}deg.json`;
const NUM_WORKERS = parseInt(process.env.WORKERS || "4");

// Type definitions
interface IndexItem {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  feature: Feature;
}

interface GridCell {
  lon: number;
  lat: number;
  polygon: Polygon;
  bbox: [number, number, number, number];
}

interface GridResult {
  lon: number;
  lat: number;
  tz: string;
}

// Worker thread logic
if (!isMainThread) {
  const { cells, features, workerIndex } = workerData;

  // Create spatial index in worker
  const index = new rbush<IndexItem>();
  const indexedFeatures: IndexItem[] = features.map((f: Feature) => {
    const featureBbox = bbox(f);
    return {
      minX: featureBbox[0],
      minY: featureBbox[1],
      maxX: featureBbox[2],
      maxY: featureBbox[3],
      feature: f
    };
  });
  index.load(indexedFeatures);

  const batchSize = 1000;
  let batch: GridResult[] = [];
  let processed = 0;
  const updateInterval = Math.max(100, Math.ceil(cells.length / 100));

  for (const cell of cells) {
    const cellPoly = polygon(cell.polygon.coordinates);
    const candidates = index.search({
      minX: cell.bbox[0],
      minY: cell.bbox[1],
      maxX: cell.bbox[2],
      maxY: cell.bbox[3]
    }).map(item => item.feature);

    for (const feature of candidates) {
      try {
        if (booleanIntersects(cellPoly, feature)) {
          batch.push({
            lon: cell.lon,
            lat: cell.lat,
            tz: feature.properties?.tzid || feature.properties?.TZID || "Unknown",
          });
          break;
        }
      } catch (error) {
        console.error(`Error processing feature: ${error}`);
      }
    }

    processed++;
    if (processed % updateInterval === 0) {
      parentPort?.postMessage({
        type: 'progress',
        progress: processed,
        workerIndex
      });
    }

    if (batch.length >= batchSize) {
      parentPort?.postMessage({ type: 'batch', data: batch });
      batch = [];
    }
  }

  if (batch.length > 0) {
    parentPort?.postMessage({ type: 'batch', data: batch });
  }
  parentPort?.postMessage({ type: 'done' });
} else {
  // Main thread logic
  function generateGridCells(gridSize: number): GridCell[] {
    const cells: GridCell[] = [];
    for (let lon = -180; lon < 180; lon += gridSize) {
      for (let lat = -90; lat < 90; lat += gridSize) {
        const cellPoly = bboxPolygon([
          lon,
          lat,
          lon + gridSize,
          lat + gridSize,
        ]);
        const [minX, minY, maxX, maxY] = bbox(cellPoly);
        cells.push({
          lon: lon + gridSize / 2,
          lat: lat + gridSize / 2,
          polygon: cellPoly.geometry,
          bbox: [minX, minY, maxX, maxY]
        });
      }
    }
    return cells;
  }

  async function main() {
    console.log(`Loading ${INPUT_FILE}...`);

    try {
      const raw = await fs.readFile(INPUT_FILE, "utf-8");
      const tzGeoJSON = JSON.parse(raw) as FeatureCollection;

      console.log(`Loaded ${tzGeoJSON.features.length} timezone features`);

      const gridCells = generateGridCells(GRID_SIZE);
      console.log(`Generated ${gridCells.length} grid cells (${GRID_SIZE}° resolution)`);

      const chunkSize = Math.ceil(gridCells.length / NUM_WORKERS);
      const chunks = Array.from({ length: NUM_WORKERS }, (_, i) =>
        gridCells.slice(i * chunkSize, (i + 1) * chunkSize)
      );

      console.log(`Processing with ${NUM_WORKERS} workers...`);

      const results: GridResult[] = [];
      let completed = 0;
      const progressMap: Record<number, number> = {};
      const startTime = Date.now();

      await Promise.all(
        chunks.map((chunk, workerIndex) => {
          return new Promise<void>((resolve, reject) => {
            const worker = new Worker(__filename, {
              workerData: {
                cells: chunk,
                features: tzGeoJSON.features,
                workerIndex
              },
            });

            worker.on("message", msg => {
              if (msg.type === 'progress') {
                progressMap[workerIndex] = msg.progress;
                const totalProgress = Object.values(progressMap).reduce((a, b) => a + b, 0);
                const percent = ((totalProgress / gridCells.length) * 100).toFixed(1);
                process.stdout.write(`\rProgress: ${percent}% (${totalProgress}/${gridCells.length})`);
              } else if (msg.type === 'batch') {
                results.push(...msg.data);
              } else if (msg.type === 'done') {
                completed++;
                resolve();
              }
            });

            worker.on("error", reject);
            worker.on("exit", code => {
              if (code !== 0) reject(new Error(`Worker stopped with exit code ${code}`));
            });
          });
        })
      );

      const endTime = Date.now();
      const duration = (endTime - startTime) / 1000;

      console.log(`\nProcessing completed in ${duration.toFixed(2)} seconds`);
      console.log(`Writing to ${OUTPUT_FILE} (${results.length} cells with timezone data)...`);

      await fs.writeFile(OUTPUT_FILE, JSON.stringify(results, null, 2));
      console.log("Done!");
    } catch (error) {
      console.error(`Error: ${error}`);
      process.exit(1);
    }
  }

  main();
}