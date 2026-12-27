import { describe, expect, it } from 'vitest';
import { formPathFor, isProductFormPath } from '../product-form/error-paths';
import { applyFormat, parseMarkdown } from '../product-form/markdown';
import { compareMinorUnits, minorUnitsRange, toMoneyValue } from '../shared/minor-units';
import { formatQuantity, sumQuantities, trimQuantity } from '../shared/quantity';
import { EMPTY_BULK_FORM, toBulkRequest } from './bulk-edit-model';
import { isFiltered, readProductListParams, toProductFilter, toQueryString } from './list-filters';

describe('product list parameters', () => {
  it('reads known filters from the URL and ignores malformed ones', () => {
    const params = readProductListParams({
      q: ' chai ',
      status: 'draft',
      type: 'nonsense',
      category: 'not-a-uuid',
      marketplace: 'featured',
      tag: 'Gift',
      sort: 'name',
    });
    expect(params).toEqual({
      text: 'chai',
      status: 'draft',
      type: null,
      categoryId: null,
      marketplace: 'featured',
      tag: 'gift',
      sort: 'name',
    });
    expect(toProductFilter(params)).toEqual({ status: 'draft', isFeatured: true, tag: 'gift', text: 'chai' });
    expect(toQueryString(params)).toBe('marketplace=featured&q=chai&sort=name&status=draft&tag=gift');
    expect(isFiltered(params)).toBe(true);
  });

  it('defaults to newest first with no filters', () => {
    const params = readProductListParams({});
    expect(params.sort).toBe('newest');
    expect(toProductFilter(params)).toEqual({});
    expect(toQueryString(params)).toBe('');
    expect(isFiltered(params)).toBe(false);
    expect(toProductFilter(readProductListParams({ marketplace: 'unpublished' }))).toEqual({ isPublished: false });
  });
});

describe('bulk edit model', () => {
  it('needs at least one change', () => {
    expect(toBulkRequest(EMPTY_BULK_FORM)).toBeNull();
    expect(toBulkRequest({ ...EMPTY_BULK_FORM, percent: 0 })).toBeNull();
  });

  it('builds the catalog patch and the marketplace switch', () => {
    expect(
      toBulkRequest({
        ...EMPTY_BULK_FORM,
        percent: -12.5,
        rounding: 'rupee',
        taxRate: '1800',
        category: 'none',
        addTags: ['diwali'],
        status: 'active',
        marketplace: 'publish',
      }),
    ).toEqual({
      patch: {
        price: { field: 'selling', percent: '-12.5', rounding: 'rupee' },
        tax: { taxRateBasisPoints: 1800 },
        categoryId: null,
        addTags: ['diwali'],
        status: 'active',
      },
      marketplace: 'publish',
    });
    expect(toBulkRequest({ ...EMPTY_BULK_FORM, marketplace: 'unpublish' })).toEqual({
      patch: {},
      marketplace: 'unpublish',
    });
  });
});

describe('server error paths', () => {
  it('maps contract paths to editor fields', () => {
    expect(formPathFor('product.name')).toBe('name');
    expect(formPathFor('details.tax.hsnSac')).toBe('hsnSac');
    expect(formPathFor('product.variants.2.pricing.selling.amount')).toBe('variants.2.selling');
    expect(formPathFor('structure.variants.0.pricing.wholesaleTiers.1.price.amount')).toBe(
      'variants.0.tiers.1.price',
    );
    expect(formPathFor('structure.variants.0.options.Size')).toBe('optionAxes');
    expect(formPathFor('media.3.fileId')).toBe('media');
    expect(formPathFor('attributes.Fabric')).toBe('attributes');
    expect(formPathFor('variants.1.sku')).toBe('variants.1.sku');
  });

  it('knows which paths belong to the editor', () => {
    expect(isProductFormPath('variants.2.sku')).toBe(true);
    expect(isProductFormPath('hsnSac')).toBe(true);
    expect(isProductFormPath('variantsX')).toBe(false);
    expect(isProductFormPath('secret')).toBe(false);
  });
});

describe('markdown', () => {
  it('parses headings, paragraphs and both kinds of lists', () => {
    expect(parseMarkdown('# Tea\nStrong\nand malty\n\n- Assam\n- Darjeeling\n1. Boil\n2. Steep')).toEqual([
      { kind: 'heading', level: 1, text: 'Tea' },
      { kind: 'paragraph', lines: ['Strong', 'and malty'] },
      { kind: 'list', ordered: false, items: ['Assam', 'Darjeeling'] },
      { kind: 'list', ordered: true, items: ['Boil', 'Steep'] },
    ]);
  });

  it('wraps the selection for inline formats and prefixes lines for block formats', () => {
    expect(applyFormat('make tea', 5, 8, 'bold')).toEqual({ value: 'make **tea**', selectionStart: 7, selectionEnd: 10 });
    expect(applyFormat('a\nb', 0, 3, 'numbers').value).toBe('1. a\n2. b');
    expect(applyFormat('- a', 0, 3, 'heading').value).toBe('## a');
    const link = applyFormat('see', 0, 3, 'link');
    expect(link.value).toBe('[see](https://)');
    expect(link.value.slice(link.selectionStart, link.selectionEnd)).toBe('https://');
  });
});

describe('money and quantities', () => {
  it('compares and ranges minor units exactly', () => {
    expect(compareMinorUnits('900719925474099312', '900719925474099311')).toBe(1);
    expect(minorUnitsRange(['500', '120', '9900'])).toEqual({ min: '120', max: '9900' });
    expect(minorUnitsRange([])).toBeNull();
    expect(toMoneyValue(null, 'INR')).toBeNull();
    expect(toMoneyValue('100', 'INR')).toEqual({ amount: '100', currency: 'INR' });
  });

  it('adds and formats decimal quantities without floating point', () => {
    expect(sumQuantities(['0.1', '0.2', '12.700'])).toBe('13');
    expect(sumQuantities(['-2.5', '1'])).toBe('-1.5');
    expect(trimQuantity('3.000')).toBe('3');
    expect(formatQuantity('125000.5', 'en-IN')).toBe('1,25,000.5');
    expect(formatQuantity('125000.5', 'en-US')).toBe('125,000.5');
  });
});
