import { type EntityKind } from './vocabulary';

/** One record a picker offers (a product, a branch, a segment...). */
export interface PickerOption {
  readonly id: string;
  readonly label: string;
  /** A second line (SKU, city, member count...). */
  readonly hint?: string | undefined;
}

/**
 * The records the builder's pickers choose from, loaded on the server for the page: the
 * organization's branches, products, categories and customer segments, and (when the engagement
 * module is connected) its prizes and draws.
 */
export type BuilderOptions = Readonly<Record<EntityKind, readonly PickerOption[]>>;

export const NO_OPTIONS: BuilderOptions = {
  products: [],
  categories: [],
  branches: [],
  segments: [],
  prizes: [],
  draws: [],
};
