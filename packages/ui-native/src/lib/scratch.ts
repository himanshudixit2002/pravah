/**
 * Scratch-card coverage is approximated on a coarse grid: each pan point marks the cells inside the
 * brush radius. Exact pixel counting would need a GPU readback per frame; the grid is cheap, stable
 * and good enough for a reveal threshold.
 */
export interface ScratchGrid {
  readonly cols: number;
  readonly rows: number;
  /** 1 when the cell has been scratched. */
  readonly cells: Uint8Array;
  /** Running count of scratched cells. */
  marked: number;
}

export const DEFAULT_SCRATCH_COLS = 16;
export const DEFAULT_SCRATCH_ROWS = 10;
export const DEFAULT_REVEAL_THRESHOLD = 0.55;

export function createScratchGrid(
  cols: number = DEFAULT_SCRATCH_COLS,
  rows: number = DEFAULT_SCRATCH_ROWS,
): ScratchGrid {
  if (cols <= 0 || rows <= 0) throw new RangeError('grid must have positive dimensions');
  return { cols, rows, cells: new Uint8Array(cols * rows), marked: 0 };
}

/**
 * Marks every cell whose centre lies within `brushRadius` of (x, y). Coordinates are in the card's
 * local space of `width` x `height`. Returns the number of newly marked cells.
 */
export function markScratch(
  grid: ScratchGrid,
  x: number,
  y: number,
  width: number,
  height: number,
  brushRadius: number,
): number {
  if (width <= 0 || height <= 0) return 0;
  const cellW = width / grid.cols;
  const cellH = height / grid.rows;
  const minCol = Math.max(0, Math.floor((x - brushRadius) / cellW));
  const maxCol = Math.min(grid.cols - 1, Math.floor((x + brushRadius) / cellW));
  const minRow = Math.max(0, Math.floor((y - brushRadius) / cellH));
  const maxRow = Math.min(grid.rows - 1, Math.floor((y + brushRadius) / cellH));
  const r2 = brushRadius * brushRadius;
  let added = 0;
  for (let row = minRow; row <= maxRow; row += 1) {
    const cy = (row + 0.5) * cellH;
    for (let col = minCol; col <= maxCol; col += 1) {
      const idx = row * grid.cols + col;
      if (grid.cells[idx] === 1) continue;
      const cx = (col + 0.5) * cellW;
      const dx = cx - x;
      const dy = cy - y;
      if (dx * dx + dy * dy <= r2) {
        grid.cells[idx] = 1;
        added += 1;
      }
    }
  }
  grid.marked += added;
  return added;
}

/** Fraction of the card scratched so far, in [0, 1]. */
export function scratchedFraction(grid: ScratchGrid): number {
  return grid.marked / (grid.cols * grid.rows);
}

export function isRevealThresholdReached(
  fraction: number,
  threshold: number = DEFAULT_REVEAL_THRESHOLD,
): boolean {
  return fraction >= threshold;
}
