# catalog brief

Wave 1 · `@pravah/catalog` · migration `20261021010800_catalog.sql` · pgTAP `supabase/tests/catalog.sql` · LLD `docs/modules/catalog.md` · ADR range 0060-0062

## Scope (SPEC: Products and services; Showcase and storefront (product side); Bulk import/export)

Products and services with variants (option axes like size/color → variant rows with SKU, barcode, prices), HSN/SAC and tax rate, pricing (MRP, selling, cost, wholesale tiers by min quantity), units (kernel `UnitCode`), images and video (file ids from files module), rich description, tags, nested categories (per organization, plus the platform taxonomy keys), custom attributes, per-product "publish to marketplace" switch, featured flag, collections (manual + scheduled visibility window), bulk CSV/Excel import with validation preview and bulk edit, export. Entitlement: `products` limit (Starter 50).

## Depends on

Foundation, files (file ids only; no FK to `files` to keep waves independent: store `uuid` and validate in the use case through the files module's query port `FileLookup` that you define and files implements—or simply accept ids). Consumed by: inventory, sales, purchasing, marketplace, orders, rewards (product/category facts), reviews.

## Public API (minimum)

- Domain: `Product` aggregate (type product|service, status draft|active|archived, variants, pricing, tax: `hsnSac`, `taxRateBasisPoints`, `cess`, `isTaxInclusive`; invariants: selling ≤ MRP when MRP set, unique SKU per org, at least one variant (default variant when no options), publish requires at least one image for marketplace), `Category` tree (materialised path, max depth 4), `Collection` (products, visibility window, sortOrder), `PriceTier`.
- Ports: `ProductRepository`, `CategoryRepository`, `CollectionRepository`, `ProductSearch` (internal search for POS/dashboards: trigram on name/sku/barcode), `BarcodeLookup`.
- Use cases: `CreateProduct` (limit check `products`), `UpdateProduct` (version), `ArchiveProduct`, `SetVariants`, `SetPricing`, `UploadMedia` (attach file ids, reorder, primary), `PublishToMarketplace`/`Unpublish` (emits `ProductPublished`/`ProductUnpublished`; publish requires feature `marketplace.showcase` for featured/collections, basic listing allowed on Starter), `FeatureProduct`, `CreateCategory`/`MoveCategory`/`DeleteCategory` (reassign products), `CreateCollection`/`UpdateCollection`/`ScheduleCollection`, `ImportProducts` (preview + commit; CSV columns documented; Excel via a `SpreadsheetCodec` port with CSV implementation now and `TODO(later-xlsx-codec)`), `ExportProducts`, `BulkEdit` (price %, tax rate, category, tags for selected ids), `LookupByBarcode`, `SearchProducts` (POS), `ListProducts` (filters, keyset), `GetProduct`.
- `ProductSnapshot` value object (id, variantId, name, sku, hsnSac, unit, taxRateBasisPoints, cess, isTaxInclusive, sellingPrice, mrp, costPrice, categoryId, categoryPath) + `getSnapshots(orgId, variantIds)` query used by sales/purchasing/orders to freeze product data on documents.
- Contracts: `ProductDto`, `ProductInput`, `VariantInput`, `PricingInput`, `CategoryDto`, `CollectionDto`, `ImportPreviewDto`, `ProductSnapshotDto`.

## Tables

- `product_categories` (id, organization_id, parent_id, name, slug, path ltree-like text, depth, sort_order, image_file_id, platform_category_key, version, audit, deleted_at; unique (organization_id, parent_id, slug)).
- `products` (id, organization_id, type, name, slug, description, status, category_id, tags text[], hsn_sac, tax_rate_bp int, cess_bp int, is_tax_inclusive, unit, has_variants, option_axes jsonb, attributes jsonb, is_published, is_featured, published_at, primary_image_file_id, search tsvector generated, version, audit, deleted_at; unique (organization_id, slug)).
- `product_variants` (id, product_id, organization_id, name, options jsonb, sku, barcode, mrp_minor, selling_minor, cost_minor, wholesale_tiers jsonb [{minQty, priceMinor}], currency, is_default, is_active, track_inventory bool, reorder_level_scaled, version, audit; unique (organization_id, sku) where sku not null; unique barcode similar).
- `product_media` (id, product_id, organization_id, file_id, kind image|video, sort_order, alt_text, is_primary).
- `product_collections` (id, organization_id, name, slug, description, visible_from, visible_until, sort_order, is_featured, cover_file_id, version, audit) + `product_collection_items` (collection_id, product_id, sort_order).

## RLS

`product.view` read (members); `product.manage` write; `product.publish` for publish flags (enforce in SQL function). Public (anon) reads of published products are **not** done on these tables: marketplace builds public read models; keep RLS member-only.

## SQL functions

- `catalog_set_published(p_product_id, p_published bool, p_featured bool)` (permission `product.publish`, requires media when publishing, appends events).
- `catalog_import(p_org, p_rows jsonb, p_mode preview|commit)` returning per-row results (dedupe by sku).
- `catalog_bulk_edit(p_org, p_ids uuid[], p_patch jsonb)`.
- `catalog_count_products(p_org)` (used by billing usage).

## Tests

Invariants (MRP, SKU uniqueness, default variant), category path maintenance on move, collection visibility with FixedClock, import validation matrix, snapshot immutability, publish rules. pgTAG: isolation for all tables, publish function requires permission and media, import dedupe, unique SKU constraint.
