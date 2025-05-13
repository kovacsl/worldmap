// compact-svg-generator.ts
import fs from 'fs';

interface GridCell {
  lon: number;
  lat: number;
  tz: string;
}

// Minimal color palette
const colors: Record<string, string> = {
  'Etc/GMT-14': '#4c1',  // Green
  'Etc/GMT-13': '#3b8',
  'Etc/GMT-12': '#2a6',
  'Etc/GMT-11': '#195',
  'Etc/GMT-10': '#084',
  'Etc/GMT-9': '#073',
  'Etc/GMT-8': '#062',
  'Etc/GMT-7': '#051',
  'Etc/GMT-6': '#041',
  'Etc/GMT-5': '#14c',  // Blue
  'Etc/GMT-4': '#13b',
  'Etc/GMT-3': '#12a',
  'Etc/GMT-2': '#119',
  'Etc/GMT-1': '#108',
  'Etc/GMT': '#f41',    // Red
  'Etc/GMT+1': '#e31',
  'Etc/GMT+2': '#d21',
  'Etc/GMT+3': '#c11',
  'Etc/GMT+4': '#b01',
  'Etc/GMT+5': '#a01',
  'Etc/GMT+6': '#901',
  'Etc/GMT+7': '#801',
  'Etc/GMT+8': '#701',
  'Etc/GMT+9': '#fc1',  // Yellow
  'Etc/GMT+10': '#eb1',
  'Etc/GMT+11': '#da1',
  'Etc/GMT+12': '#c91',
};

// Hash function for timezones not in the palette
function getColor(tz: string): string {
  if (colors[tz]) return colors[tz];

  // Simple hash to hex color
  const hash = tz.split('').reduce((acc, char) => {
    return ((acc << 5) - acc) + char.charCodeAt(0);
  }, 0);

  const r = (hash & 0xFF0000) >> 16;
  const g = (hash & 0x00FF00) >> 8;
  const b = hash & 0x0000FF;

  return '#' + ((r << 16) | (g << 8) | b).toString(16).padStart(6, '0').substr(0, 3);
}

function generateCompactSVG(gridData: GridCell[], gridSize: number = 5): string {
  const width = 360;
  const height = 180;
  const scale = gridSize;

  // Group cells by timezone
  const zones = new Map<string, string[]>();

  gridData.forEach(cell => {
    // Convert to grid coordinates
    const x = Math.round((cell.lon + 180) / scale);
    const y = Math.round((90 - cell.lat) / scale);

    if (!zones.has(cell.tz)) {
      zones.set(cell.tz, []);
    }
    zones.get(cell.tz)!.push(`${x},${y}`);
  });

  // Build compact SVG
  let svg = `<svg viewBox="0 0 ${width / scale} ${height / scale}" xmlns="http://www.w3.org/2000/svg">`;
  svg += '<rect width="100%" height="100%" fill="#002"/>';

  // Add cells grouped by timezone
  zones.forEach((cells, tz) => {
    const color = getColor(tz);
    svg += `<g fill="${color}">`;

    // Optimize by combining adjacent cells into paths
    const rects = optimizeCells(cells);
    rects.forEach(rect => {
      svg += rect;
    });

    svg += '</g>';
  });

  svg += '</svg>';

  return svg;
}

function optimizeCells(cells: string[]): string[] {
  const rects: string[] = [];
  const cellSet = new Set(cells);
  const processed = new Set<string>();

  cells.forEach(cell => {
    if (processed.has(cell)) return;

    const parts = cell.split(',');

    if (parts.length !== 2) return; // Skip invalid cells

    const xStr = parts[0];
    const yStr = parts[1];

    if (!xStr || !yStr) return; // Skip if parts are undefined

    const x = parseInt(xStr, 10);
    const y = parseInt(yStr, 10);

    if (isNaN(x) || isNaN(y)) return; // Skip invalid coordinates

    // Try to create horizontal strips
    let width = 1;
    while (cellSet.has(`${x + width},${y}`) && !processed.has(`${x + width},${y}`)) {
      width++;
    }

    // Mark cells as processed
    for (let i = 0; i < width; i++) {
      processed.add(`${x + i},${y}`);
    }

    // Add rectangle (using minimal SVG syntax)
    if (width > 1) {
      rects.push(`<rect x="${x}" y="${y}" width="${width}" height="1"/>`);
    } else {
      rects.push(`<rect x="${x}" y="${y}" width="1" height="1"/>`);
    }
  });

  return rects;
}

// Even more compact version using path elements
function generateUltraCompactSVG(gridData: GridCell[], gridSize: number = 5): string {
  const width = 360;
  const height = 180;
  const scale = gridSize;

  // Group cells by timezone
  const zones = new Map<string, number[][]>();

  gridData.forEach(cell => {
    // Convert to grid coordinates
    const x = Math.round((cell.lon + 180) / scale);
    const y = Math.round((90 - cell.lat) / scale);

    if (!zones.has(cell.tz)) {
      zones.set(cell.tz, []);
    }
    zones.get(cell.tz)!.push([x, y]);
  });

  // Build ultra-compact SVG
  let svg = `<svg viewBox="0 0 ${width / scale} ${height / scale}" xmlns="http://www.w3.org/2000/svg">`;
  svg += '<rect width="100%" height="100%" fill="#002"/>';

  // Add cells as optimized paths
  zones.forEach((cells, tz) => {
    const color = getColor(tz);
    const path = cellsToPath(cells);
    svg += `<path d="${path}" fill="${color}"/>`;
  });

  svg += '</svg>';

  return svg;
}

function cellsToPath(cells: number[][]): string {
   // Sort cells for optimal path generation
  cells.sort((a, b) => {
    if (!a || !b || a.length < 2 || b.length < 2) return 0;
    
    const ay = a[1];
    const by = b[1];
    const ax = a[0];
    const bx = b[0];
    
    if (ay === undefined || by === undefined || ax === undefined || bx === undefined) return 0;
    
    return ay - by || ax - bx;
  });

  let path = '';
  const processed = new Set<string>();

  cells.forEach(([x, y]) => {
    const key = `${x},${y}`;
    if (processed.has(key)) return;

    // Create 1x1 rectangle
    path += `M${x},${y}h1v1h-1z`;
    processed.add(key);
  });

  return path;
}

// Generate super-compact version with single-letter commands
function generateMinimalSVG(gridData: GridCell[], gridSize: number = 5): string {
  const w = 72; // 360/5
  const h = 36; // 180/5

  // Group cells by timezone with minimal color codes
  const zones = new Map<string, string>();
  let colorIndex = 0;
  const colorMap = new Map<string, string>();

  gridData.forEach(cell => {
    if (!colorMap.has(cell.tz)) {
      // Use single character color codes
      colorMap.set(cell.tz, (colorIndex++).toString(36));
    }

    const x = Math.round((cell.lon + 180) / gridSize);
    const y = Math.round((90 - cell.lat) / gridSize);
    const colorCode = colorMap.get(cell.tz)!;

    if (!zones.has(colorCode)) {
      zones.set(colorCode, '');
    }
    zones.set(colorCode, zones.get(colorCode) + `M${x},${y}h1v1h-1z`);
  });

  // Build minimal SVG
  let svg = `<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">`;

  // Define colors in defs
  svg += '<defs>';
  colorMap.forEach((code, tz) => {
    svg += `<path id="${code}" fill="${getColor(tz)}"/>`;
  });
  svg += '</defs>';

  // Use the defined colors
  zones.forEach((path, colorCode) => {
    svg += `<use href="#${colorCode}" d="${path}"/>`;
  });

  svg += '</svg>';

  return svg;
}

// Main function to generate all versions
function generateOptimizedSVGs(inputFile: string, outputPrefix: string) {
  console.log(`Loading grid data from ${inputFile}...`);
  const gridData = JSON.parse(fs.readFileSync(inputFile, 'utf-8')) as GridCell[];
  const gridSize = 5;

  console.log(`Generating optimized SVGs for ${gridData.length} cells...`);

  // Generate different optimization levels
  const versions = [
    { name: 'compact', generator: generateCompactSVG },
    { name: 'ultra', generator: generateUltraCompactSVG },
    { name: 'minimal', generator: generateMinimalSVG }
  ];

  versions.forEach(({ name, generator }) => {
    const svg = generator(gridData, gridSize);
    const outputFile = `${outputPrefix}-${name}.svg`;

    fs.writeFileSync(outputFile, svg);
    const size = Buffer.byteLength(svg);
    console.log(`${name}: ${(size / 1024).toFixed(1)} KB`);

    // Minify further by removing unnecessary whitespace
    const minified = svg
      .replace(/\s+/g, ' ')
      .replace(/> </g, '><')
      .replace(/" >/g, '">')
      .replace(/ \/>/g, '/>')
      .trim();

    const minifiedFile = `${outputPrefix}-${name}-min.svg`;
    fs.writeFileSync(minifiedFile, minified);
    const minSize = Buffer.byteLength(minified);
    console.log(`${name}-min: ${(minSize / 1024).toFixed(1)} KB (${((1 - minSize / size) * 100).toFixed(0)}% smaller)`);
  });
}

// CLI usage
if (require.main === module) {
  const inputFile = process.argv[2] || './grid-5deg.json';
  const outputPrefix = process.argv[3] || './visualizations/world-5deg';

  const outputDir = outputPrefix.substring(0, outputPrefix.lastIndexOf('/'));
  if (outputDir && !fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  generateOptimizedSVGs(inputFile, outputPrefix);
}

export { generateCompactSVG, generateUltraCompactSVG, generateMinimalSVG };