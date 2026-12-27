import type { ImportColumn } from '@pravah/catalog';

/** One column of the import contract, as the server page hands it to the wizard. */
export interface TemplateColumn {
  readonly key: ImportColumn;
  readonly required: boolean;
}

/** Words of the sample row that are shown to people (translated by the caller). */
export interface TemplateTexts {
  readonly name: string;
  readonly description: string;
}

/** RFC 4180: quote a field that holds a comma, a quote or a line break; double inner quotes. */
export function csvField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/**
 * A CSV with the import's header row and one example product, so a merchant starts from a file
 * the importer accepts as it is (no category: a category trail must already exist).
 */
export function importTemplate(columns: readonly TemplateColumn[], texts: TemplateTexts): string {
  const sample: Partial<Record<ImportColumn, string>> = {
    sku: 'TEA-250',
    name: texts.name,
    type: 'product',
    unit: 'pcs',
    hsn_sac: '0902',
    tax_rate: '5',
    tax_inclusive: 'yes',
    mrp: '150',
    selling_price: '120',
    cost_price: '80',
    currency: 'INR',
    // tags are lower-case ASCII words in every language (the catalog's tag rule)
    tags: 'tea|assam',
    description: texts.description,
    track_inventory: 'yes',
    reorder_level: '10',
    status: 'active',
  };
  const header = columns.map((column) => column.key).join(',');
  const row = columns.map((column) => csvField(sample[column.key] ?? '')).join(',');
  return `${header}\r\n${row}\r\n`;
}
