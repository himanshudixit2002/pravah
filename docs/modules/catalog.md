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
| | tax: HSN 4/6/8 digits (never chapter 99) for goods, SAC `99xxxx` for services, rate and cess 0-10 000 bp | `validateTax`, column checks, `products_hsn_sac_matches_type` (every write path; reported as `CATALOG_INVALID_TAX`) |
| | at least one active variant; exactly one active default; a product without options has exactly one variant and no option values; option variants name one value of every axis in the axis spelling, with a unique combination (1-3 axes with unique names and 1-50 unique values, ≤ 100 active variants) | `buildVariants`; `app.catalog_check_variants` on the stored rows after every save (`app.catalog_write_variants`) and import write; partial unique index `product_variants_one_default_idx` |
| | variant identity is the id: a draft with an id updates that variant, a draft without one is a new variant (even with a known SKU), variants left out retire; one payload entry per id, and only ids of this product | `buildVariants` (`CATALOG_DUPLICATE_VARIANT`, `CATALOG_VARIANT_NOT_FOUND`), `app.catalog_write_variants` (same codes instead of collapsing or dropping rows) |
| | variants come back in one canonical order from both adapters: active ones by the position of their values on the axes (axis by axis), retired ones after them, ties by creation time and id (rows of one save share `created_at`) | `orderVariants` in `buildVariants` and `toProductProps` |
| | SKU and barcode unique per organization among active variants (retired variants keep theirs for history) | `checkProductUnique`, partial unique indexes on `(organization_id, sku)` / `(organization_id, barcode)` |
| | selling ≤ MRP when MRP set, also for every wholesale tier; prices non-negative; ≤ 10 tiers with strictly increasing whole quantities; amounts and tier quantities ≤ 2^53 − 1 so they stay exact as JSON numbers | `validatePricing` (`MAX_PRICE_MINOR_UNITS`), `product_variants_selling_within_mrp`, `product_variants_tiers_within_mrp`, `product_variants_tiers_valid` (`app.catalog_tiers_valid`), `product_variants_amounts_safe`; the import preview flags oversized amounts |
| | ≤ 12 media, unique file ids, at most one primary and it is an image; a published product keeps an image; one payload entry per media id, ids of this product only | `buildMedia`, `product_media_one_primary_idx`, `product_media_primary_is_image`, `app.catalog_write_media` (`CATALOG_INVALID_MEDIA`) |
| | publish needs `status = active` and an image; featured needs published; `published_at` set iff published (leaving the marketplace clears it); archived ⇔ `deleted_at` set; leaving `active` unpublishes; publish flags are never set by a direct insert or update | `Product.publish`/`dropPublication`, column checks `products_published_requires_active`, `products_featured_requires_published`, `products_published_at_consistent`, `products_archived_consistent`, insert/update trigger `app.catalog_protect_publish_columns` |
| | every reference stays inside the organization: a variant, media item or collection item belongs to a product of its own organization, a product's category and a category's parent too | composite foreign keys onto `unique (organization_id, id)` of `products`, `product_categories` and `product_collections` (`*_same_org_fkey`, reported as `*_NOT_FOUND`) |
| `Category` (`src/domain/category.ts`) | name 1-120, slug unique per `(organization, parent)` (root parents included), `path` = ids root→node, `depth = 1..4`, no cycles on move, a move never pushes a descendant past level 4; `path`/`depth` derive from the live parent of the same organization, and only `catalog_move_category` re-parents (it re-paths the subtree); tree writes of one organization are serialised | `Category.create`, `planMove`, unique index with `nulls not distinct`, `depth` check, trigger `app.catalog_guard_category_tree`, advisory lock `app.catalog_lock_category_tree` (inserts, moves, deletes), `catalog_move_category` |
| `Collection` (`src/domain/collection.ts`) | name 1-120, slug unique per organization, `visibleUntil > visibleFrom`, ≤ 500 products (deduplicated, ordered), visible iff window contains now and not deleted | `Collection.create`, `product_collections_window_valid`, `catalog_save_collection` |
| `ProductSnapshot` (`src/domain/product-snapshot.ts`) | deeply frozen value: product id, variant id, names, SKU, barcode, HSN/SAC, unit, tax facts, selling/MRP/cost, tiers, category id and name path | `Object.freeze` in the constructor; `app.catalog_snapshot_json` |
| `PriceTier` | `minQuantity` positive safe integer, price ≤ MRP | `validatePricing`, `app.catalog_tiers_valid` |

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
- `BarcodeLookup.lookup(org, code)`: exact barcode, else exact SKU, of an active variant of an active
  product, as a snapshot. Barcodes and SKUs are each unique per organization, but one variant's
  barcode may be another's SKU: the barcode wins (the scanner reads barcodes).
- `SpreadsheetCodec.parse/serialize(format)`: `CsvSpreadsheetCodec` (RFC 4180, header
  normalisation); `xlsx` returns `CATALOG_UNSUPPORTED_FORMAT` until `TODO(later-xlsx-codec)`.
- `FileLookup.existing(org, fileIds)`: the files module implements it; `AcceptAllFileLookup` is the
  default, `InMemoryFileLookup` the test double.

Adapters: `InMemory*` over a shared `InMemoryCatalogDatabase` (same rules as the SQL, events to the
injected `EventPublisher`) and `Supabase*` (rows through Zod row schemas in
`infrastructure/supabase/rows.ts`, multi-table writes through `supabase.rpc`). The Supabase adapters
and `createSupabaseCatalog` take a `CatalogClient`: a real `SupabaseClient` or any `CatalogClientLike`,
the structural slice of supabase-js they call (the identity-access pattern, so no query-builder
generic is instantiated: TS2589). Contract suites in `infrastructure/__contracts__` run against the
in-memory adapters; the Supabase adapters are tested for query building, payload shapes and error
mapping with a scripted `CatalogClientLike`, plus one test that hands a real `createClient(...)` to
the factory and walks every step of the chain they use. The contract suites import Vitest, so they
are not exported (wave-1 rule); `src/public-api.test.ts` proves the entry point loads with
`@pravah/testing` and `fast-check` unavailable.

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
| `BulkEdit` | `product.manage`; added tags valid (else the whole request fails) | per-product outcomes (`updated` / `skipped` + reason); tags compared in their stored form (`normalizeTag`) |
| `GetProduct`, `ListProducts`, `SearchProducts`, `LookupByBarcode`, `GetProductSnapshots`, `ListCategories`, `GetCollection`, `ListCollections` | `product.view` | read models |

Composition: `createCatalogModule(deps)`, `createInMemoryCatalog(options)`, `createSupabaseCatalog(options)`;
`createCatalogTestKit()` wires a fixed clock, sequential ids, an event bus harness
(`CatalogTestHarness`), `FakeEntitlementService` and `InMemoryFileLookup` for tests of this and other
modules. The kit is public API that runtime code can load, so it is built from runtime packages only
(no `@pravah/testing`, which loads Vitest); its tenants `TEST_ORGANIZATION_A/B` and owners
`TEST_OWNER_A/B` equal `WELL_KNOWN` in `@pravah/testing`, so tests can mix both.

### Import column contract

`sku*`, `name*`, `product_ref` (groups variant rows; defaults to the SKU), `type`, `unit`,
`category` ("Food > Tea", must exist), `hsn_sac`, `tax_rate` (%), `cess` (%), `tax_inclusive`,
`mrp`, `selling_price*`, `cost_price`, `currency`, `barcode`, `tags` (`|`-separated), `description`,
`track_inventory`, `reorder_level`, `options` ("Size=M|Color=Red"), `variant_name`, `status`.
Rows are matched to products by SKU: an existing SKU updates its variant, a new SKU on a group whose
other SKUs exist becomes a new variant, a group with no known SKU becomes a product. A group whose
SKUs belong to several products is refused (`SKU_IN_OTHER_PRODUCT`); rows without options cannot
update a product that has options (`OPTIONS_REQUIRED`). The file has no tier or default column, so an
updated variant keeps its wholesale tiers and its default flag (an MRP below a kept tier, or a row
that switches the currency of a tiered variant, is an error row); a product that switches to options
retires its old variants and the first row of the file becomes the default. Options are stored in the
spelling of the (merged) axes and unnamed option variants are named after their options, exactly as
`buildVariants` writes them, and the result must pass the same structural rules (repeated
combinations or kept variants without a value for a new axis are error rows). Both adapters follow
these rules. Export writes the same columns.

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
`products`, `product_categories` and `product_collections` carry `unique (organization_id, id)`, the
target of the composite same-organization foreign keys (and available to other modules for the same
purpose). RLS: `*_select_members` (`app.has_permission(organization_id, 'product.view')` or platform
admin, the key the use cases check: a member without it, such as an accountant, sees no catalog rows
or costs) and `*_write_managers` (`app.has_permission(organization_id, 'product.manage')`) on all six
tables; anonymous reads are never served from these tables. Publish flags are guarded on insert and
update by `app.catalog_protect_publish_columns` (only `catalog_set_published`, the save/import/bulk
functions' unpublish-on-deactivate, or the service role may set them). Category paths are guarded by
`app.catalog_guard_category_tree`.

SQL functions (all `security definer`, `CODE: message` errors, permission via `app.catalog_require`):
`catalog_save_product(p_product, p_expected_version, p_changed_fields, p_correlation_id, p_idempotency_key)`
(a keyed create takes a transaction advisory lock on organization + key, so a concurrent retry waits
and then returns the first product),
`catalog_set_published(p_product_id, p_published, p_featured, p_correlation_id)` (resolves the tenant
and checks the caller before locking the row; another organization's product is reported as not
found),
`catalog_import(p_org, p_rows, p_mode, p_correlation_id)` (per-group sub-transactions, per-row results),
`catalog_bulk_edit(p_org, p_ids, p_patch, p_correlation_id)` (per-product sub-transactions),
`catalog_count_products(p_org)`, `catalog_move_category`, `catalog_delete_category` (both take the
tree lock), `catalog_save_collection`. Read functions run as `security invoker` so RLS applies:
`catalog_list_products(p_org, p_filter, p_sort, p_limit, p_cursor)` (refuses an unknown sort; a name
cursor carries the raw name, lowered with the same `lower()` the sort uses), `catalog_search`,
`catalog_lookup_barcode`, `catalog_snapshots`. Anonymous callers are refused inside every write
function (`app.catalog_is_anonymous`, also for the `anon` role without a JWT), on top of the revoked
`EXECUTE`. Helpers live in `app.catalog_*`: `catalog_check_variants`, `catalog_write_variants`,
`catalog_write_media`, `catalog_import_group` and the tree lock are not executable by API roles; the
pure ones (`catalog_tiers_valid`, `catalog_tiers_within`, `catalog_canonical_options`,
`catalog_variant_name`, `catalog_merge_axes`, ...) are.

### Grants

Supabase's default privileges grant `EXECUTE` on every new public function, and every privilege on
every new table, to `anon`, `authenticated` and `service_role` directly (not through `PUBLIC`), so
everything is revoked by name and granted back to exactly its callers. The pgTAP grant matrix lists
every `catalog_*` function in `public` and `app` (an unlisted one fails) and checks the table
privileges.

| Object | anon | authenticated | service_role |
| --- | --- | --- | --- |
| the twelve `public.catalog_*` functions | no (also refused inside) | execute (permissions checked inside) | execute (service context) |
| `app.catalog_require`, `catalog_free_product_slug`, `catalog_category_name_path`, `catalog_product_json`, `catalog_collection_json`, `catalog_snapshot_json` | no | execute (the invoker read functions call them on rows RLS let through) | execute |
| write helpers, the tree lock, `catalog_is_anonymous` and the guard triggers | no | no | no |
| pure helpers (`catalog_slugify`, `catalog_error_code`, tier, option and search-vector helpers) | execute (PUBLIC: constraints and the generated column use them) | execute | execute |
| all six tables | none | select, insert, update, delete (the operations the policies govern) | all (bypasses RLS) |

## Concurrency and idempotency

| Write | Guard |
| --- | --- |
| Product update, publish, bulk edit, import of an existing product | `select ... for update` on the product row; updates carry `p_expected_version` (`CONFLICT` when stale) |
| Keyed create (`idempotencyKey`) | advisory lock on organization + key, then `app.idempotency_lookup`/`store`: a concurrent retry returns the first product |
| Category insert, move, delete | one advisory lock per organization tree: crossing moves cannot build a cycle, and a node created under a moving or deleted subtree sees its final state |
| SKU, barcode, slug | partial unique indexes; a losing writer gets `CATALOG_SKU_TAKEN` / `CATALOG_BARCODE_TAKEN` / `CATALOG_SLUG_TAKEN` (an import group or bulk-edit product becomes an error row / skip) |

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
- Same-organization references: `unique (organization_id, id)` on `products`, `product_categories` and
  `product_collections` lets other modules declare composite foreign keys that cannot cross tenants.

## Open items

- `TODO(later-xlsx-codec)`: Excel import/export behind `SpreadsheetCodec`.
