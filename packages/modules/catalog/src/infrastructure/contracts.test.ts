import { InMemoryEventBus } from '@pravah/events';
import { FixedClock, SequentialIdGenerator, unwrapOrThrow } from '@pravah/kernel';
import { WELL_KNOWN, describeContract } from '@pravah/testing';
import { categoryRepositoryContract } from './__contracts__/category-repository.contract';
import { collectionRepositoryContract } from './__contracts__/collection-repository.contract';
import { productRepositoryContract } from './__contracts__/product-repository.contract';
import { productSearchContract } from './__contracts__/product-search.contract';
import { spreadsheetCodecContract } from './__contracts__/spreadsheet-codec.contract';
import { CsvSpreadsheetCodec } from './csv-codec';
import {
  InMemoryCatalogDatabase,
  InMemoryCategoryRepository,
  InMemoryCollectionRepository,
  InMemoryProductRepository,
  InMemoryProductSearch,
} from './in-memory';
import { Product } from '../domain/product';
import { aDetails, aVariantDraft } from '../domain/testing/fixtures';
import { type ProductId } from '../domain/types';

function wiring() {
  const clock = new FixedClock('2026-04-01T09:00:00.000Z');
  const ids = new SequentialIdGenerator('70000000-0000-4000-8000-');
  const db = new InMemoryCatalogDatabase(clock);
  const bus = new InMemoryEventBus();
  const search = new InMemoryProductSearch(db);
  return {
    db,
    ids,
    bus,
    products: new InMemoryProductRepository(db, ids, bus),
    categories: new InMemoryCategoryRepository(db),
    collections: new InMemoryCollectionRepository(db),
    search,
    organizationId: WELL_KNOWN.organizationA,
    otherOrganizationId: WELL_KNOWN.organizationB,
  };
}

describeContract(
  'ProductRepository',
  () => {
    const w = wiring();
    return {
      repository: w.products,
      ids: w.ids,
      organizationId: w.organizationId,
      otherOrganizationId: w.otherOrganizationId,
      publishedEventNames: () => w.bus.published.map((e) => e.name),
    };
  },
  productRepositoryContract,
  'in-memory',
);

describeContract(
  'CategoryRepository',
  () => {
    const w = wiring();
    return {
      categories: w.categories,
      products: w.products,
      ids: w.ids,
      organizationId: w.organizationId,
      otherOrganizationId: w.otherOrganizationId,
    };
  },
  categoryRepositoryContract,
  'in-memory',
);

describeContract(
  'CollectionRepository',
  async () => {
    const w = wiring();
    const productIds: ProductId[] = [];
    for (const slug of ['one', 'two']) {
      const product = unwrapOrThrow(
        Product.create({
          id: w.ids.next<'ProductId'>(),
          organizationId: w.organizationId,
          details: aDetails({ name: slug, slug }),
          status: 'active',
          hasVariants: false,
          optionAxes: [],
          variants: [aVariantDraft({ sku: slug.toUpperCase() })],
          media: [],
          newVariantId: () => w.ids.next<'VariantId'>(),
          newMediaId: () => w.ids.next(),
          actorId: WELL_KNOWN.ownerA,
          now: w.db.clock.now(),
        }),
      );
      await w.products.insert(product);
      productIds.push(product.id);
    }
    return {
      collections: w.collections,
      ids: w.ids,
      organizationId: w.organizationId,
      otherOrganizationId: w.otherOrganizationId,
      productIds,
    };
  },
  collectionRepositoryContract,
  'in-memory',
);

describeContract(
  'ProductSearch',
  () => {
    const w = wiring();
    return {
      search: w.search,
      barcodes: w.search,
      products: w.products,
      ids: w.ids,
      organizationId: w.organizationId,
      otherOrganizationId: w.otherOrganizationId,
    };
  },
  productSearchContract,
  'in-memory',
);

describeContract(
  'SpreadsheetCodec',
  () => new CsvSpreadsheetCodec(),
  spreadsheetCodecContract,
  'csv',
);
