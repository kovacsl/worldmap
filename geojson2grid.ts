// geojson-to-grid.ts
import fs from "fs";
import type { FeatureCollection, Polygon } from "geojson";
import { polygon } from "@turf/helpers";
import booleanIntersects from "@turf/boolean-intersects";
import bboxPolygon from "@turf/bbox-polygon";
import { Worker, isMainThread, parentPort, workerData } from "worker_threads";

// Configuration
const GRID_SIZE = parseFloat(process.env.GRID_SIZE || "5");
const INPUT_FILE = process.env.INPUT_FILE || "./combined-now.json";
const OUTPUT_FILE = process.env.OUTPUT_FILE || `./grid-${GRID_SIZE}deg.json`;
const NUM_WORKERS = parseInt(process.env.WORKERS || "4");

interface GridCell {
  lon: number;
  lat: number;
  polygon: Polygon;
}

interface GridResult {
  lon: number;
  lat: number;
  tz: string;
}

// Worker thread logic
if (!isMainThread) {
  const { cells, features, workerIndex } = workerData;
  const localResult: GridResult[] = [];

  let processed = 0;
  const updateInterval = 50; // Update progress every 50 cells
  
  for (const cell of cells) {
    for (const feature of features) {
      if (!feature.geometry) continue;
      
      try {
        let intersects = false;
        
        if (feature.geometry.type === "Polygon") {
          intersects = booleanIntersects(
            polygon(cell.polygon.coordinates),
            feature as any
          );
        } else if (feature.geometry.type === "MultiPolygon") {
          // Handle MultiPolygon by checking intersection with any polygon
          for (const coords of feature.geometry.coordinates) {
            if (booleanIntersects(
              polygon(cell.polygon.coordinates),
              polygon(coords)
            )) {
              intersects = true;
              break;
            }
          }
        }
        
        if (intersects) {
          localResult.push({
            lon: cell.lon,
            lat: cell.lat,
            tz: feature.properties?.tzid || feature.properties?.TZID || "Unknown",
          });
          break; // Found timezone for this cell, move to next cell
        }
      } catch (error) {
        // Skip invalid geometries
        console.error(`Error processing feature: ${error}`);
      }
    }
    
    processed++;
    if (processed % updateInterval === 0 || processed === cells.length) {
      parentPort?.postMessage({ 
        type: 'progress', 
        progress: processed,
        workerIndex 
      });
    }
  }

  parentPort?.postMessage({ type: 'done', data: localResult });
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
        ]) as any;
        cells.push({ 
          lon: lon + gridSize / 2, // Center of cell
          lat: lat + gridSize / 2, // Center of cell
          polygon: cellPoly.geometry 
        });
      }
    }
    return cells;
  }

  async function main() {
    console.log(`Loading ${INPUT_FILE}...`);
    
    if (!fs.existsSync(INPUT_FILE)) {
      console.error(`Input file ${INPUT_FILE} not found!`);
      process.exit(1);
    }
    
    const raw = fs.readFileSync(INPUT_FILE, "utf-8");
    let tzGeoJSON: FeatureCollection;
    
    try {
      tzGeoJSON = JSON.parse(raw) as FeatureCollection;
    } catch (error) {
      console.error(`Failed to parse JSON: ${error}`);
      process.exit(1);
    }
    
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
      chunks.map((chunk, index) => {
        return new Promise<void>((resolve, reject) => {
          const worker = new Worker(__filename, {
            workerData: {
              cells: chunk,
              features: tzGeoJSON.features,
              workerIndex: index
            },
          });

          worker.on("message", msg => {
            if (msg.type === 'progress') {
              progressMap[index] = msg.progress;
              const totalProgress = Object.values(progressMap).reduce((a, b) => a + b, 0);
              const percent = ((totalProgress / gridCells.length) * 100).toFixed(1);
              process.stdout.write(`\rProgress: ${percent}% (${totalProgress}/${gridCells.length})`);
            } else if (msg.type === 'done') {
              results.push(...msg.data);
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
    
    fs.writeFileSync(OUTPUT_FILE, JSON.stringify(results, null, 2));
    console.log("Done!");
  }

  main().catch(console.error);
}

// Type declarations for the output format
export interface GridOutput {
  lon: number;
  lat: number;
  tz: string;
}