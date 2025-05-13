// render-grid-map.ts
import gridData from './grid-2.5deg.json';

type GridCell = { lon: number; lat: number; tz: string };

const typedGridData: GridCell[] = gridData;

document.addEventListener("DOMContentLoaded", () => {
  const el = document.getElementById('gridMap');
  if (!(el instanceof SVGSVGElement)) {
    throw new Error('Element with id "gridMap" is not an SVGSVGElement');
  }

  const svg = el;
  const selected = new Set<string>();
  const gridSize = 2.5; // degrees
  
  // SVG dimensions - standard world map proportions
  const svgWidth = 360;
  const svgHeight = 180;
  
  // Set SVG viewBox to match coordinate system
  svg.setAttribute('viewBox', `0 0 ${svgWidth} ${svgHeight}`);
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');

  function colorByTz(tz: string | null): string {
    if (!tz) return "#1e293b"; // water or unassigned
    
    // Create a more deterministic hash
    const hash = tz.split('').reduce((a, c) => {
      return ((a << 5) - a) + c.charCodeAt(0);
    }, 0);
    
    const colors = [
      "#63b3ed", // blue
      "#f6ad55", // orange
      "#68d391", // green
      "#fc8181", // red
      "#d6bcfa", // purple
      "#fbd38d", // yellow
      "#9f7aea", // violet
      "#4fd1c5", // teal
      "#f687b3", // pink
      "#81e6d9"  // mint
    ];
    
    return colors[Math.abs(hash) % colors.length] || '#cccccc';
  }

  function drawGrid(gridData: GridCell[]): void {
    // Create a group for all rectangles
    const gridGroup = document.createElementNS("http://www.w3.org/2000/svg", "g");
    
    // Collect unique timezones
    const zones = new Set(gridData.map(d => d.tz));
    
    // Create a map for quick lookups
    const cellMap = new Map<string, GridCell>();
    gridData.forEach(cell => {
      const key = `${cell.lon},${cell.lat}`;
      cellMap.set(key, cell);
    });
    
    // Create rectangles for each grid cell
    gridData.forEach(cell => {
      // Convert geographic coordinates to SVG coordinates
      // Note: cell.lon and cell.lat represent the CENTER of the grid cell
      // We need to calculate the top-left corner
      const x = (cell.lon + 180) - (gridSize / 2);
      const y = (90 - cell.lat) - (gridSize / 2);
      
      const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      rect.setAttribute("x", x.toString());
      rect.setAttribute("y", y.toString());
      rect.setAttribute("width", gridSize.toString());
      rect.setAttribute("height", gridSize.toString());
      rect.setAttribute("fill", colorByTz(cell.tz));
      rect.setAttribute("data-tz", cell.tz);
      rect.setAttribute("data-lon", cell.lon.toString());
      rect.setAttribute("data-lat", cell.lat.toString());
      rect.setAttribute("stroke", "#1a202c");
      rect.setAttribute("stroke-width", "0.1");
      rect.classList.add("cursor-pointer", "transition-colors");

      // Add hover effect
      rect.addEventListener("mouseover", () => {
        rect.setAttribute("opacity", "0.7");
        showTooltip(cell);
      });
      
      rect.addEventListener("mouseout", () => {
        rect.setAttribute("opacity", "1");
        hideTooltip();
        if (!selected.has(cell.tz)) {
          rect.setAttribute("fill", colorByTz(cell.tz));
        }
      });
      
      // Add click handler
      rect.addEventListener("click", () => {
        if (selected.has(cell.tz)) {
          selected.delete(cell.tz);
          // Reset color for all cells with this timezone
          svg.querySelectorAll(`rect[data-tz='${cell.tz}']`).forEach(el => {
            el.setAttribute("fill", colorByTz(cell.tz));
          });
        } else {
          selected.add(cell.tz);
          // Highlight all cells with this timezone
          svg.querySelectorAll(`rect[data-tz='${cell.tz}']`).forEach(el => {
            el.setAttribute("fill", "#f6ad55");
          });
        }
        updateSelectedList();
      });

      gridGroup.appendChild(rect);
    });
    
    svg.appendChild(gridGroup);

    // Initialize autocomplete if available
    if ((window as any).autoComplete) {
      new (window as any).autoComplete({
        selector: "#timezone-search",
        placeHolder: "Search time zone...",
        data: { src: Array.from(zones).sort() },
        resultsList: {
          maxResults: 10
        },
        events: {
          input: {
            selection: (event: any) => {
              const tz = event.detail.selection.value;
              if (!selected.has(tz)) {
                selected.add(tz);
                svg.querySelectorAll(`rect[data-tz='${tz}']`).forEach(el => {
                  el.setAttribute("fill", "#f6ad55");
                });
              }
              updateSelectedList();
              // Clear the search input
              const searchInput = document.getElementById("timezone-search") as HTMLInputElement;
              if (searchInput) searchInput.value = "";
            }
          }
        }
      });
    }
  }

  function showTooltip(cell: GridCell): void {
    const tooltip = document.getElementById("tooltip");
    if (tooltip) {
      tooltip.innerHTML = `
        <strong>${cell.tz}</strong><br>
        Lon: ${cell.lon}°, Lat: ${cell.lat}°
      `;
      tooltip.style.display = "block";
    }
  }

  function hideTooltip(): void {
    const tooltip = document.getElementById("tooltip");
    if (tooltip) {
      tooltip.style.display = "none";
    }
  }

  function updateSelectedList(): void {
    const container = document.getElementById("selected-zones");
    if (container) {
      container.innerHTML = Array.from(selected).sort().map(tz => `
        <div class="selected-zone">
          <span>${tz}</span>
          <button onclick="removeTimezone('${tz}')" class="remove-btn">×</button>
        </div>
      `).join('');
    }
  }

  // Make removeTimezone available globally
  (window as any).removeTimezone = (tz: string) => {
    selected.delete(tz);
    svg.querySelectorAll(`rect[data-tz='${tz}']`).forEach(el => {
      el.setAttribute("fill", colorByTz(tz));
    });
    updateSelectedList();
  };

  // Add debugging info
  console.log("Grid data loaded:", typedGridData.length, "cells");
  console.log("Grid size:", gridSize, "degrees");
  console.log("Unique timezones:", new Set(typedGridData.map(d => d.tz)).size);

  drawGrid(typedGridData);
});