# catalog

Wave 1 · `@pravah/catalog` · migration `20261021010800_catalog.sql` · pgTAP `supabase/tests/catalog.sql` · ADR range 0060-0062 (none needed yet)

## Responsibilities

- Products and services: variants from up to three option axes (size, colour, ...), SKU and barcode,
  HSN/SAC code and GST rate (basis points) with cess and tax-inclusive flag, pricing (MRP, selling,
  cost, wholesale tiers by minimum quantity) in integer minor units, units (`UnitCode` from the
  kernel), images and video (file ids from the files module), rich description, tags, custom
  attributes.
- Categories: a per-organization tree (materialised path, at most four levels) with optional keys
  into the platform taxonomy.
- Showcase: the per-product "publish to marketplace" switch, the featured flag and curated
  collections with a visibility window.
- Bulk work: CSV import with a validation preview and commit, export in the same column contract,
  bulk edit (price %, tax, category, tags, status) over a selection.
- The `ProductSnapshot` other modules freeze onto documents (sales, purchasing, orders) and the POS
  read models (trigram search, barcode lookup).

Not responsible for: stock (inventory), public read models for the marketplace (marketplace builds
them from `ProductPublished`/`ProductUpdated`), file bytes (files), plan rules (billing-plans is
consumed through `EntitlementService`), Excel files (`TODO(later-xlsx-codec)`).

## Entities and invariants

| Entity | Invariants | Where enforced |
| --- | --- | --- |
| `Product` (aggregate, `src/domain/product.ts`) | name 1-200, slug unique per organization, description ≤ 20 000, ≤ 30 tags (lower-case words), ≤ 50 attributes | `validateDetails`, `products` checks + unique `(organization_id, slug)` |
| | tax: HSN 4/6/8 digits for goods, SAC `99xxxx` for services, rate and cess 0-10 000 bp | `validateTax`, column checks |
| | at least one active variant; exactly one active default; a product without options has exactly one variant; option variants cover every axis with a unique combination (≤ 3 axes, ≤ 100 variants) | `buildVariants`, `app.catalog_write_variants`, partial unique index `product_variants_one_default_idx` |
| | SKU and barcode unique per organization among active variants (retired variants keep theirs for history) | `checkProductUnique`, partial unique indexes on `(organization_id, sku)` / `(organization_id, barcode)` |
| | selling ≤ MRP when MRP set (also for wholesale tiers); prices non-negative; tiers strictly increasing in quantity | `validatePricing`, `product_variants_selling_within_mrp` |
| | ≤ 12 media, unique file ids, at most one primary and it is an image; a published product keeps an image | `buildMedia`, `product_media_one_primary_idx`, `product_media_primary_is_image` |
| | publish needs `status = active` and an image; featured needs published; archived ⇔ `deleted_at` set; leaving `active` unpublishes | `Product.publish`, column checks `products_published_requires_active`, `products_featured_requires_published`, `products_archived_consistent`, trigger `app.catalog_protect_publish_columns` |
| `Category` (`src/domain/category.ts`) | name 1-120, slug unique per `(organization, parent)` (root parents included), `path` = ids root→node, `depth = 1..4`, no cycles on move, a move never pushes a descendant past level 4 | `Category.create`, `planMove`, unique index with `nulls not distinct`, `depth` check, `catalog_move_category` |
| `Collection` (`src/domain/collection.ts`) | name 1-120, slug unique per organization, `visibleUntil > visibleFrom`, ≤ 500 products (deduplicated, ordered), visible iff window contains now and not deleted | `Collection.create`, `product_collections_window_valid`, `catalog_save_collection` |
| `ProductSnapshot` (`src/domain/product-snapshot.ts`) | deeply frozen value: product id, variant id, names, SKU, barcode, HSN/SAC, unit, tax facts, selling/MRP/cost, tiers, category id and name path | `Object.freeze` in the constructor; `app.catalog_snapshot_json` |
| `PriceTier` | `minQuantity` positive integer, price ≤ MRP | `validatePricing` |

The `products` plan limit (Starter 50) counts live (non-archived) products: `CreateProduct`,
`RestoreProduct` and `ImportProducts` (for the products a commit would create) call
`ensureRemaining`; `catalog_count_products` and `app.billing_count('products')` read the same rows.
Featured products and collections need the `marketplace.showcase` feature; a basic listing does not.

## Ports (`src/domain/ports.ts`)

- `ProductRepository`: `insert` (idempotency key), `save` (version), `setPublished`, `findById`,
  `findByIds`, `slugExists`, `list` (filters + keyset), `count`, `snapshots`, `importProducts`
  (preview | commit), `bulkEdit`. `insert`/`save`/`setPublished`/`importProducts`/`bulkEdit` are units
  of work: the adapter appends the events the aggregate collected with the write (ADR-0051).
- `CategoryRepository`: `insert`, `save`, `findById`, `listAll` (ordered by path), `slugExists`,
  `move` (subtree re-path), `remove` (soft-delete subtree + reassign products).
- `CollectionRepository`: `insert`, `save`, `findById`, `list({ visibleAt })`, `slugExists`.
- `ProductSearch.search(org, query, { limit, includeDraft })`: trigram match on name, variant name,
  SKU and barcode; exact 1, prefix 0.9, substring 0.5, similarity ≥ 0.3 capped at 0.89.
- `BarcodeLookup.lookup(org, code)`: exact barcode or SKU of an active variant of an active product,
  as a snapshot.
- `SpreadsheetCodec.parse/serialize(format)`: `CsvSpreadsheetCodec` (RFC 4180, header
  normalisation); `xlsx` returns `CATALOG_UNSUPPORTED_FORMAT` until `TODO(later-xlsx-codec)`.
- `FileLookup.existing(org, fileIds)`: the files module implements it; `AcceptAllFileLookup` is the
  default, `InMemoryFileLookup` the test double.

Adapters: `InMemory*` over a shared `InMemoryCatalogDatabase` (same rules as the SQL, events to the
injected `EventPublisher`) and `Supabase*` (rows through Zod row schemas in
`infrastructure/supabase/rows.ts`, multi-table writes through `supabase.rpc`). Contract suites in
`infrastructure/__contracts__` run against the in-memory adapters; the Supabase adapters are tested
for query building, payload shapes and error mapping with a scripted fake client.

## Use cases (`src/application`)

| Use case | Guard | Effect |
| --- | --- | --- |
| `CreateProduct` | `product.manage`, limit `products`, category and file ids exist | slug derived/unique, aggregate built, `insert` (idempotency key) |
| `UpdateProduct` | `product.manage`, version | patches details, draft ↔ active through the state machine (`ProductUpdated`, `ProductUnpublished` when deactivated) |
| `ArchiveProduct` / `RestoreProduct` | `product.manage`, version; restore re-checks the limit | archive unpublishes and soft-deletes; restore returns a draft |
| `SetVariants` | `product.manage`, version | replaces axes and variants; omitted variants retire |
| `SetPricing` | `product.manage`, version | reprices active variants |
| `UploadMedia` | `product.manage`, version, file ids exist | ordered media, primary image |
| `PublishToMarketplace` | `product.publish`; featured needs `marketplace.showcase` | `ProductPublished` (or featured toggle) through `catalog_set_published` |
| `UnpublishProduct` / `FeatureProduct` | `product.publish` (+ feature for featuring) | `ProductUnpublished` / `ProductUpdated(isFeatured)` |
| `CreateCategory` / `UpdateCategory` / `MoveCategory` / `DeleteCategory` | `product.manage` | tree maintenance; delete reassigns products |
| `CreateCollection` / `UpdateCollection` / `ScheduleCollection` / `DeleteCollection` | `product.manage`, `marketplace.showcase` to create | collection + ordered items |
| `ImportProducts` | `product.manage`; commit needs zero errors and the limit for new products | parse, validate (matrix), group by `product_ref`, dedupe SKUs, resolve category trails, preview or commit |
| `ExportProducts` | `product.view` | one row per active variant in the import contract |
| `BulkEdit` | `product.manage` | per-product outcomes (`updated` / `skipped` + reason) |
| `GetProduct`, `ListProducts`, `SearchProducts`, `LookupByBarcode`, `GetProductSnapshots`, `ListCategories`, `GetCollection`, `ListCollections` | `product.view` | read models |

Composition: `createCatalogModule(deps)`, `createInMemoryCatalog(options)`, `createSupabaseCatalog(options)`;
`createCatalogTestKit()` wires fixed clock, sequential ids, the harness bus, `FakeEntitlementService`
and `InMemoryFileLookup` for tests of this and other modules.

### Import column contract

`sku*`, `name*`, `product_ref` (groups variant rows; defaults to the SKU), `type`, `unit`,
`category` ("Food > Tea", must exist), `hsn_sac`, `tax_rate` (%), `cess` (%), `tax_inclusive`,
`mrp`, `selling_price*`, `cost_price`, `currency`, `barcode`, `tags` (`|`-separated), `description`,
`track_inventory`, `reorder_level`, `options` ("Size=M|Color=Red"), `variant_name`, `status`.
Rows are matched to products by SKU: an existing SKU updates its variant, a new SKU on a group whose
other SKUs exist becomes a new variant, a group with no known SKU becomes a product. A group whose
SKUs belong to several products is refused (`SKU_IN_OTHER_PRODUCT`); rows without options cannot
update a product that has options (`OPTIONS_REQUIRED`). Export writes the same columns.

## State machine

```mermaid
stateDiagram-v2
  [*] --> draft: CreateProduct(status=draft)
  [*] --> active: CreateProduct(status=active)
  draft --> active: activate (UpdateProduct / BulkEdit / import)
  active --> draft: deactivate (unpublishes)
  draft --> archived: ArchiveProduct
  active --> archived: ArchiveProduct (unpublishes)
  archived --> draft: RestoreProduct (limit re-checked)
  state active {
    [*] --> unpublished
    unpublished --> published: PublishToMarketplace (image required)
    published --> unpublished: UnpublishProduct
    published --> featured: FeatureProduct (marketplace.showcase)
    featured --> published: FeatureProduct(false)
  }
```

## Main flow

```mermaid
sequenceDiagram
  participant UI as Dashboard
  participant UC as PublishToMarketplaceUseCase
  participant E as EntitlementService
  participant R as SupabaseProductRepository
  participant DB as Postgres
  UI->>UC: execute({ productId, featured }, ctx)
  UC->>UC: requirePermission(product.publish), requireOrganization
  opt featured
    UC->>E: can(org, marketplace.showcase)
  end
  UC->>R: findById(org, productId)
  R->>DB: select *, product_variants(*), product_media(*) (RLS)
  UC->>UC: product.publish(featured, meta) → status active? image? collects ProductPublished
  UC->>R: setPublished(product)
  R->>DB: rpc catalog_set_published → permission, media check, flags, app.append_event(ProductPublished)
  R-->>UC: product row (version bumped)
  UC-->>UI: ProductDto
```

## Tables and RLS

| Table | Purpose | Notable indexes |
| --- | --- | --- |
| `product_categories` | tree nodes (`path`, `depth`, `platform_category_key`, soft delete) | unique `(organization_id, parent_id, slug) nulls not distinct` (live), `(organization_id, path text_pattern_ops)` |
| `products` | product facts, tax, flags, `option_axes`, `attributes`, generated `search` tsvector | `(organization_id, created_at desc, id desc)`, `(… updated_at …)`, `(organization_id, lower(name), id)`, category, published, gin tags/search/name trigram |
| `product_variants` | SKU, barcode, prices (`*_minor` + `currency`), `wholesale_tiers`, `is_default`, `is_active`, `reorder_level_scaled` | partial unique SKU, barcode, one default; trigram on sku/barcode |
| `product_media` | file ids with kind, order, alt text, primary | unique `(product_id, file_id)`, one primary |
| `product_collections` / `product_collection_items` | collections with window and ordered items | unique live slug per organization, `(organization_id, sort_order, name)` |

Every table: `organization_id`, audit columns, `version` where editable, `app.add_standard_triggers`.
RLS: `*_select_members` (`app.is_member` or platform admin) and `*_write_managers`
(`app.has_permission(organization_id, 'product.manage')`) on all six tables; anonymous reads are
never served from these tables. Publish flags are guarded by `app.catalog_protect_publish_columns`
(only `catalog_set_published`, the save/import/bulk functions' unpublish-on-deactivate, or the
service role may change them).

SQL functions (all `security definer`, `CODE: message` errors, permission via `app.catalog_require`):
`catalog_save_product(p_product, p_expected_version, p_changed_fields, p_correlation_id, p_idempotency_key)`,
`catalog_set_published(p_product_id, p_published, p_featured, p_correlation_id)`,
`catalog_import(p_org, p_rows, p_mode, p_correlation_id)` (per-group sub-transactions, per-row results),
`catalog_bulk_edit(p_org, p_ids, p_patch, p_correlation_id)` (per-product sub-transactions),
`catalog_count_products(p_org)`, `catalog_move_category`, `catalog_delete_category`,
`catalog_save_collection`. Read functions run as `security invoker` so RLS applies:
`catalog_list_products(p_org, p_filter, p_sort, p_limit, p_cursor)`, `catalog_search`,
`catalog_lookup_barcode`, `catalog_snapshots`. Helpers live in `app.catalog_*`.

## Events

Published: `ProductPublished` v1, `ProductUnpublished` v1, `ProductUpdated` v1 (`changedFields`:
`name`, `slug`, `description`, `category`, `tags`, `tax`, `unit`, `attributes`, `type`, `status`,
`variants`, `pricing`, `media`, `isFeatured`, or `import`). Consumed: none. Events are appended by the
SQL functions in the same transaction as the write; the in-memory repositories publish to the
injected bus in the same call.

## Extension points

- `FileLookup`: wire the files module's adapter in the composition root to validate media ids.
- `SpreadsheetCodec`: add an xlsx adapter (`TODO(later-xlsx-codec)` in `src/domain/ports.ts` and `src/infrastructure/csv-codec.ts`).
- `ProductSearch`/`BarcodeLookup`: a dedicated engine can replace `SupabaseProductSearch` (ADR-0014).
- `ProductSnapshot` + `GetProductSnapshotsQuery`: sales, purchasing and orders freeze lines through it.
- `platform_category_key`: marketplace category landing pages map organization categories to the platform taxonomy.

## Open items

- `TODO(later-xlsx-codec)`: Excel import/export behind `SpreadsheetCodec`.
