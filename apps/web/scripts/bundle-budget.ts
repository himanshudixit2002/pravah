/**
 * The pure part of the bundle check: budgets by route prefix and the route of a Next.js entry.
 * `bundle-check.ts` feeds it the build output; `bundle-budget.test.ts` covers the rules.
 */
export interface Budget {
  readonly prefix: string;
  readonly maxKb: number;
  readonly kind: string;
}

/** `/(dashboard)/app/[orgSlug]/page` → `/app/[orgSlug]`: route groups and the `/page` suffix go. */
export function routeFromEntry(entry: string): string {
  const path = entry
    .replace(/\/page$/, '')
    .split('/')
    .filter((segment) => segment && !(segment.startsWith('(') && segment.endsWith(')')))
    .join('/');
  return `/${path}`;
}

/** The budget with the longest matching prefix (a prefix matches whole segments only). */
export function budgetFor(route: string, budgets: readonly Budget[]): Budget | undefined {
  return [...budgets]
    .filter(
      (budget) =>
        budget.prefix === '/' || route === budget.prefix || route.startsWith(`${budget.prefix}/`),
    )
    .sort((a, b) => b.prefix.length - a.prefix.length)[0];
}

export interface RouteSize {
  readonly route: string;
  readonly gzipBytes: number;
}

export interface BudgetViolation extends RouteSize {
  readonly budget: Budget;
}

export function violations(
  sizes: readonly RouteSize[],
  budgets: readonly Budget[],
): BudgetViolation[] {
  const failed: BudgetViolation[] = [];
  for (const size of sizes) {
    const budget = budgetFor(size.route, budgets);
    if (budget && size.gzipBytes > budget.maxKb * 1000) failed.push({ ...size, budget });
  }
  return failed;
}
