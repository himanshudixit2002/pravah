/**
 * Converts a QR module matrix (rows of booleans, true = dark) into a single SVG path. Horizontal
 * runs are merged so a 29x29 code becomes a few hundred commands instead of ~500 squares.
 */
export function qrModulesToPath(modules: readonly (readonly boolean[])[], moduleSize = 1): string {
  const parts: string[] = [];
  for (let row = 0; row < modules.length; row += 1) {
    const line = modules[row];
    if (!line) continue;
    let col = 0;
    while (col < line.length) {
      if (!line[col]) {
        col += 1;
        continue;
      }
      let run = 1;
      while (col + run < line.length && line[col + run]) run += 1;
      const x = col * moduleSize;
      const y = row * moduleSize;
      parts.push(`M${x} ${y}h${run * moduleSize}v${moduleSize}h${-run * moduleSize}z`);
      col += run;
    }
  }
  return parts.join('');
}

/** Side length of the matrix in modules (0 for an empty matrix). */
export function qrModuleCount(modules: readonly (readonly boolean[])[]): number {
  return modules.length;
}
