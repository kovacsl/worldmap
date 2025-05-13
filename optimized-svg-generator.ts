// optimized-svg-generator.ts
import fs from 'fs';
import { createGzip } from 'zlib';
import { pipeline } from 'stream';
import { promisify } from 'util';

const pipe = promisify(pipeline);

interface GridCell {
  lon: number;
  lat: number;
  tz: string;
}

// Optimized color palette for better visual distinction
const colorPalette = [
  '#e74c3c', '#e67e22', '#f39c12', '#f1c40f', '#2ecc71',
  '#27ae60', '#16a085', '#3498db', '#2980b9', '#9b59b6',
  '#8e44ad', '#34495e', '#95a5a6', '#d35400', '#c0392b',
  '#7f8c8d', '#bdc3c7', '#ecf0f1', '#1abc9c', '#2c3e50'
];

// Hash function for consistent timezone colors
function hashTimezone(tz: string): string {
  const hash = tz.split('').reduce((acc, char) => {
    return ((acc << 5) - acc) + char.charCodeAt(0);
  }, 0);

  const index = Math.abs(hash) % colorPalette.length;
  const color = colorPalette[index];
  return color !== undefined ? color : '#e74c3c'; // Explicit undefined check with fallback
}

// SVG optimization options
interface SVGOptions {
  width?: number;
  height?: number;
  gridSize?: number;
  optimize?: 'none' | 'basic' | 'full';
  showGrid?: boolean;
  showLabels?: boolean;
  title?: string;
}

function generateOptimizedSVG(gridData: GridCell[], options: SVGOptions = {}) {
  const {
    width = 1800,
    height = 900,
    gridSize = 5,
    optimize = 'full',
    showGrid = false,
    showLabels = false,
    title = 'World Timezone Map (5° Grid)'
  } = options;

  const cellWidth = width / (360 / gridSize);
  const cellHeight = height / (180 / gridSize);

  // Group cells by timezone for optimization
  const cellsByTimezone = new Map<string, GridCell[]>();
  gridData.forEach(cell => {
    const tz = cell.tz;
    if (!cellsByTimezone.has(tz)) {
      cellsByTimezone.set(tz, []);
    }
    cellsByTimezone.get(tz)!.push(cell);
  });

  // Start building SVG
  let svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
  <title>${title}</title>
  <defs>
    <style>
      .tz-cell { stroke: none; }
      .tz-cell:hover { opacity: 0.7; }
      ${showGrid ? '.grid-line { stroke: #333; stroke-width: 0.5; opacity: 0.3; }' : ''}
      ${showLabels ? '.tz-label { font-family: Arial, sans-serif; font-size: 10px; fill: #000; text-anchor: middle; }' : ''}
    </style>`;

  // Add patterns for special zones if needed
  if (optimize === 'full') {
    svg += `
    <pattern id="water" patternUnits="userSpaceOnUse" width="4" height="4">
      <rect width="4" height="4" fill="#002244"/>
      <path d="M0,4 L4,0 M-1,1 L1,-1 M3,5 L5,3" stroke="#003366" stroke-width="0.5"/>
    </pattern>`;
  }

  svg += `
  </defs>
  <rect width="${width}" height="${height}" fill="#002244"/>`;

  if (showGrid) {
    svg += '\n  <g class="grid">';
    // Vertical lines
    for (let lon = -180; lon <= 180; lon += gridSize) {
      const x = (lon + 180) * (width / 360);
      svg += `\n    <line x1="${x}" y1="0" x2="${x}" y2="${height}" class="grid-line"/>`;
    }
    // Horizontal lines
    for (let lat = -90; lat <= 90; lat += gridSize) {
      const y = (90 - lat) * (height / 180);
      svg += `\n    <line x1="0" y1="${y}" x2="${width}" y2="${y}" class="grid-line"/>`;
    }
    svg += '\n  </g>';
  }

  // Optimize rendering based on settings
  if (optimize === 'full') {
    // Use path elements to combine adjacent cells
    cellsByTimezone.forEach((cells, tz) => {
      const color = hashTimezone(tz);
      const paths = optimizeCellsToPath(cells, gridSize, width, height);

      svg += `\n  <g fill="${color}" data-tz="${tz}">`;
      paths.forEach(path => {
        svg += `\n    <path d="${path}" class="tz-cell"/>`;
      });
      svg += '\n  </g>';
    });
  } else if (optimize === 'basic') {
    // Group rectangles by timezone
    cellsByTimezone.forEach((cells, tz) => {
      const color = hashTimezone(tz);
      svg += `\n  <g fill="${color}" data-tz="${tz}">`;

      cells.forEach(cell => {
        const x = (cell.lon + 180 - gridSize / 2) * (width / 360);
        const y = (90 - cell.lat - gridSize / 2) * (height / 180);
        svg += `\n    <rect x="${x}" y="${y}" width="${cellWidth}" height="${cellHeight}" class="tz-cell"/>`;
      });

      svg += '\n  </g>';
    });
  } else {
    // No optimization - individual rectangles
    gridData.forEach(cell => {
      const x = (cell.lon + 180 - gridSize / 2) * (width / 360);
      const y = (90 - cell.lat - gridSize / 2) * (height / 180);
      const color = hashTimezone(cell.tz);

      svg += `\n  <rect x="${x}" y="${y}" width="${cellWidth}" height="${cellHeight}" fill="${color}" data-tz="${cell.tz}" class="tz-cell"/>`;
    });
  }

  // Add labels if requested
  if (showLabels) {
    svg += '\n  <g class="labels">';
    const labeledZones = new Set<string>();

    cellsByTimezone.forEach((cells, tz) => {
      if (labeledZones.has(tz)) return;

      // Find center of the timezone region
      const centerCell = findRegionCenter(cells);
      const x = (centerCell.lon + 180) * (width / 360);
      const y = (90 - centerCell.lat) * (height / 180);

      svg += `\n    <text x="${x}" y="${y}" class="tz-label">${tz}</text>`;
      labeledZones.add(tz);
    });

    svg += '\n  </g>';
  }

  svg += '\n</svg>';

  return svg;
}

// Optimize cells into path elements for smaller file size
function optimizeCellsToPath(cells: GridCell[], gridSize: number, width: number, height: number): string[] {
  const paths: string[] = [];
  const processed = new Set<string>();

  // Sort cells for better path optimization
  const sortedCells = [...cells].sort((a, b) => {
    if (a.lat !== b.lat) return b.lat - a.lat;
    return a.lon - b.lon;
  });

  for (const startCell of sortedCells) {
    const key = `${startCell.lon},${startCell.lat}`;
    if (processed.has(key)) continue;

    // Try to build a rectangular region
    const region = findContiguousRegion(startCell, cells, processed, gridSize);

    if (region.cells.length > 1) {
      // Convert region to path
      const path = regionToPath(region, gridSize, width, height);
      paths.push(path);
    } else {
      // Single cell - use simple rectangle
      const x = (startCell.lon + 180 - gridSize / 2) * (width / 360);
      const y = (90 - startCell.lat - gridSize / 2) * (height / 180);
      const cellWidth = gridSize * (width / 360);
      const cellHeight = gridSize * (height / 180);

      paths.push(`M${x},${y} h${cellWidth} v${cellHeight} h-${cellWidth} z`);
      processed.add(key);
    }
  }

  return paths;
}

interface Region {
  minLon: number;
  maxLon: number;
  minLat: number;
  maxLat: number;
  cells: GridCell[];
}

function findContiguousRegion(startCell: GridCell, allCells: GridCell[], processed: Set<string>, gridSize: number): Region {
  const region: Region = {
    minLon: startCell.lon,
    maxLon: startCell.lon,
    minLat: startCell.lat,
    maxLat: startCell.lat,
    cells: [startCell]
  };

  const cellMap = new Map(allCells.map(c => [`${c.lon},${c.lat}`, c]));
  processed.add(`${startCell.lon},${startCell.lat}`);

  // Try to expand the region
  let expanded = true;
  while (expanded) {
    expanded = false;

    // Try expanding right
    let canExpandRight = true;
    for (let lat = region.minLat; lat <= region.maxLat; lat += gridSize) {
      const key = `${region.maxLon + gridSize},${lat}`;
      if (!cellMap.has(key) || processed.has(key)) {
        canExpandRight = false;
        break;
      }
    }

    if (canExpandRight) {
      region.maxLon += gridSize;
      for (let lat = region.minLat; lat <= region.maxLat; lat += gridSize) {
        const key = `${region.maxLon},${lat}`;
        const cell = cellMap.get(key)!;
        region.cells.push(cell);
        processed.add(key);
      }
      expanded = true;
    }

    // Try expanding down
    let canExpandDown = true;
    for (let lon = region.minLon; lon <= region.maxLon; lon += gridSize) {
      const key = `${lon},${region.minLat - gridSize}`;
      if (!cellMap.has(key) || processed.has(key)) {
        canExpandDown = false;
        break;
      }
    }

    if (canExpandDown) {
      region.minLat -= gridSize;
      for (let lon = region.minLon; lon <= region.maxLon; lon += gridSize) {
        const key = `${lon},${region.minLat}`;
        const cell = cellMap.get(key)!;
        region.cells.push(cell);
        processed.add(key);
      }
      expanded = true;
    }
  }

  return region;
}

function regionToPath(region: Region, gridSize: number, width: number, height: number): string {
  const x1 = (region.minLon + 180 - gridSize / 2) * (width / 360);
  const y1 = (90 - region.maxLat - gridSize / 2) * (height / 180);
  const x2 = (region.maxLon + 180 + gridSize / 2) * (width / 360);
  const y2 = (90 - region.minLat + gridSize / 2) * (height / 180);

  return `M${x1},${y1} L${x2},${y1} L${x2},${y2} L${x1},${y2} Z`;
}

function findRegionCenter(cells: GridCell[]): GridCell {
  const avgLon = cells.reduce((sum, cell) => sum + cell.lon, 0) / cells.length;
  const avgLat = cells.reduce((sum, cell) => sum + cell.lat, 0) / cells.length;

  // Find the cell closest to the average
  let closestCell = cells[0];
  let minDistance = Infinity;

  for (const cell of cells) {
    const distance = Math.abs(cell.lon - avgLon) + Math.abs(cell.lat - avgLat);
    if (distance < minDistance) {
      minDistance = distance;
      closestCell = cell;
    }
  }

  return closestCell;
}

// Generate multiple versions with different optimizations
async function generateAllVersions(inputFile: string, outputPrefix: string) {
  console.log(`Loading grid data from ${inputFile}...`);
  const gridData = JSON.parse(fs.readFileSync(inputFile, 'utf-8')) as GridCell[];
  console.log(`Loaded ${gridData.length} cells`);

  const versions = [
    { optimize: 'none' as const, suffix: 'basic' },
    { optimize: 'basic' as const, suffix: 'grouped' },
    { optimize: 'full' as const, suffix: 'optimized' },
    { optimize: 'full' as const, showGrid: true, suffix: 'grid' },
    { optimize: 'full' as const, showLabels: true, suffix: 'labeled' }
  ];

  for (const version of versions) {
    console.log(`Generating ${version.suffix} version...`);
    const svg = generateOptimizedSVG(gridData, version);
    const outputFile = `${outputPrefix}-${version.suffix}.svg`;

    fs.writeFileSync(outputFile, svg);
    const size = fs.statSync(outputFile).size;
    console.log(`  Size: ${(size / 1024).toFixed(1)} KB`);

    // Also create gzipped version
    try {
      await pipe(
        fs.createReadStream(outputFile),
        createGzip({ level: 9 }),
        fs.createWriteStream(`${outputFile}.gz`)
      );

      const gzipSize = fs.statSync(`${outputFile}.gz`).size;
      console.log(`  Gzipped: ${(gzipSize / 1024).toFixed(1)} KB`);
    } catch (error) {
      console.error(`  Failed to gzip: ${error}`);
    }
  }

  // Generate an SVGZ (compressed SVG) version
  const optimizedSvg = generateOptimizedSVG(gridData, { optimize: 'full' });
  const svgzFile = `${outputPrefix}-optimized.svgz`;

  try {
    await pipe(
      fs.createReadStream(`${outputPrefix}-optimized.svg`),
      createGzip({ level: 9 }),
      fs.createWriteStream(svgzFile)
    );

    console.log(`\nSVGZ version created: ${svgzFile}`);
    const svgzSize = fs.statSync(svgzFile).size;
    console.log(`SVGZ size: ${(svgzSize / 1024).toFixed(1)} KB`);
  } catch (error) {
    console.error(`Failed to create SVGZ: ${error}`);
  }
}

// CLI usage
if (require.main === module) {
  const inputFile = process.argv[2] || './grid-5deg.json';
  const outputPrefix = process.argv[3] || './visualizations/world-5deg';

  const outputDir = outputPrefix.substring(0, outputPrefix.lastIndexOf('/'));
  if (outputDir && !fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  generateAllVersions(inputFile, outputPrefix).catch(console.error);
}

export { generateOptimizedSVG, generateAllVersions };