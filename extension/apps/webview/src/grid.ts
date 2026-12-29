/** Faint squares behind dark canvases. On screen only, so exports stay clean. */
export const GRID_LINE = 'rgb(255 255 255 / 0.07)';
export const GRID_GAP = 40;

export function gridStyle(view = { x: 0, y: 0, k: 1 }) {
  // Zoomed far out, every other line is dropped so the squares do not turn into noise.
  let size = GRID_GAP * view.k;
  while (size < 20) size *= 2;
  return {
    backgroundImage: `linear-gradient(${GRID_LINE} 1px, transparent 1px), linear-gradient(90deg, ${GRID_LINE} 1px, transparent 1px)`,
    backgroundSize: `${size}px ${size}px`,
    backgroundPosition: `${view.x}px ${view.y}px`,
  };
}
