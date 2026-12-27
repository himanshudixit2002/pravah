/**
 * The variant grid: option axes ("Size": S, M; "Colour": Red, Blue) generate one row per
 * combination, in the catalog's canonical order (first axis outermost). Editing the axes keeps
 * what the merchant already typed: rows are matched to combinations by their values axis by axis,
 * so renaming an axis, adding or removing values, or adding a last axis keeps ids, SKUs and prices.
 */
export interface AxisDraft {
  readonly name: string;
  readonly values: readonly string[];
}

export interface GridRow {
  readonly options: Readonly<Record<string, string>>;
  readonly isDefault: boolean;
}

export type VariantOptionsRecord = Record<string, string>;

const fold = (value: string): string => value.trim().toLowerCase();

/** Axes that generate variants: a name and at least one value, both trimmed and deduplicated. */
export function usableAxes(axes: readonly AxisDraft[]): AxisDraft[] {
  const names = new Set<string>();
  const usable: AxisDraft[] = [];
  for (const axis of axes) {
    const name = axis.name.trim();
    if (name === '' || names.has(fold(name))) continue;
    const seen = new Set<string>();
    const values: string[] = [];
    for (const raw of axis.values) {
      const value = raw.trim();
      if (value === '' || seen.has(fold(value))) continue;
      seen.add(fold(value));
      values.push(value);
    }
    if (values.length === 0) continue;
    names.add(fold(name));
    usable.push({ name, values });
  }
  return usable;
}

/** Every combination of the axes' values, first axis outermost. No axes means no combinations. */
export function combinations(axes: readonly AxisDraft[]): VariantOptionsRecord[] {
  if (axes.length === 0) return [];
  let result: VariantOptionsRecord[] = [{}];
  for (const axis of axes) {
    const next: VariantOptionsRecord[] = [];
    for (const partial of result) {
      for (const value of axis.values) next.push({ ...partial, [axis.name]: value });
    }
    result = next;
  }
  return result;
}

/** "M / Red": the values in axis order, the name the catalog gives an unnamed option variant. */
export function variantLabel(
  options: Readonly<Record<string, string>>,
  axes: readonly AxisDraft[],
): string {
  return axes
    .map((axis) => options[axis.name] ?? '')
    .filter((value) => value !== '')
    .join(' / ');
}

/** The number of rows the axes would generate (shown before the merchant commits to a big grid). */
export function combinationCount(axes: readonly AxisDraft[]): number {
  const usable = usableAxes(axes);
  if (usable.length === 0) return 0;
  return usable.reduce((count, axis) => count * axis.values.length, 1);
}

function valuesOf(options: Readonly<Record<string, string>>, axes: readonly AxisDraft[]): string[] {
  return axes.map((axis) => fold(options[axis.name] ?? ''));
}

function samePrefix(left: readonly string[], right: readonly string[]): boolean {
  const length = Math.min(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

export interface RowBuilders<R extends GridRow> {
  /** An existing row moved onto a combination (keeps its id, SKU and prices). */
  readonly reuse: (row: R, options: VariantOptionsRecord) => R;
  /** A new combination; `template` is the current default row, for its prices. */
  readonly create: (options: VariantOptionsRecord, template: R | undefined) => R;
}

/**
 * The rows for `nextAxes`, built from the rows generated for `previousAxes`. A combination first
 * takes the row with exactly its values, then the first unclaimed row whose values agree on every
 * axis both lists have (so a product without options becomes the first combination). Rows nobody
 * claims are dropped (an existing variant is retired when the product is saved). Exactly one row
 * stays the default.
 */
export function syncVariantRows<R extends GridRow>(
  previousAxes: readonly AxisDraft[],
  nextAxes: readonly AxisDraft[],
  rows: readonly R[],
  builders: RowBuilders<R>,
): R[] {
  const before = usableAxes(previousAxes);
  const after = usableAxes(nextAxes);
  const combos = combinations(after);
  const candidates = rows.map((row) => ({ row, values: valuesOf(row.options, before) }));
  const claimed = new Set<number>();
  const assigned = new Map<number, R>();

  combos.forEach((combo, comboIndex) => {
    const target = valuesOf(combo, after);
    const exact = candidates.findIndex(
      (candidate, index) =>
        !claimed.has(index) &&
        candidate.values.length === target.length &&
        samePrefix(candidate.values, target),
    );
    const row = candidates[exact]?.row;
    if (row) {
      claimed.add(exact);
      assigned.set(comboIndex, row);
    }
  });

  combos.forEach((combo, comboIndex) => {
    if (assigned.has(comboIndex)) return;
    const target = valuesOf(combo, after);
    const partial = candidates.findIndex(
      (candidate, index) => !claimed.has(index) && samePrefix(candidate.values, target),
    );
    const row = candidates[partial]?.row;
    if (row) {
      claimed.add(partial);
      assigned.set(comboIndex, row);
    }
  });

  const template = rows.find((row) => row.isDefault) ?? rows[0];
  const result = combos.map((combo, index) => {
    const row = assigned.get(index);
    return row ? builders.reuse(row, combo) : builders.create(combo, template);
  });
  return withSingleDefault(result);
}

/** Keeps the first default and clears the others; with none, the first row becomes the default. */
export function withSingleDefault<R extends GridRow>(rows: readonly R[]): R[] {
  const first = rows.findIndex((row) => row.isDefault);
  const keep = first === -1 ? 0 : first;
  return rows.map((row, index) =>
    row.isDefault === (index === keep) ? row : { ...row, isDefault: index === keep },
  );
}
