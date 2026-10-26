-- =============================================================================
-- catalog: products with variants, pricing, tax and media; nested categories (materialised
-- path, depth <= 4); curated collections with visibility windows; tenant RLS; SQL functions for
-- every multi-table write (save product, publish, import, bulk edit, category move/delete,
-- collection save) and for the read models the dashboard and POS need (list, search, barcode,
-- snapshots, count). See docs/modules/catalog.md and ADR-0051 (write adapters own event append).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
-- Immutable wrapper so the products.search generated column can index name + tags.
create or replace function app.catalog_search_vector(p_name text, p_tags text[]) returns tsvector
language sql immutable as $$
  select to_tsvector('simple', coalesce(p_name, '') || ' ' || coalesce(array_to_string(p_tags, ' '), ''))
$$;

-- Wholesale tiers are [{"minQty": 10, "priceMinor": 9500}]: at most ten, whole positive quantities in
-- strictly increasing order, whole non-negative prices; quantities and prices stay exact as JSON
-- numbers (2^53 - 1). The shape validatePricing enforces in TS.
create or replace function app.catalog_tiers_valid(p_tiers jsonb) returns boolean
language plpgsql immutable as $$
declare
  v_tier jsonb;
  v_previous numeric := 0;
  v_qty numeric;
  v_price numeric;
begin
  if p_tiers is null or jsonb_typeof(p_tiers) <> 'array' or jsonb_array_length(p_tiers) > 10 then
    return false;
  end if;
  for v_tier in select * from jsonb_array_elements(p_tiers) loop
    if jsonb_typeof(v_tier) <> 'object' or jsonb_typeof(v_tier -> 'minQty') is distinct from 'number'
       or jsonb_typeof(v_tier -> 'priceMinor') is distinct from 'number' then
      return false;
    end if;
    v_qty := (v_tier ->> 'minQty')::numeric;
    v_price := (v_tier ->> 'priceMinor')::numeric;
    if v_qty <> trunc(v_qty) or v_qty <= v_previous or v_qty > 9007199254740991
       or v_price <> trunc(v_price) or v_price < 0 or v_price > 9007199254740991 then
      return false;
    end if;
    v_previous := v_qty;
  end loop;
  return true;
end $$;

-- No wholesale price may exceed the MRP printed on the pack (selling <= MRP extends to every tier).
create or replace function app.catalog_tiers_within(p_tiers jsonb, p_mrp bigint) returns boolean
language sql immutable as $$
  select p_mrp is null or not exists (
    select 1
    from jsonb_array_elements(case when jsonb_typeof(p_tiers) = 'array' then p_tiers else '[]'::jsonb end) t(x)
    where case when jsonb_typeof(t.x -> 'priceMinor') = 'number' then (t.x ->> 'priceMinor')::numeric > p_mrp else false end)
$$;

-- normalizeOptions in SQL: maps option names and values onto the spelling of the axes, comparing
-- trimmed and case-insensitively. Null when an axis has no value, a value is not on its axis or an
-- option names no axis.
create or replace function app.catalog_canonical_options(p_options jsonb, p_axes jsonb) returns jsonb
language sql immutable as $$
  select case
    when jsonb_typeof(p_options) is distinct from 'object' or jsonb_typeof(p_axes) is distinct from 'array' then null
    when (select count(*) from jsonb_object_keys(p_options)) <> jsonb_array_length(p_axes) then null
    else (
      select case when bool_or(c.value is null) then null else coalesce(jsonb_object_agg(c.name, c.value), '{}'::jsonb) end
      from (
        select a ->> 'name' as name,
          (select v from jsonb_array_elements_text(case when jsonb_typeof(a -> 'values') = 'array' then a -> 'values' else '[]'::jsonb end) v
           where lower(trim(v)) = (select lower(trim(e.value)) from jsonb_each_text(p_options) e
                                   where lower(trim(e.key)) = lower(trim(a ->> 'name')) limit 1)
           limit 1) as value
        from jsonb_array_elements(p_axes) a
      ) c)
  end
$$;

-- "M / Red": the name variantNameFromOptions derives for a variant without one.
create or replace function app.catalog_variant_name(p_options jsonb, p_axes jsonb) returns text
language sql immutable as $$
  select string_agg(coalesce(p_options ->> (t.a ->> 'name'), ''), ' / ' order by t.i)
  from jsonb_array_elements(p_axes) with ordinality as t(a, i)
$$;

create table public.product_categories (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  parent_id uuid,
  name text not null check (length(name) between 1 and 120),
  slug text not null check (length(slug) <= 120 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  -- ids from the root to this node joined by "/": a subtree is one prefix match. Derived from the
  -- parent by the trigger app.catalog_guard_category_tree, never trusted from the writer.
  path text not null,
  depth integer not null check (depth between 1 and 4),
  sort_order integer not null default 0,
  image_file_id uuid,
  -- key into the platform taxonomy (marketplace category pages); null for custom nodes
  platform_category_key text,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz,
  -- target of the composite foreign keys below and on products: references never cross tenants
  constraint product_categories_organization_id_id_key unique (organization_id, id),
  constraint product_categories_parent_same_org_fkey foreign key (organization_id, parent_id)
    references public.product_categories (organization_id, id)
);
comment on table public.product_categories is 'Per-organization category tree (materialised path, at most four levels).';
create unique index product_categories_organization_id_parent_id_slug_idx
  on public.product_categories (organization_id, parent_id, slug) nulls not distinct where deleted_at is null;
-- explain: subtree lookups (list filter, move, delete) are `path like 'root/%'` prefix scans.
create index product_categories_organization_id_path_idx
  on public.product_categories (organization_id, path text_pattern_ops) where deleted_at is null;
create index product_categories_parent_id_idx on public.product_categories (parent_id);
select app.add_standard_triggers('public.product_categories');

create table public.products (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  type text not null default 'product' check (type in ('product', 'service')),
  name text not null check (length(name) between 1 and 200),
  slug text not null check (length(slug) <= 120 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  description text check (description is null or length(description) <= 20000),
  status text not null default 'active' check (status in ('draft', 'active', 'archived')),
  category_id uuid,
  tags text[] not null default '{}',
  hsn_sac text check (hsn_sac is null or hsn_sac ~ '^[0-9]{4,8}$'),
  tax_rate_bp integer not null default 0 check (tax_rate_bp between 0 and 10000),
  cess_bp integer not null default 0 check (cess_bp between 0 and 10000),
  is_tax_inclusive boolean not null default false,
  unit text not null default 'pcs',
  has_variants boolean not null default false,
  option_axes jsonb not null default '[]' check (jsonb_typeof(option_axes) = 'array'),
  attributes jsonb not null default '{}' check (jsonb_typeof(attributes) = 'object'),
  is_published boolean not null default false,
  is_featured boolean not null default false,
  published_at timestamptz,
  primary_image_file_id uuid,
  search tsvector generated always as (app.catalog_search_vector(name, tags)) stored,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz,
  unique (organization_id, slug),
  constraint products_organization_id_id_key unique (organization_id, id),
  -- a product's category always belongs to the same organization
  constraint products_category_same_org_fkey foreign key (organization_id, category_id)
    references public.product_categories (organization_id, id) on delete set null (category_id),
  -- GST codes by type, as validateTax checks them: goods carry an HSN code (4, 6 or 8 digits, never
  -- chapter 99), services a SAC code (99 and four digits); every write path is held to it
  constraint products_hsn_sac_matches_type check (hsn_sac is null
    or (type = 'service' and hsn_sac ~ '^99[0-9]{4}$')
    or (type = 'product' and hsn_sac ~ '^[0-9]{4}([0-9]{2}){0,2}$' and hsn_sac !~ '^99')),
  -- archived is the soft-deleted state: the plan limit and listings count live rows only
  constraint products_archived_consistent check ((status = 'archived') = (deleted_at is not null)),
  constraint products_published_requires_active check (not is_published or status = 'active'),
  constraint products_featured_requires_published check (not is_featured or is_published),
  constraint products_published_at_consistent check (is_published = (published_at is not null))
);
comment on table public.products is 'Products and services. Prices live on product_variants; every product has at least one.';
comment on column public.products.option_axes is '[{"name":"Size","values":["S","M"]}]; empty when has_variants is false.';
-- explain: ListProducts pages by (created_at desc, id desc), (updated_at desc, id desc) or (lower(name), id).
create index products_organization_id_created_idx on public.products (organization_id, created_at desc, id desc) where deleted_at is null;
create index products_organization_id_updated_idx on public.products (organization_id, updated_at desc, id desc) where deleted_at is null;
create index products_organization_id_name_idx on public.products (organization_id, lower(name), id) where deleted_at is null;
create index products_organization_id_category_id_idx on public.products (organization_id, category_id) where deleted_at is null;
create index products_organization_id_published_idx on public.products (organization_id, is_featured) where is_published;
create index products_tags_idx on public.products using gin (tags);
create index products_search_idx on public.products using gin (search);
-- explain: POS quick search is a trigram match on the name.
create index products_name_trgm_idx on public.products using gin (name gin_trgm_ops);
select app.add_standard_triggers('public.products');

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- null for the default variant of a product without options
  name text check (name is null or length(name) <= 200),
  options jsonb not null default '{}' check (jsonb_typeof(options) = 'object'),
  sku text check (sku is null or length(sku) between 1 and 64),
  barcode text check (barcode is null or length(barcode) between 1 and 64),
  currency char(3) not null default 'INR',
  mrp_minor bigint check (mrp_minor is null or mrp_minor >= 0),
  selling_minor bigint not null check (selling_minor >= 0),
  cost_minor bigint check (cost_minor is null or cost_minor >= 0),
  -- [{"minQty": 10, "priceMinor": 9500}] ascending by minQty
  wholesale_tiers jsonb not null default '[]' check (jsonb_typeof(wholesale_tiers) = 'array'),
  is_default boolean not null default false,
  -- retired variants stay for document history but cannot be sold or found
  is_active boolean not null default true,
  track_inventory boolean not null default true,
  reorder_level_scaled bigint check (reorder_level_scaled is null or reorder_level_scaled >= 0),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  -- a variant always belongs to a product of its own organization
  constraint product_variants_product_same_org_fkey foreign key (organization_id, product_id)
    references public.products (organization_id, id) on delete cascade,
  constraint product_variants_selling_within_mrp check (mrp_minor is null or selling_minor <= mrp_minor),
  -- amounts travel as JSON numbers to the adapters; beyond 2^53 - 1 they would silently round
  constraint product_variants_amounts_safe check (selling_minor <= 9007199254740991
    and coalesce(mrp_minor, 0) <= 9007199254740991 and coalesce(cost_minor, 0) <= 9007199254740991),
  constraint product_variants_tiers_valid check (app.catalog_tiers_valid(wholesale_tiers)),
  constraint product_variants_tiers_within_mrp check (app.catalog_tiers_within(wholesale_tiers, mrp_minor))
);
comment on table public.product_variants is 'Sellable units of a product: SKU, barcode, prices in minor units, wholesale tiers.';
create unique index product_variants_organization_id_sku_idx on public.product_variants (organization_id, sku) where sku is not null and is_active;
create unique index product_variants_organization_id_barcode_idx on public.product_variants (organization_id, barcode) where barcode is not null and is_active;
create unique index product_variants_one_default_idx on public.product_variants (product_id) where is_default and is_active;
create index product_variants_product_id_idx on public.product_variants (product_id);
-- explain: search and barcode lookup match sku/barcode of active variants per organization.
create index product_variants_sku_trgm_idx on public.product_variants using gin (sku gin_trgm_ops) where is_active;
create index product_variants_barcode_trgm_idx on public.product_variants using gin (barcode gin_trgm_ops) where is_active;
select app.add_standard_triggers('public.product_variants');

create table public.product_media (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- id in public.files; no foreign key so the waves stay independent
  file_id uuid not null,
  kind text not null default 'image' check (kind in ('image', 'video')),
  sort_order integer not null default 0,
  alt_text text check (alt_text is null or length(alt_text) <= 300),
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  unique (product_id, file_id),
  constraint product_media_product_same_org_fkey foreign key (organization_id, product_id)
    references public.products (organization_id, id) on delete cascade,
  constraint product_media_primary_is_image check (not is_primary or kind = 'image')
);
create unique index product_media_one_primary_idx on public.product_media (product_id) where is_primary;
create index product_media_organization_id_idx on public.product_media (organization_id);
select app.add_standard_triggers('public.product_media');

create table public.product_collections (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  slug text not null check (length(slug) <= 120 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  description text check (description is null or length(description) <= 2000),
  visible_from timestamptz,
  visible_until timestamptz,
  sort_order integer not null default 0,
  is_featured boolean not null default false,
  cover_file_id uuid,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  deleted_at timestamptz,
  constraint product_collections_organization_id_id_key unique (organization_id, id),
  constraint product_collections_window_valid check (visible_from is null or visible_until is null or visible_until > visible_from)
);
comment on table public.product_collections is 'Curated, ordered product sets ("New arrivals") with an optional visibility window.';
create unique index product_collections_organization_id_slug_idx on public.product_collections (organization_id, slug) where deleted_at is null;
-- explain: the storefront lists visible collections of one organization in display order.
create index product_collections_organization_id_sort_idx on public.product_collections (organization_id, sort_order, name) where deleted_at is null;
select app.add_standard_triggers('public.product_collections');

create table public.product_collection_items (
  collection_id uuid not null,
  product_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (collection_id, product_id),
  -- a collection only ever holds products of its own organization
  constraint product_collection_items_collection_same_org_fkey foreign key (organization_id, collection_id)
    references public.product_collections (organization_id, id) on delete cascade,
  constraint product_collection_items_product_same_org_fkey foreign key (organization_id, product_id)
    references public.products (organization_id, id) on delete cascade
);
create index product_collection_items_product_id_idx on public.product_collection_items (product_id);
create index product_collection_items_organization_id_idx on public.product_collection_items (organization_id);
select app.add_standard_triggers('public.product_collection_items');

-- -----------------------------------------------------------------------------
-- Publish flags change only through catalog_set_published (permission product.publish) or the
-- save function's own unpublish-on-deactivate; direct inserts or updates by product.manage holders
-- that set them are refused (a direct insert would otherwise list a product without the publish
-- permission, an image or the ProductPublished event).
-- -----------------------------------------------------------------------------
create or replace function app.catalog_protect_publish_columns() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('app.catalog_publish', true), '') = 'on' or auth.uid() is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.is_published or new.is_featured or new.published_at is not null then
      raise exception 'FORBIDDEN: publish flags change only through catalog_set_published';
    end if;
  elsif (new.is_published, new.is_featured, new.published_at) is distinct from (old.is_published, old.is_featured, old.published_at) then
    raise exception 'FORBIDDEN: publish flags change only through catalog_set_published';
  end if;
  return new;
end $$;
create trigger products_protect_publish_columns before insert or update on public.products
  for each row execute function app.catalog_protect_publish_columns();

-- -----------------------------------------------------------------------------
-- Category tree integrity. Every write to one organization's tree (insert, move, delete) takes the
-- same transaction-scoped advisory lock, so a node created under a subtree that is being moved, or
-- two crossing moves (A under B while B goes under A), serialise instead of leaving stale paths or a
-- cycle. `path` and `depth` are derived from the live parent of the same organization; moving a node
-- (parent/path/depth) is reserved to catalog_move_category, which re-paths the whole subtree.
-- -----------------------------------------------------------------------------
create or replace function app.catalog_lock_category_tree(p_org uuid) returns void
language plpgsql as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('catalog.category_tree:' || p_org::text, 0));
end $$;

create or replace function app.catalog_guard_category_tree() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_parent public.product_categories%rowtype;
begin
  if tg_op = 'UPDATE' then
    if (new.organization_id, new.parent_id, new.path, new.depth) is not distinct from (old.organization_id, old.parent_id, old.path, old.depth) then
      return new;
    end if;
    if new.organization_id = old.organization_id and coalesce(current_setting('app.catalog_tree', true), '') = 'on' then
      return new;
    end if;
    raise exception 'FORBIDDEN: categories move only through catalog_move_category';
  end if;
  perform app.catalog_lock_category_tree(new.organization_id);
  if new.parent_id is null then
    new.path := new.id::text;
    new.depth := 1;
  else
    select * into v_parent from public.product_categories
    where id = new.parent_id and organization_id = new.organization_id and deleted_at is null;
    if v_parent.id is null then
      raise exception 'CATALOG_CATEGORY_NOT_FOUND: parent category % not found', new.parent_id using errcode = '23503';
    end if;
    new.path := v_parent.path || '/' || new.id::text;
    new.depth := v_parent.depth + 1;
  end if;
  if new.depth > 4 then
    raise exception 'CATALOG_CATEGORY_TOO_DEEP: categories can be nested at most four levels deep' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger product_categories_guard_tree before insert or update on public.product_categories
  for each row execute function app.catalog_guard_category_tree();

-- -----------------------------------------------------------------------------
-- Row Level Security: product.view reads, product.manage writes, the same keys the use cases check
-- (a member whose role lacks product.view, such as an accountant, sees no catalog rows or costs).
-- Public reads of published products are never served from these tables (marketplace builds its
-- own read models).
-- -----------------------------------------------------------------------------
alter table public.product_categories enable row level security;
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.product_media enable row level security;
alter table public.product_collections enable row level security;
alter table public.product_collection_items enable row level security;

create policy product_categories_select_members on public.product_categories for select to authenticated
  using (app.has_permission(organization_id, 'product.view') or app.is_platform_admin());
create policy product_categories_write_managers on public.product_categories for all to authenticated
  using (app.has_permission(organization_id, 'product.manage'))
  with check (app.has_permission(organization_id, 'product.manage'));

create policy products_select_members on public.products for select to authenticated
  using (app.has_permission(organization_id, 'product.view') or app.is_platform_admin());
create policy products_write_managers on public.products for all to authenticated
  using (app.has_permission(organization_id, 'product.manage'))
  with check (app.has_permission(organization_id, 'product.manage'));

create policy product_variants_select_members on public.product_variants for select to authenticated
  using (app.has_permission(organization_id, 'product.view') or app.is_platform_admin());
create policy product_variants_write_managers on public.product_variants for all to authenticated
  using (app.has_permission(organization_id, 'product.manage'))
  with check (app.has_permission(organization_id, 'product.manage'));

create policy product_media_select_members on public.product_media for select to authenticated
  using (app.has_permission(organization_id, 'product.view') or app.is_platform_admin());
create policy product_media_write_managers on public.product_media for all to authenticated
  using (app.has_permission(organization_id, 'product.manage'))
  with check (app.has_permission(organization_id, 'product.manage'));

create policy product_collections_select_members on public.product_collections for select to authenticated
  using (app.has_permission(organization_id, 'product.view') or app.is_platform_admin());
create policy product_collections_write_managers on public.product_collections for all to authenticated
  using (app.has_permission(organization_id, 'product.manage'))
  with check (app.has_permission(organization_id, 'product.manage'));

create policy product_collection_items_select_members on public.product_collection_items for select to authenticated
  using (app.has_permission(organization_id, 'product.view') or app.is_platform_admin());
create policy product_collection_items_write_managers on public.product_collection_items for all to authenticated
  using (app.has_permission(organization_id, 'product.manage'))
  with check (app.has_permission(organization_id, 'product.manage'));

-- Table privileges. Nothing here is public, so anon holds none: Supabase's default privileges would
-- otherwise hand anon and authenticated every privilege (truncate included), leaving RLS as the only
-- barrier. Members keep the four operations their policies govern (product.view reads,
-- product.manage writes).
revoke all on public.product_categories, public.products, public.product_variants, public.product_media,
  public.product_collections, public.product_collection_items
from anon, authenticated;
grant select, insert, update, delete on public.product_categories, public.products, public.product_variants,
  public.product_media, public.product_collections, public.product_collection_items
to authenticated;

-- -----------------------------------------------------------------------------
-- Helpers (app schema, not exposed through PostgREST)
-- -----------------------------------------------------------------------------
-- True for anonymous callers: the anon JWT role, or the anon database role without any JWT (the
-- `role` setting keeps the caller's role inside security definer functions).
create or replace function app.catalog_is_anonymous() returns boolean
language sql stable as $$
  select auth.uid() is null
    and (coalesce(auth.role(), '') = 'anon' or coalesce(current_setting('role', true), '') = 'anon')
$$;

-- Permission gate shared by the write functions. No JWT and no anon role is the service/worker
-- context; anonymous callers are refused even if a stray grant lets them reach the function.
create or replace function app.catalog_require(p_org uuid, p_permission text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if app.catalog_is_anonymous() then
    raise exception 'UNAUTHENTICATED: sign in to continue' using errcode = '28000';
  end if;
  if auth.uid() is null then
    return;
  end if;
  if not (app.has_permission(p_org, p_permission) or app.is_platform_admin()) then
    raise exception 'FORBIDDEN: % required', p_permission;
  end if;
end $$;

-- "Masala Chai (250 g)" -> "masala-chai-250-g"; same rules as the TypeScript slugify.
create or replace function app.catalog_slugify(p_text text) returns text
language sql immutable as $$
  select coalesce(nullif(left(trim(both '-' from regexp_replace(lower(p_text), '[^a-z0-9]+', '-', 'g')), 120), ''), 'item')
$$;

-- First free slug for a product of the organization: base, base-2, base-3, ...
create or replace function app.catalog_free_product_slug(p_org uuid, p_base text) returns text
language plpgsql stable security definer set search_path = public as $$
declare v_candidate text := p_base; v_attempt integer := 1;
begin
  while exists (select 1 from public.products where organization_id = p_org and slug = v_candidate) loop
    v_attempt := v_attempt + 1;
    v_candidate := left(p_base, 120 - length('-' || v_attempt)) || '-' || v_attempt;
  end loop;
  return v_candidate;
end $$;

-- "Food > Snacks > Chips" for a category id, or null. Only nodes of the leaf's own organization
-- are named (paths are derived by the tree trigger; the filter keeps that true by construction).
create or replace function app.catalog_category_name_path(p_category uuid) returns text
language sql stable security definer set search_path = public as $$
  select string_agg(c.name, ' > ' order by n.ord)
  from public.product_categories leaf
  cross join lateral unnest(string_to_array(leaf.path, '/')) with ordinality as n(id, ord)
  join public.product_categories c on c.id = n.id::uuid and c.organization_id = leaf.organization_id
  where leaf.id = p_category
$$;

-- The product aggregate in the shape PostgREST returns for `*, product_variants(*), product_media(*)`.
create or replace function app.catalog_product_json(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(p) - 'search'
    || jsonb_build_object(
      'product_variants', coalesce((select jsonb_agg(to_jsonb(v) order by v.created_at, v.id) from public.product_variants v where v.product_id = p.id and v.organization_id = p.organization_id), '[]'::jsonb),
      'product_media', coalesce((select jsonb_agg(to_jsonb(m) order by m.sort_order, m.id) from public.product_media m where m.product_id = p.id and m.organization_id = p.organization_id), '[]'::jsonb))
  from public.products p where p.id = p_id
$$;

create or replace function app.catalog_collection_json(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(c) || jsonb_build_object(
    'product_collection_items', coalesce((select jsonb_agg(jsonb_build_object('product_id', i.product_id, 'sort_order', i.sort_order) order by i.sort_order) from public.product_collection_items i where i.collection_id = c.id and i.organization_id = c.organization_id), '[]'::jsonb))
  from public.product_collections c where c.id = p_id
$$;

-- The frozen facts a document line copies (ProductSnapshot).
create or replace function app.catalog_snapshot_json(p_variant uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'productId', p.id, 'variantId', v.id, 'type', p.type, 'name', p.name, 'variantName', v.name,
    'sku', v.sku, 'barcode', v.barcode, 'hsnSac', p.hsn_sac, 'unit', p.unit,
    'taxRateBasisPoints', p.tax_rate_bp, 'cessBasisPoints', p.cess_bp, 'isTaxInclusive', p.is_tax_inclusive,
    'currency', v.currency, 'sellingMinor', v.selling_minor, 'mrpMinor', v.mrp_minor, 'costMinor', v.cost_minor,
    'wholesaleTiers', v.wholesale_tiers, 'categoryId', p.category_id,
    'categoryPath', app.catalog_category_name_path(p.category_id))
  from public.product_variants v join public.products p on p.id = v.product_id and p.organization_id = v.organization_id
  where v.id = p_variant
$$;

-- Maps a constraint failure raised inside a function to the catalog error code the adapters expect.
create or replace function app.catalog_error_code(p_sqlstate text, p_message text, p_constraint text) returns text
language sql immutable as $$
  select case
    when p_message ~ '^[A-Z][A-Z0-9_]+(:|$)' then split_part(p_message, ':', 1)
    when p_sqlstate = '23505' and p_constraint like '%sku%' then 'CATALOG_SKU_TAKEN'
    when p_sqlstate = '23505' and p_constraint like '%barcode%' then 'CATALOG_BARCODE_TAKEN'
    when p_sqlstate = '23505' and p_constraint like '%slug%' then 'CATALOG_SLUG_TAKEN'
    when p_sqlstate = '23505' then 'CONFLICT'
    when p_sqlstate = '23514' and p_constraint like '%within_mrp%' then 'CATALOG_SELLING_ABOVE_MRP'
    when p_sqlstate = '23514' and (p_constraint like '%tiers%' or p_constraint like '%amounts_safe%') then 'CATALOG_INVALID_PRICING'
    when p_sqlstate = '23514' and p_constraint like '%hsn_sac%' then 'CATALOG_INVALID_TAX'
    when p_sqlstate = '23514' then 'VALIDATION_FAILED'
    -- the composite same-organization foreign keys: a reference to another tenant's row is "not found"
    when p_sqlstate = '23503' and (p_constraint like '%category_same_org%' or p_constraint like '%parent_same_org%') then 'CATALOG_CATEGORY_NOT_FOUND'
    when p_sqlstate = '23503' and p_constraint like '%collection_same_org%' then 'CATALOG_COLLECTION_NOT_FOUND'
    when p_sqlstate = '23503' and p_constraint like '%product_same_org%' then 'CATALOG_PRODUCT_NOT_FOUND'
    when p_sqlstate = '23503' then 'VALIDATION_FAILED'
    else 'UNEXPECTED'
  end
$$;

-- The structural rules buildVariants enforces, checked on the stored rows after every variant write
-- (save and import), so no write path leaves a product the domain would refuse: active variants with
-- exactly one default; without options exactly one variant and no option values; with options one to
-- three axes (unique names, one to fifty unique values each), at most 100 active variants, each
-- naming one value of every axis in the axis spelling, and no two with the same combination.
create or replace function app.catalog_check_variants(p_product uuid) returns void
language plpgsql stable security definer set search_path = public as $$
declare
  v_has_variants boolean;
  v_axes jsonb;
  v_active integer;
begin
  select has_variants, option_axes into v_has_variants, v_axes from public.products where id = p_product;
  select count(*) into v_active from public.product_variants where product_id = p_product and is_active;
  if v_active = 0 then
    raise exception 'CATALOG_NO_VARIANTS: a product needs at least one active variant';
  end if;
  if (select count(*) from public.product_variants where product_id = p_product and is_active and is_default) <> 1 then
    raise exception 'CATALOG_DEFAULT_VARIANT: exactly one active variant must be the default';
  end if;
  if not v_has_variants then
    if v_active > 1 or exists (select 1 from public.product_variants where product_id = p_product and is_active and options <> '{}'::jsonb) then
      raise exception 'CATALOG_INVALID_OPTIONS: a product without options has one variant and no option values';
    end if;
    return;
  end if;
  if jsonb_array_length(v_axes) not between 1 and 3
     or (select count(distinct lower(trim(a ->> 'name'))) from jsonb_array_elements(v_axes) a) <> jsonb_array_length(v_axes)
     or exists (
       select 1 from jsonb_array_elements(v_axes) a
       cross join lateral (select case when jsonb_typeof(a -> 'values') = 'array' then a -> 'values' else '[]'::jsonb end as vals) x
       where coalesce(length(trim(a ->> 'name')), 0) not between 1 and 40
          or jsonb_array_length(x.vals) not between 1 and 50
          or (select count(distinct lower(trim(v))) from jsonb_array_elements_text(x.vals) v) <> jsonb_array_length(x.vals)
          or exists (select 1 from jsonb_array_elements_text(x.vals) v where length(trim(v)) not between 1 and 60)) then
    raise exception 'CATALOG_INVALID_OPTIONS: one to three option axes with unique names and one to fifty unique values';
  end if;
  if v_active > 100 then
    raise exception 'CATALOG_TOO_MANY_VARIANTS: a product has at most 100 active variants';
  end if;
  if exists (select 1 from public.product_variants v where v.product_id = p_product and v.is_active
             and app.catalog_canonical_options(v.options, v_axes) is distinct from v.options) then
    raise exception 'CATALOG_INVALID_OPTIONS: every active variant needs one value of every option axis';
  end if;
  if exists (select 1 from public.product_variants v where v.product_id = p_product and v.is_active
             group by v.options having count(*) > 1) then
    raise exception 'CATALOG_DUPLICATE_VARIANT: two active variants have the same option values';
  end if;
end $$;

-- Writes the variant rows of a product from the save payload: unique indexes are reset first so a
-- swapped SKU or a moved default never trips them mid-way; rows missing from the payload retire.
-- An id may appear once and must name a variant of this product (or a new one): a repeated id would
-- collapse two variants into one row, and another product's id would be dropped without a trace.
create or replace function app.catalog_write_variants(p_product uuid, p_org uuid, p_variants jsonb, p_actor uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v jsonb;
  v_written integer;
begin
  if exists (select 1 from jsonb_array_elements(coalesce(p_variants, '[]'::jsonb)) x
             where x ->> 'id' is not null group by x ->> 'id' having count(*) > 1) then
    raise exception 'CATALOG_DUPLICATE_VARIANT: two variants of the payload share one id';
  end if;
  update public.product_variants set sku = null, barcode = null, is_default = false where product_id = p_product;
  for v in select * from jsonb_array_elements(coalesce(p_variants, '[]'::jsonb)) loop
    insert into public.product_variants as pv (id, product_id, organization_id, name, options, sku, barcode, currency,
      mrp_minor, selling_minor, cost_minor, wholesale_tiers, is_default, is_active, track_inventory, reorder_level_scaled, created_by, updated_by)
    values (coalesce((v ->> 'id')::uuid, gen_random_uuid()), p_product, p_org, v ->> 'name', coalesce(v -> 'options', '{}'::jsonb),
      v ->> 'sku', v ->> 'barcode', coalesce(v ->> 'currency', 'INR'),
      (v ->> 'mrpMinor')::bigint, (v ->> 'sellingMinor')::bigint, (v ->> 'costMinor')::bigint, coalesce(v -> 'wholesaleTiers', '[]'::jsonb),
      coalesce((v ->> 'isDefault')::boolean, false), coalesce((v ->> 'isActive')::boolean, true),
      coalesce((v ->> 'trackInventory')::boolean, true), (v ->> 'reorderLevelScaled')::bigint, p_actor, p_actor)
    on conflict (id) do update set
      name = excluded.name, options = excluded.options, sku = excluded.sku, barcode = excluded.barcode, currency = excluded.currency,
      mrp_minor = excluded.mrp_minor, selling_minor = excluded.selling_minor, cost_minor = excluded.cost_minor,
      wholesale_tiers = excluded.wholesale_tiers, is_default = excluded.is_default, is_active = excluded.is_active,
      track_inventory = excluded.track_inventory, reorder_level_scaled = excluded.reorder_level_scaled, updated_by = p_actor
    where pv.product_id = p_product;
    get diagnostics v_written = row_count;
    if v_written = 0 then
      raise exception 'CATALOG_VARIANT_NOT_FOUND: variant % belongs to another product', v ->> 'id';
    end if;
  end loop;
  update public.product_variants set is_active = false, is_default = false
  where product_id = p_product and is_active
    and id <> all (coalesce(array(select (x ->> 'id')::uuid from jsonb_array_elements(coalesce(p_variants, '[]'::jsonb)) x), '{}'::uuid[]));
  perform app.catalog_check_variants(p_product);
end $$;

-- Media rows follow the same identity rules as variants: one entry per id, ids of this product only.
create or replace function app.catalog_write_media(p_product uuid, p_org uuid, p_media jsonb, p_actor uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  m jsonb;
  v_written integer;
begin
  if exists (select 1 from jsonb_array_elements(coalesce(p_media, '[]'::jsonb)) x
             where x ->> 'id' is not null group by x ->> 'id' having count(*) > 1) then
    raise exception 'CATALOG_INVALID_MEDIA: two media items of the payload share one id';
  end if;
  delete from public.product_media
  where product_id = p_product
    and id <> all (coalesce(array(select (x ->> 'id')::uuid from jsonb_array_elements(coalesce(p_media, '[]'::jsonb)) x), '{}'::uuid[]));
  update public.product_media set is_primary = false where product_id = p_product;
  for m in select * from jsonb_array_elements(coalesce(p_media, '[]'::jsonb)) loop
    insert into public.product_media as pm (id, product_id, organization_id, file_id, kind, sort_order, alt_text, is_primary, created_by, updated_by)
    values (coalesce((m ->> 'id')::uuid, gen_random_uuid()), p_product, p_org, (m ->> 'fileId')::uuid, coalesce(m ->> 'kind', 'image'),
      coalesce((m ->> 'sortOrder')::integer, 0), m ->> 'altText', coalesce((m ->> 'isPrimary')::boolean, false), p_actor, p_actor)
    on conflict (id) do update set
      file_id = excluded.file_id, kind = excluded.kind, sort_order = excluded.sort_order, alt_text = excluded.alt_text,
      is_primary = excluded.is_primary, updated_by = p_actor
    where pm.product_id = p_product;
    get diagnostics v_written = row_count;
    if v_written = 0 then
      raise exception 'CATALOG_INVALID_MEDIA: media item % belongs to another product', m ->> 'id';
    end if;
  end loop;
end $$;

-- Helpers that read across tenants by id run only inside the catalog functions. The JSON builders
-- stay executable by `authenticated` because the security-invoker read functions call them on rows
-- RLS already let through. The tier checks, the option helpers and the search vector keep the
-- default PUBLIC execute: they are pure and evaluated in constraints and the generated column.
revoke all on function app.catalog_require(uuid, text), app.catalog_is_anonymous(), app.catalog_free_product_slug(uuid, text),
  app.catalog_category_name_path(uuid), app.catalog_product_json(uuid), app.catalog_collection_json(uuid), app.catalog_snapshot_json(uuid),
  app.catalog_check_variants(uuid), app.catalog_write_variants(uuid, uuid, jsonb, uuid), app.catalog_write_media(uuid, uuid, jsonb, uuid),
  app.catalog_lock_category_tree(uuid), app.catalog_guard_category_tree(), app.catalog_protect_publish_columns()
  from public, anon, authenticated;
grant execute on function app.catalog_require(uuid, text), app.catalog_slugify(text), app.catalog_free_product_slug(uuid, text),
  app.catalog_category_name_path(uuid), app.catalog_product_json(uuid), app.catalog_collection_json(uuid), app.catalog_snapshot_json(uuid),
  app.catalog_error_code(text, text, text) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- catalog_save_product: insert (p_expected_version null) or update the whole aggregate (product,
-- variants, media) with optimistic concurrency; appends ProductUpdated (p_changed_fields) and
-- ProductUnpublished (a product that stops being active leaves the marketplace). Publish flags are
-- never taken from the payload: catalog_set_published owns them.
-- -----------------------------------------------------------------------------
create or replace function public.catalog_save_product(
  p_product jsonb,
  p_expected_version integer default null,
  p_changed_fields text[] default '{}',
  p_correlation_id text default null,
  p_idempotency_key text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_org uuid := (p_product ->> 'organizationId')::uuid;
  v_id uuid := (p_product ->> 'id')::uuid;
  v_status text := coalesce(p_product ->> 'status', 'active');
  v_tags text[] := coalesce(array(select jsonb_array_elements_text(coalesce(p_product -> 'tags', '[]'::jsonb))), '{}'::text[]);
  v_old public.products%rowtype;
  v_published boolean;
  v_featured boolean;
  v_published_at timestamptz;
  v_stored jsonb;
  v_constraint text;
begin
  if v_org is null or v_id is null then
    raise exception 'VALIDATION_FAILED: product id and organizationId are required';
  end if;
  perform app.catalog_require(v_org, 'product.manage');

  if p_expected_version is null then
    if p_idempotency_key is not null then
      -- concurrent retries of one create serialise here, so the second sees the first's stored key
      perform pg_advisory_xact_lock(hashtextextended('catalog.create_product:' || v_org::text || ':' || p_idempotency_key, 0));
      v_stored := app.idempotency_lookup(v_org::text, 'catalog.create_product', p_idempotency_key);
      if v_stored is not null then
        return app.catalog_product_json((v_stored ->> 'productId')::uuid);
      end if;
    end if;
    if exists (select 1 from public.products where id = v_id) then
      raise exception 'CONFLICT: product % already exists', v_id;
    end if;
    begin
      insert into public.products (id, organization_id, type, name, slug, description, status, category_id, tags, hsn_sac,
        tax_rate_bp, cess_bp, is_tax_inclusive, unit, has_variants, option_axes, attributes, is_published, is_featured,
        published_at, primary_image_file_id, deleted_at, created_by, updated_by)
      values (v_id, v_org, coalesce(p_product ->> 'type', 'product'), p_product ->> 'name', p_product ->> 'slug',
        p_product ->> 'description', v_status, (p_product ->> 'categoryId')::uuid, v_tags, p_product ->> 'hsnSac',
        coalesce((p_product ->> 'taxRateBp')::integer, 0), coalesce((p_product ->> 'cessBp')::integer, 0),
        coalesce((p_product ->> 'isTaxInclusive')::boolean, false), coalesce(p_product ->> 'unit', 'pcs'),
        coalesce((p_product ->> 'hasVariants')::boolean, false), coalesce(p_product -> 'optionAxes', '[]'::jsonb),
        coalesce(p_product -> 'attributes', '{}'::jsonb), false, false, null, (p_product ->> 'primaryImageFileId')::uuid,
        case when v_status = 'archived' then now() else null end, v_actor, v_actor);
      perform app.catalog_write_variants(v_id, v_org, p_product -> 'variants', v_actor);
      perform app.catalog_write_media(v_id, v_org, p_product -> 'media', v_actor);
    exception when unique_violation or check_violation or foreign_key_violation then
      get stacked diagnostics v_constraint = constraint_name;
      raise exception '%: %', app.catalog_error_code(sqlstate, sqlerrm, v_constraint), sqlerrm;
    end;
    if p_idempotency_key is not null then
      perform app.idempotency_store(v_org::text, 'catalog.create_product', p_idempotency_key, jsonb_build_object('productId', v_id));
    end if;
    return app.catalog_product_json(v_id);
  end if;

  select * into v_old from public.products where id = v_id and organization_id = v_org for update;
  if v_old.id is null then
    raise exception 'CATALOG_PRODUCT_NOT_FOUND: product % not found', v_id;
  end if;
  if v_old.version <> p_expected_version then
    raise exception 'CONFLICT: expected version %, found %', p_expected_version, v_old.version;
  end if;
  v_published := case when v_status = 'active' then v_old.is_published else false end;
  v_featured := case when v_published then v_old.is_featured else false end;
  v_published_at := case when v_published then v_old.published_at else null end;
  perform set_config('app.catalog_publish', 'on', true);
  begin
    update public.products set
      type = coalesce(p_product ->> 'type', type),
      name = coalesce(p_product ->> 'name', name),
      slug = coalesce(p_product ->> 'slug', slug),
      description = p_product ->> 'description',
      status = v_status,
      category_id = (p_product ->> 'categoryId')::uuid,
      tags = v_tags,
      hsn_sac = p_product ->> 'hsnSac',
      tax_rate_bp = coalesce((p_product ->> 'taxRateBp')::integer, 0),
      cess_bp = coalesce((p_product ->> 'cessBp')::integer, 0),
      is_tax_inclusive = coalesce((p_product ->> 'isTaxInclusive')::boolean, false),
      unit = coalesce(p_product ->> 'unit', unit),
      has_variants = coalesce((p_product ->> 'hasVariants')::boolean, false),
      option_axes = coalesce(p_product -> 'optionAxes', '[]'::jsonb),
      attributes = coalesce(p_product -> 'attributes', '{}'::jsonb),
      is_published = v_published,
      is_featured = v_featured,
      published_at = v_published_at,
      primary_image_file_id = (p_product ->> 'primaryImageFileId')::uuid,
      deleted_at = case when v_status = 'archived' then coalesce(deleted_at, now()) else null end,
      updated_by = v_actor
    where id = v_id;
    perform app.catalog_write_variants(v_id, v_org, p_product -> 'variants', v_actor);
    perform app.catalog_write_media(v_id, v_org, p_product -> 'media', v_actor);
  exception when unique_violation or check_violation or foreign_key_violation then
    get stacked diagnostics v_constraint = constraint_name;
    raise exception '%: %', app.catalog_error_code(sqlstate, sqlerrm, v_constraint), sqlerrm;
  end;
  perform set_config('app.catalog_publish', '', true);
  if v_old.is_published and not v_published then
    perform app.append_event('ProductUnpublished', 1, v_org, v_actor,
      jsonb_build_object('organizationId', v_org, 'productId', v_id), p_correlation_id);
  end if;
  if coalesce(array_length(p_changed_fields, 1), 0) > 0 then
    perform app.append_event('ProductUpdated', 1, v_org, v_actor,
      jsonb_build_object('organizationId', v_org, 'productId', v_id, 'changedFields', to_jsonb(p_changed_fields)), p_correlation_id);
  end if;
  return app.catalog_product_json(v_id);
end $$;
revoke all on function public.catalog_save_product(jsonb, integer, text[], text, text) from public, anon;
grant execute on function public.catalog_save_product(jsonb, integer, text[], text, text) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- catalog_set_published: the only way publish flags change. Permission product.publish; publishing
-- needs an active product with at least one image; events ProductPublished / ProductUnpublished /
-- ProductUpdated(isFeatured).
-- -----------------------------------------------------------------------------
create or replace function public.catalog_set_published(
  p_product_id uuid,
  p_published boolean,
  p_featured boolean default false,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_org uuid;
  v_old public.products%rowtype;
  v_featured boolean := coalesce(p_featured, false);
begin
  -- resolve the tenant and check the caller before taking any row lock; another organization's
  -- product is reported exactly like a missing one (no cross-tenant existence oracle)
  if app.catalog_is_anonymous() then
    raise exception 'UNAUTHENTICATED: sign in to continue' using errcode = '28000';
  end if;
  select organization_id into v_org from public.products where id = p_product_id;
  if v_org is null or (auth.uid() is not null and not (app.is_member(v_org) or app.is_platform_admin())) then
    raise exception 'CATALOG_PRODUCT_NOT_FOUND: product % not found', p_product_id;
  end if;
  perform app.catalog_require(v_org, 'product.publish');
  select * into v_old from public.products where id = p_product_id and organization_id = v_org for update;
  if v_old.id is null then
    raise exception 'CATALOG_PRODUCT_NOT_FOUND: product % not found', p_product_id;
  end if;
  if v_featured and not p_published then
    raise exception 'CATALOG_NOT_PUBLISHED: publish the product before featuring it';
  end if;
  if p_published then
    if v_old.status <> 'active' then
      raise exception 'CATALOG_NOT_PUBLISHABLE: only active products can be published (status %)', v_old.status;
    end if;
    if not exists (select 1 from public.product_media where product_id = p_product_id and kind = 'image') then
      raise exception 'CATALOG_MEDIA_REQUIRED: add at least one image before publishing to the marketplace';
    end if;
  end if;
  if (v_old.is_published, v_old.is_featured) is not distinct from (p_published, v_featured) then
    return app.catalog_product_json(p_product_id);
  end if;
  perform set_config('app.catalog_publish', 'on', true);
  update public.products set
    is_published = p_published,
    is_featured = v_featured,
    published_at = case when p_published then coalesce(published_at, now()) else null end,
    updated_by = v_actor
  where id = p_product_id;
  perform set_config('app.catalog_publish', '', true);
  if p_published and not v_old.is_published then
    perform app.append_event('ProductPublished', 1, v_old.organization_id, v_actor,
      jsonb_build_object('organizationId', v_old.organization_id, 'productId', p_product_id), p_correlation_id);
  elsif not p_published and v_old.is_published then
    perform app.append_event('ProductUnpublished', 1, v_old.organization_id, v_actor,
      jsonb_build_object('organizationId', v_old.organization_id, 'productId', p_product_id), p_correlation_id);
  else
    perform app.append_event('ProductUpdated', 1, v_old.organization_id, v_actor,
      jsonb_build_object('organizationId', v_old.organization_id, 'productId', p_product_id, 'changedFields', '["isFeatured"]'::jsonb), p_correlation_id);
  end if;
  return app.catalog_product_json(p_product_id);
end $$;
revoke all on function public.catalog_set_published(uuid, boolean, boolean, text) from public, anon;
grant execute on function public.catalog_set_published(uuid, boolean, boolean, text) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- catalog_count_products: live products (what the `products` plan limit counts; billing_usage reads
-- the same rows through app.billing_count_table).
-- -----------------------------------------------------------------------------
create or replace function public.catalog_count_products(p_org uuid) returns integer
language plpgsql stable security definer set search_path = public as $$
begin
  if app.catalog_is_anonymous() then
    raise exception 'UNAUTHENTICATED: sign in to continue' using errcode = '28000';
  end if;
  if auth.uid() is not null and not (app.is_member(p_org) or app.is_platform_admin()) then
    raise exception 'FORBIDDEN: not a member of organization %', p_org;
  end if;
  return (select count(*)::integer from public.products where organization_id = p_org and deleted_at is null);
end $$;
revoke all on function public.catalog_count_products(uuid) from public, anon;
grant execute on function public.catalog_count_products(uuid) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Categories: move a subtree (cycle and depth checks) and soft-delete one with product reassignment.
-- -----------------------------------------------------------------------------
create or replace function public.catalog_move_category(p_org uuid, p_id uuid, p_new_parent uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_cat public.product_categories%rowtype;
  v_parent public.product_categories%rowtype;
  v_new_path text;
  v_new_depth integer;
  v_deepest integer;
  v_constraint text;
begin
  perform app.catalog_require(p_org, 'product.manage');
  -- one tree writer per organization at a time: crossing moves cannot build a cycle and nodes
  -- created under a moving subtree always see its final path
  perform app.catalog_lock_category_tree(p_org);
  select * into v_cat from public.product_categories where id = p_id and organization_id = p_org and deleted_at is null for update;
  if v_cat.id is null then
    raise exception 'CATALOG_CATEGORY_NOT_FOUND: category % not found', p_id;
  end if;
  if p_new_parent is not null then
    select * into v_parent from public.product_categories where id = p_new_parent and organization_id = p_org and deleted_at is null;
    if v_parent.id is null then
      raise exception 'CATALOG_CATEGORY_NOT_FOUND: category % not found', p_new_parent;
    end if;
    if v_parent.id = v_cat.id or v_parent.path like v_cat.path || '/%' then
      raise exception 'CATALOG_CATEGORY_CYCLE: a category cannot be moved under itself or one of its descendants';
    end if;
  end if;
  if v_cat.parent_id is not distinct from p_new_parent then
    return to_jsonb(v_cat);
  end if;
  v_new_path := case when p_new_parent is null then v_cat.id::text else v_parent.path || '/' || v_cat.id::text end;
  v_new_depth := array_length(string_to_array(v_new_path, '/'), 1);
  select coalesce(max(depth), v_cat.depth) - v_cat.depth + v_new_depth into v_deepest
  from public.product_categories where organization_id = p_org and deleted_at is null and (id = v_cat.id or path like v_cat.path || '/%');
  if v_deepest > 4 then
    raise exception 'CATALOG_CATEGORY_TOO_DEEP: categories can be nested at most four levels deep (would be %)', v_deepest;
  end if;
  -- the tree trigger lets parent/path/depth change only while this flag is on
  perform set_config('app.catalog_tree', 'on', true);
  begin
    update public.product_categories set parent_id = p_new_parent, path = v_new_path, depth = v_new_depth, updated_by = v_actor where id = v_cat.id;
  exception when unique_violation or foreign_key_violation then
    get stacked diagnostics v_constraint = constraint_name;
    raise exception '%: %', app.catalog_error_code(sqlstate, sqlerrm, v_constraint), sqlerrm;
  end;
  update public.product_categories
  set path = v_new_path || substr(path, length(v_cat.path) + 1),
      depth = array_length(string_to_array(v_new_path || substr(path, length(v_cat.path) + 1), '/'), 1),
      updated_by = v_actor
  where organization_id = p_org and deleted_at is null and path like v_cat.path || '/%';
  perform set_config('app.catalog_tree', '', true);
  return (select to_jsonb(c) from public.product_categories c where c.id = v_cat.id);
end $$;
revoke all on function public.catalog_move_category(uuid, uuid, uuid) from public, anon;
grant execute on function public.catalog_move_category(uuid, uuid, uuid) to authenticated, service_role;

create or replace function public.catalog_delete_category(p_org uuid, p_id uuid, p_reassign_to uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_cat public.product_categories%rowtype;
  v_target public.product_categories%rowtype;
  v_ids uuid[];
  v_deleted integer;
  v_reassigned integer;
begin
  perform app.catalog_require(p_org, 'product.manage');
  -- serialised with inserts and moves of the same tree, so no node lands under a deleted subtree
  perform app.catalog_lock_category_tree(p_org);
  select * into v_cat from public.product_categories where id = p_id and organization_id = p_org and deleted_at is null for update;
  if v_cat.id is null then
    raise exception 'CATALOG_CATEGORY_NOT_FOUND: category % not found', p_id;
  end if;
  if p_reassign_to is not null then
    select * into v_target from public.product_categories where id = p_reassign_to and organization_id = p_org and deleted_at is null;
    if v_target.id is null then
      raise exception 'CATALOG_CATEGORY_NOT_FOUND: category % not found', p_reassign_to;
    end if;
    if v_target.id = v_cat.id or v_target.path like v_cat.path || '/%' then
      raise exception 'CATALOG_CATEGORY_CYCLE: products cannot be moved into the category being deleted';
    end if;
  end if;
  select array_agg(id) into v_ids from public.product_categories
  where organization_id = p_org and deleted_at is null and (id = v_cat.id or path like v_cat.path || '/%');
  update public.product_categories set deleted_at = now(), updated_by = v_actor where id = any (v_ids);
  get diagnostics v_deleted = row_count;
  update public.products set category_id = p_reassign_to, updated_by = v_actor
  where organization_id = p_org and category_id = any (v_ids);
  get diagnostics v_reassigned = row_count;
  return jsonb_build_object('deletedCategories', v_deleted, 'reassignedProducts', v_reassigned);
end $$;
revoke all on function public.catalog_delete_category(uuid, uuid, uuid) from public, anon;
grant execute on function public.catalog_delete_category(uuid, uuid, uuid) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- catalog_save_collection: collection row + ordered items in one transaction.
-- -----------------------------------------------------------------------------
create or replace function public.catalog_save_collection(p_collection jsonb, p_expected_version integer default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_org uuid := (p_collection ->> 'organizationId')::uuid;
  v_id uuid := (p_collection ->> 'id')::uuid;
  v_product_ids uuid[] := coalesce(array(select (x #>> '{}')::uuid from jsonb_array_elements(coalesce(p_collection -> 'productIds', '[]'::jsonb)) x), '{}'::uuid[]);
  v_old public.product_collections%rowtype;
  v_constraint text;
begin
  if v_org is null or v_id is null then
    raise exception 'VALIDATION_FAILED: collection id and organizationId are required';
  end if;
  perform app.catalog_require(v_org, 'product.manage');
  if exists (select 1 from unnest(v_product_ids) x where not exists (select 1 from public.products p where p.id = x and p.organization_id = v_org and p.deleted_at is null)) then
    raise exception 'CATALOG_PRODUCT_NOT_FOUND: one or more products do not exist in this organization';
  end if;
  begin
    if p_expected_version is null then
      if exists (select 1 from public.product_collections where id = v_id) then
        raise exception 'CONFLICT: collection % already exists', v_id;
      end if;
      insert into public.product_collections (id, organization_id, name, slug, description, visible_from, visible_until, sort_order, is_featured, cover_file_id, deleted_at, created_by, updated_by)
      values (v_id, v_org, p_collection ->> 'name', p_collection ->> 'slug', p_collection ->> 'description',
        (p_collection ->> 'visibleFrom')::timestamptz, (p_collection ->> 'visibleUntil')::timestamptz,
        coalesce((p_collection ->> 'sortOrder')::integer, 0), coalesce((p_collection ->> 'isFeatured')::boolean, false),
        (p_collection ->> 'coverFileId')::uuid, (p_collection ->> 'deletedAt')::timestamptz, v_actor, v_actor);
    else
      select * into v_old from public.product_collections where id = v_id and organization_id = v_org for update;
      if v_old.id is null then
        raise exception 'CATALOG_COLLECTION_NOT_FOUND: collection % not found', v_id;
      end if;
      if v_old.version <> p_expected_version then
        raise exception 'CONFLICT: expected version %, found %', p_expected_version, v_old.version;
      end if;
      update public.product_collections set
        name = coalesce(p_collection ->> 'name', name),
        slug = coalesce(p_collection ->> 'slug', slug),
        description = p_collection ->> 'description',
        visible_from = (p_collection ->> 'visibleFrom')::timestamptz,
        visible_until = (p_collection ->> 'visibleUntil')::timestamptz,
        sort_order = coalesce((p_collection ->> 'sortOrder')::integer, sort_order),
        is_featured = coalesce((p_collection ->> 'isFeatured')::boolean, is_featured),
        cover_file_id = (p_collection ->> 'coverFileId')::uuid,
        deleted_at = (p_collection ->> 'deletedAt')::timestamptz,
        updated_by = v_actor
      where id = v_id;
      delete from public.product_collection_items where collection_id = v_id;
    end if;
    insert into public.product_collection_items (collection_id, product_id, organization_id, sort_order, created_by, updated_by)
    select v_id, x.id, v_org, x.ord - 1, v_actor, v_actor from unnest(v_product_ids) with ordinality as x(id, ord)
    on conflict (collection_id, product_id) do nothing;
  exception when unique_violation or check_violation or foreign_key_violation then
    get stacked diagnostics v_constraint = constraint_name;
    raise exception '%: %', app.catalog_error_code(sqlstate, sqlerrm, v_constraint), sqlerrm;
  end;
  return app.catalog_collection_json(v_id);
end $$;
revoke all on function public.catalog_save_collection(jsonb, integer) from public, anon;
grant execute on function public.catalog_save_collection(jsonb, integer) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Read models (security invoker: RLS applies, so product.view is checked by the select policies).
-- -----------------------------------------------------------------------------
create or replace function public.catalog_list_products(
  p_org uuid,
  p_filter jsonb default '{}'::jsonb,
  p_sort text default 'newest',
  p_limit integer default 26,
  p_cursor jsonb default null
) returns jsonb
language plpgsql stable security invoker set search_path = public, extensions as $$
declare
  v_status text := coalesce(p_filter ->> 'status', 'live');
  v_type text := p_filter ->> 'type';
  v_category uuid := (p_filter ->> 'categoryId')::uuid;
  v_category_path text;
  v_published boolean := (p_filter ->> 'isPublished')::boolean;
  v_featured boolean := (p_filter ->> 'isFeatured')::boolean;
  v_tag text := lower(nullif(trim(p_filter ->> 'tag'), ''));
  v_text text := lower(nullif(trim(p_filter ->> 'text'), ''));
  v_collection uuid := (p_filter ->> 'collectionId')::uuid;
  v_cursor_key text := p_cursor ->> 'key';
  v_cursor_id uuid := (p_cursor ->> 'id')::uuid;
  v_limit integer := least(greatest(coalesce(p_limit, 26), 1), 101);
  v_result jsonb;
begin
  -- an unknown sort would order by id alone while the cursor compares timestamps: refuse it
  if p_sort is null or p_sort not in ('newest', 'updated', 'name') then
    raise exception 'VALIDATION_FAILED: sort must be newest, updated or name';
  end if;
  if v_category is not null then
    select path into v_category_path from public.product_categories where id = v_category and organization_id = p_org and deleted_at is null;
    if v_category_path is null then
      return '[]'::jsonb;
    end if;
  end if;
  select coalesce(jsonb_agg(app.catalog_product_json(s.id) order by s.rn), '[]'::jsonb) into v_result
  from (
    select p.id,
      row_number() over (order by
        case when p_sort = 'name' then lower(p.name) collate "C" end asc,
        case when p_sort = 'name' then p.id end asc,
        case when p_sort = 'updated' then date_trunc('milliseconds', p.updated_at) end desc,
        case when p_sort = 'newest' then date_trunc('milliseconds', p.created_at) end desc,
        case when p_sort <> 'name' then p.id end desc) as rn
    from public.products p
    where p.organization_id = p_org
      and case v_status when 'all' then true when 'live' then p.status <> 'archived' else p.status = v_status end
      and (v_type is null or p.type = v_type)
      and (v_category_path is null or p.category_id in (
        select c.id from public.product_categories c
        where c.organization_id = p_org and c.deleted_at is null and (c.id = v_category or c.path like v_category_path || '/%')))
      and (v_published is null or p.is_published = v_published)
      and (v_featured is null or p.is_featured = v_featured)
      and (v_tag is null or v_tag = any (p.tags))
      and (v_collection is null or exists (select 1 from public.product_collection_items i where i.collection_id = v_collection and i.product_id = p.id))
      and (v_text is null or position(v_text in lower(p.name)) > 0 or exists (
        select 1 from public.product_variants v where v.product_id = p.id and v.is_active
          and (position(v_text in lower(coalesce(v.sku, ''))) > 0 or position(v_text in lower(coalesce(v.barcode, ''))) > 0)))
      and (p_cursor is null or case p_sort
        -- the cursor carries the raw name; lowering it here keeps one definition of the sort key
        when 'name' then (lower(p.name) collate "C", p.id) > (lower(v_cursor_key) collate "C", v_cursor_id)
        when 'updated' then (date_trunc('milliseconds', p.updated_at), p.id) < (v_cursor_key::timestamptz, v_cursor_id)
        else (date_trunc('milliseconds', p.created_at), p.id) < (v_cursor_key::timestamptz, v_cursor_id) end)
    order by rn
    limit v_limit
  ) s;
  return v_result;
end $$;
revoke all on function public.catalog_list_products(uuid, jsonb, text, integer, jsonb) from public, anon;
grant execute on function public.catalog_list_products(uuid, jsonb, text, integer, jsonb) to authenticated, service_role;

-- Trigram search on name, variant name, SKU and barcode; exact 1, prefix 0.9, substring 0.5,
-- similarity >= 0.3 capped at 0.89 (the in-memory adapter ranks the same way).
create or replace function public.catalog_search(p_org uuid, p_query text, p_limit integer default 20, p_include_draft boolean default false) returns jsonb
language plpgsql stable security invoker set search_path = public, extensions as $$
declare
  q text := lower(trim(coalesce(p_query, '')));
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
begin
  if q = '' then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(h) - 'rn' order by h.rn)
    from (
      select x.*, row_number() over (order by x.score desc, x.name, x."variantId") as rn
      from (
        select p.id as "productId", v.id as "variantId", p.name, v.name as "variantName", v.sku, v.barcode, p.unit, v.currency,
          v.selling_minor as "sellingMinor", p.primary_image_file_id as "primaryImageFileId",
          greatest(
            case when q in (lower(p.name), lower(coalesce(v.name, '')), lower(coalesce(v.sku, '')), lower(coalesce(v.barcode, ''))) then 1 else 0 end,
            case when left(lower(p.name), length(q)) = q or left(lower(coalesce(v.name, '')), length(q)) = q
                   or left(lower(coalesce(v.sku, '')), length(q)) = q or left(lower(coalesce(v.barcode, '')), length(q)) = q then 0.9 else 0 end,
            case when position(q in lower(p.name)) > 0 or position(q in lower(coalesce(v.name, ''))) > 0
                   or position(q in lower(coalesce(v.sku, ''))) > 0 or position(q in lower(coalesce(v.barcode, ''))) > 0 then 0.5 else 0 end,
            -- similarity() returns real; cast so the constants above keep double precision
            case when similarity(p.name, q) >= 0.3 then least(similarity(p.name, q)::double precision, 0.89) else 0 end,
            case when similarity(coalesce(v.name, ''), q) >= 0.3 then least(similarity(coalesce(v.name, ''), q)::double precision, 0.89) else 0 end,
            case when similarity(coalesce(v.sku, ''), q) >= 0.3 then least(similarity(coalesce(v.sku, ''), q)::double precision, 0.89) else 0 end,
            case when similarity(coalesce(v.barcode, ''), q) >= 0.3 then least(similarity(coalesce(v.barcode, ''), q)::double precision, 0.89) else 0 end
          )::double precision as score
        from public.products p
        join public.product_variants v on v.product_id = p.id and v.is_active
        where p.organization_id = p_org and p.status <> 'archived' and (p_include_draft or p.status = 'active')
      ) x
      where x.score > 0
      order by rn
      limit v_limit
    ) h
  ), '[]'::jsonb);
end $$;
revoke all on function public.catalog_search(uuid, text, integer, boolean) from public, anon;
grant execute on function public.catalog_search(uuid, text, integer, boolean) to authenticated, service_role;

-- A scanned code is a barcode first and a SKU second: each is unique per organization, but one
-- variant's barcode may be another's SKU, and the POS scanner reads barcodes.
create or replace function public.catalog_lookup_barcode(p_org uuid, p_code text) returns jsonb
language sql stable security invoker set search_path = public as $$
  select app.catalog_snapshot_json(v.id)
  from public.product_variants v
  join public.products p on p.id = v.product_id
  where v.organization_id = p_org and p.status = 'active' and v.is_active
    and (v.barcode = trim(p_code) or v.sku = upper(trim(p_code)))
  order by case when v.barcode = trim(p_code) then 0 else 1 end, v.created_at, v.id
  limit 1
$$;
revoke all on function public.catalog_lookup_barcode(uuid, text) from public, anon;
grant execute on function public.catalog_lookup_barcode(uuid, text) to authenticated, service_role;

create or replace function public.catalog_snapshots(p_org uuid, p_variant_ids uuid[]) returns jsonb
language sql stable security invoker set search_path = public as $$
  select coalesce(jsonb_agg(app.catalog_snapshot_json(v.id) order by v.created_at, v.id), '[]'::jsonb)
  from public.product_variants v
  join public.products p on p.id = v.product_id
  where v.organization_id = p_org and v.is_active and p.deleted_at is null and v.id = any (p_variant_ids)
$$;
revoke all on function public.catalog_snapshots(uuid, uuid[]) from public, anon;
grant execute on function public.catalog_snapshots(uuid, uuid[]) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Import: rows arrive pre-validated and grouped into products (see domain/import-spec.ts). Rows are
-- matched to products by SKU; a group whose SKUs belong to several products is refused; existing
-- SKUs update their variant, new SKUs become new variants or new products. Each group runs in its own
-- sub-transaction so one bad group never rolls back the others. preview = report only.
-- -----------------------------------------------------------------------------
create or replace function app.catalog_import_errors(p_variants jsonb, p_code text, p_message text) returns jsonb
language sql immutable as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'rowNumber', (x ->> 'rowNumber')::integer, 'sku', x ->> 'sku', 'action', 'error', 'productId', null, 'variantId', null,
    'issues', jsonb_build_array(jsonb_build_object('rowNumber', (x ->> 'rowNumber')::integer, 'column', null, 'code', p_code, 'message', p_message)))
    order by (x ->> 'rowNumber')::integer), '[]'::jsonb)
  from jsonb_array_elements(coalesce(p_variants, '[]'::jsonb)) x
$$;

-- Existing axes keep order and spelling; values and axes from the file are appended (case-insensitive).
create or replace function app.catalog_merge_axes(p_existing jsonb, p_incoming jsonb) returns jsonb
language plpgsql immutable as $$
declare
  v_result jsonb := coalesce(p_existing, '[]'::jsonb);
  v_axis jsonb;
  v_value text;
  v_index integer;
  v_values jsonb;
begin
  for v_axis in select * from jsonb_array_elements(coalesce(p_incoming, '[]'::jsonb)) loop
    select i - 1 into v_index from jsonb_array_elements(v_result) with ordinality as t(a, i) where lower(a ->> 'name') = lower(v_axis ->> 'name');
    if v_index is null then
      v_result := v_result || jsonb_build_array(v_axis);
      continue;
    end if;
    v_values := v_result -> v_index -> 'values';
    for v_value in select * from jsonb_array_elements_text(coalesce(v_axis -> 'values', '[]'::jsonb)) loop
      if not exists (select 1 from jsonb_array_elements_text(v_values) e where lower(e) = lower(v_value)) then
        v_values := v_values || to_jsonb(v_value);
      end if;
    end loop;
    v_result := jsonb_set(v_result, array[v_index::text, 'values'], v_values);
  end loop;
  return v_result;
end $$;

create or replace function app.catalog_import_group(p_org uuid, p_group jsonb, p_mode text, p_actor uuid, p_correlation_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_variants jsonb := coalesce(p_group -> 'variants', '[]'::jsonb);
  v_skus text[] := coalesce(array(select x ->> 'sku' from jsonb_array_elements(coalesce(p_group -> 'variants', '[]'::jsonb)) x), '{}'::text[]);
  v_hits jsonb := '{}'::jsonb;
  v_hit jsonb;
  v_row jsonb;
  v_target uuid;
  v_product public.products%rowtype;
  v_has_variants boolean := coalesce((p_group ->> 'hasVariants')::boolean, false);
  v_status text := coalesce(p_group ->> 'status', 'active');
  v_tags text[] := coalesce(array(select jsonb_array_elements_text(coalesce(p_group -> 'tags', '[]'::jsonb))), '{}'::text[]);
  v_axes jsonb;
  v_options jsonb;
  v_name text;
  v_constraint text;
begin
  select coalesce(jsonb_object_agg(v.sku, jsonb_build_object('productId', v.product_id, 'variantId', v.id)), '{}'::jsonb) into v_hits
  from public.product_variants v join public.products p on p.id = v.product_id
  where v.organization_id = p_org and v.is_active and p.deleted_at is null and v.sku = any (v_skus);
  for v_row in select * from jsonb_array_elements(v_variants) loop
    v_hit := v_hits -> (v_row ->> 'sku');
    if v_hit is not null then
      v_target := (v_hit ->> 'productId')::uuid;
      exit;
    end if;
  end loop;
  if v_target is not null and exists (select 1 from jsonb_each(v_hits) h where (h.value ->> 'productId')::uuid <> v_target) then
    return app.catalog_import_errors(v_variants, 'SKU_IN_OTHER_PRODUCT', 'a sku of this product belongs to another product');
  end if;
  if v_target is not null then
    select * into v_product from public.products where id = v_target;
    if v_product.has_variants and not v_has_variants then
      return app.catalog_import_errors(v_variants, 'OPTIONS_REQUIRED', 'the existing product has options');
    end if;
  end if;
  if p_mode = 'preview' then
    return (select jsonb_agg(jsonb_build_object(
      'rowNumber', (x ->> 'rowNumber')::integer, 'sku', x ->> 'sku',
      'action', case when v_hits ? (x ->> 'sku') then 'update' else 'create' end,
      'productId', v_target, 'variantId', (v_hits -> (x ->> 'sku') ->> 'variantId')::uuid, 'issues', '[]'::jsonb)
      order by (x ->> 'rowNumber')::integer) from jsonb_array_elements(v_variants) x);
  end if;
  -- Variants are written the way buildVariants writes them in TypeScript: options in the spelling of
  -- the (merged) axes, unnamed option variants named after their options ("M / Red"), no name or
  -- options without axes; app.catalog_check_variants then refuses what the domain would refuse
  -- (a repeated combination, a variant missing a new axis, too many axes or variants).
  begin
    if v_target is null then
      v_target := gen_random_uuid();
      v_axes := case when v_has_variants then coalesce(p_group -> 'optionAxes', '[]'::jsonb) else '[]'::jsonb end;
      insert into public.products (id, organization_id, type, name, slug, description, status, category_id, tags, hsn_sac, tax_rate_bp,
        cess_bp, is_tax_inclusive, unit, has_variants, option_axes, attributes, deleted_at, created_by, updated_by)
      values (v_target, p_org, coalesce(p_group ->> 'type', 'product'), p_group ->> 'name',
        app.catalog_free_product_slug(p_org, app.catalog_slugify(p_group ->> 'name')), p_group ->> 'description', v_status,
        (p_group ->> 'categoryId')::uuid, v_tags, p_group ->> 'hsnSac', coalesce((p_group ->> 'taxRateBp')::integer, 0),
        coalesce((p_group ->> 'cessBp')::integer, 0), coalesce((p_group ->> 'isTaxInclusive')::boolean, false),
        coalesce(p_group ->> 'unit', 'pcs'), v_has_variants, v_axes, '{}'::jsonb,
        case when v_status = 'archived' then now() else null end, p_actor, p_actor);
      -- the first row is the default, like the first draft
      insert into public.product_variants (product_id, organization_id, name, options, sku, barcode, currency, mrp_minor, selling_minor,
        cost_minor, wholesale_tiers, is_default, is_active, track_inventory, reorder_level_scaled, created_by, updated_by)
      select v_target, p_org,
        case when v_has_variants then coalesce(nullif(trim(x ->> 'name'), ''), app.catalog_variant_name(o.options, v_axes)) end,
        o.options, x ->> 'sku', x ->> 'barcode', coalesce(x ->> 'currency', 'INR'),
        (x ->> 'mrpMinor')::bigint, (x ->> 'sellingMinor')::bigint, (x ->> 'costMinor')::bigint, coalesce(x -> 'wholesaleTiers', '[]'::jsonb),
        ord = 1, true, coalesce((x ->> 'trackInventory')::boolean, true), (x ->> 'reorderLevelScaled')::bigint, p_actor, p_actor
      from jsonb_array_elements(v_variants) with ordinality as t(x, ord)
      cross join lateral (select case when v_has_variants
        then coalesce(app.catalog_canonical_options(coalesce(x -> 'options', '{}'::jsonb), v_axes), coalesce(x -> 'options', '{}'::jsonb))
        else '{}'::jsonb end as options) o;
    else
      select * into v_product from public.products where id = v_target for update;
      v_axes := case when v_has_variants
        then app.catalog_merge_axes(v_product.option_axes, coalesce(p_group -> 'optionAxes', '[]'::jsonb)) else '[]'::jsonb end;
      perform set_config('app.catalog_publish', 'on', true);
      update public.products set
        type = coalesce(p_group ->> 'type', type),
        name = coalesce(p_group ->> 'name', name),
        unit = coalesce(p_group ->> 'unit', unit),
        description = coalesce(p_group ->> 'description', description),
        category_id = coalesce((p_group ->> 'categoryId')::uuid, category_id),
        tags = case when cardinality(v_tags) > 0 then v_tags else tags end,
        hsn_sac = p_group ->> 'hsnSac',
        tax_rate_bp = coalesce((p_group ->> 'taxRateBp')::integer, 0),
        cess_bp = coalesce((p_group ->> 'cessBp')::integer, 0),
        is_tax_inclusive = coalesce((p_group ->> 'isTaxInclusive')::boolean, false),
        status = v_status,
        has_variants = v_has_variants,
        option_axes = v_axes,
        is_published = case when v_status = 'active' then is_published else false end,
        is_featured = case when v_status = 'active' then is_featured else false end,
        published_at = case when v_status = 'active' then published_at else null end,
        deleted_at = case when v_status = 'archived' then coalesce(deleted_at, now()) else null end,
        updated_by = p_actor
      where id = v_target;
      perform set_config('app.catalog_publish', '', true);
      if v_product.is_published and v_status <> 'active' then
        perform app.append_event('ProductUnpublished', 1, p_org, p_actor, jsonb_build_object('organizationId', p_org, 'productId', v_target), p_correlation_id);
      end if;
      -- a product without options that now receives option rows retires its old default variant
      if v_has_variants and not v_product.has_variants then
        update public.product_variants set is_active = false, is_default = false
        where product_id = v_target and is_active and (sku is null or sku <> all (v_skus));
      end if;
      for v_row in select * from jsonb_array_elements(v_variants) loop
        v_hit := v_hits -> (v_row ->> 'sku');
        v_options := case when v_has_variants
          then coalesce(app.catalog_canonical_options(coalesce(v_row -> 'options', '{}'::jsonb), v_axes), coalesce(v_row -> 'options', '{}'::jsonb))
          else '{}'::jsonb end;
        v_name := case when v_has_variants then coalesce(nullif(trim(v_row ->> 'name'), ''), app.catalog_variant_name(v_options, v_axes)) end;
        if v_hit is not null then
          -- The CSV contract has no tier or default column: an updated variant keeps its wholesale tiers
          -- (the tier checks refuse a new MRP below one of them) and its default flag. Kept tiers are
          -- minor units of the stored currency, so a row that switches the currency cannot keep them.
          if exists (select 1 from public.product_variants where id = (v_hit ->> 'variantId')::uuid
                     and currency <> coalesce(v_row ->> 'currency', 'INR') and wholesale_tiers <> '[]'::jsonb) then
            raise exception 'CATALOG_INVALID_PRICING: the wholesale tiers of % are priced in its current currency', v_row ->> 'sku';
          end if;
          update public.product_variants set
            name = v_name, options = v_options, barcode = v_row ->> 'barcode',
            currency = coalesce(v_row ->> 'currency', 'INR'), mrp_minor = (v_row ->> 'mrpMinor')::bigint,
            selling_minor = (v_row ->> 'sellingMinor')::bigint, cost_minor = (v_row ->> 'costMinor')::bigint,
            track_inventory = coalesce((v_row ->> 'trackInventory')::boolean, true),
            reorder_level_scaled = (v_row ->> 'reorderLevelScaled')::bigint, updated_by = p_actor
          where id = (v_hit ->> 'variantId')::uuid;
        else
          insert into public.product_variants (product_id, organization_id, name, options, sku, barcode, currency, mrp_minor, selling_minor,
            cost_minor, wholesale_tiers, is_default, is_active, track_inventory, reorder_level_scaled, created_by, updated_by)
          values (v_target, p_org, v_name, v_options, v_row ->> 'sku', v_row ->> 'barcode',
            coalesce(v_row ->> 'currency', 'INR'), (v_row ->> 'mrpMinor')::bigint, (v_row ->> 'sellingMinor')::bigint, (v_row ->> 'costMinor')::bigint,
            coalesce(v_row -> 'wholesaleTiers', '[]'::jsonb), false, true, coalesce((v_row ->> 'trackInventory')::boolean, true),
            (v_row ->> 'reorderLevelScaled')::bigint, p_actor, p_actor);
        end if;
      end loop;
      -- only a product that switched to options can lose its default (retired above): the first row of
      -- the file takes over, as the first draft does in buildVariants
      if not exists (select 1 from public.product_variants where product_id = v_target and is_active and is_default) then
        update public.product_variants set is_default = true
        where id = (select pv.id from jsonb_array_elements(v_variants) with ordinality as t(x, ord)
                    join public.product_variants pv on pv.product_id = v_target and pv.is_active and pv.sku = t.x ->> 'sku'
                    order by t.ord limit 1);
      end if;
      perform app.append_event('ProductUpdated', 1, p_org, p_actor,
        jsonb_build_object('organizationId', p_org, 'productId', v_target, 'changedFields', '["import"]'::jsonb), p_correlation_id);
    end if;
    perform app.catalog_check_variants(v_target);
    return (select jsonb_agg(jsonb_build_object(
      'rowNumber', (x ->> 'rowNumber')::integer, 'sku', x ->> 'sku',
      'action', case when v_hits ? (x ->> 'sku') then 'update' else 'create' end,
      'productId', v_target,
      'variantId', (select pv.id from public.product_variants pv where pv.product_id = v_target and pv.sku = x ->> 'sku' and pv.is_active limit 1),
      'issues', '[]'::jsonb) order by (x ->> 'rowNumber')::integer) from jsonb_array_elements(v_variants) x);
  exception when others then
    get stacked diagnostics v_constraint = constraint_name;
    return app.catalog_import_errors(v_variants, app.catalog_error_code(sqlstate, sqlerrm, v_constraint), sqlerrm);
  end;
end $$;
revoke all on function app.catalog_import_group(uuid, jsonb, text, uuid, text) from public, anon, authenticated;

create or replace function public.catalog_import(p_org uuid, p_rows jsonb, p_mode text default 'preview', p_correlation_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_group jsonb;
  v_results jsonb := '[]'::jsonb;
begin
  perform app.catalog_require(p_org, 'product.manage');
  if p_mode not in ('preview', 'commit') then
    raise exception 'VALIDATION_FAILED: mode must be preview or commit';
  end if;
  if jsonb_typeof(coalesce(p_rows, '[]'::jsonb)) <> 'array' then
    raise exception 'VALIDATION_FAILED: rows must be an array of product groups';
  end if;
  for v_group in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    v_results := v_results || coalesce(app.catalog_import_group(p_org, v_group, p_mode, v_actor, p_correlation_id), '[]'::jsonb);
  end loop;
  return v_results;
end $$;
revoke all on function public.catalog_import(uuid, jsonb, text, text) from public, anon;
grant execute on function public.catalog_import(uuid, jsonb, text, text) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Bulk edit: one patch (price %, tax, category, tags, status) over a selection. Each product is its
-- own sub-transaction: an invariant breach (selling above MRP) skips it with a reason.
-- -----------------------------------------------------------------------------
create or replace function app.catalog_apply_percent(p_amount bigint, p_percent numeric, p_rounding text) returns bigint
language sql immutable as $$
  select case when p_rounding = 'rupee'
    then round(round(p_amount * (100 + p_percent) / 100) / 100) * 100
    else round(p_amount * (100 + p_percent) / 100) end::bigint
$$;

create or replace function public.catalog_bulk_edit(p_org uuid, p_ids uuid[], p_patch jsonb, p_correlation_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_id uuid;
  v_p public.products%rowtype;
  v_outcomes jsonb := '[]'::jsonb;
  v_changed text[];
  v_price jsonb := case when jsonb_typeof(p_patch -> 'price') = 'object' then p_patch -> 'price' end;
  v_tax jsonb := case when jsonb_typeof(p_patch -> 'tax') = 'object' then p_patch -> 'tax' end;
  v_set_category boolean := coalesce((p_patch ->> 'setCategory')::boolean, false);
  v_category uuid := (p_patch ->> 'categoryId')::uuid;
  -- tags are normalised like validateTags: trimmed, lower-cased, inner whitespace collapsed
  v_add text[] := coalesce(array(select regexp_replace(lower(trim(t)), '\s+', ' ', 'g') from jsonb_array_elements_text(coalesce(p_patch -> 'addTags', '[]'::jsonb)) t where trim(t) <> ''), '{}'::text[]);
  v_remove text[] := coalesce(array(select regexp_replace(lower(trim(t)), '\s+', ' ', 'g') from jsonb_array_elements_text(coalesce(p_patch -> 'removeTags', '[]'::jsonb)) t), '{}'::text[]);
  v_status text := p_patch ->> 'status';
  v_pct numeric;
  v_field text;
  v_rounding text;
  v_tags text[];
  v_tag text;
  v_next_status text;
  v_rate integer;
  v_cess integer;
  v_hsn text;
  v_constraint text;
  v_seen uuid[] := '{}'::uuid[];
begin
  perform app.catalog_require(p_org, 'product.manage');
  if v_price is null and v_tax is null and not v_set_category and cardinality(v_add) = 0 and cardinality(v_remove) = 0 and v_status is null then
    raise exception 'CATALOG_EMPTY_PATCH: nothing to change';
  end if;
  if v_price is not null then
    v_pct := (v_price ->> 'percent')::numeric;
    v_field := v_price ->> 'field';
    v_rounding := coalesce(v_price ->> 'rounding', 'none');
    if v_pct is null or v_pct < -100 or v_field not in ('selling', 'mrp', 'cost') then
      raise exception 'CATALOG_INVALID_PRICING: percent must be a number of at least -100 for selling, mrp or cost';
    end if;
  end if;
  if v_set_category and v_category is not null
     and not exists (select 1 from public.product_categories where id = v_category and organization_id = p_org and deleted_at is null) then
    raise exception 'CATALOG_CATEGORY_NOT_FOUND: category % not found', v_category;
  end if;
  if exists (select 1 from unnest(v_add) t where t !~ '^[a-z0-9][a-z0-9 _-]{0,39}$') then
    raise exception 'VALIDATION_FAILED: tags are lower-case words, digits, spaces, dashes or underscores';
  end if;
  foreach v_id in array coalesce(p_ids, '{}'::uuid[]) loop
    if v_id = any (v_seen) then continue; end if;
    v_seen := v_seen || v_id;
    begin
      select * into v_p from public.products where id = v_id and organization_id = p_org for update;
      if v_p.id is null then
        raise exception 'CATALOG_PRODUCT_NOT_FOUND: product % not found', v_id;
      end if;
      if v_p.status = 'archived' then
        raise exception 'INVALID_STATE_TRANSITION: archived products are skipped';
      end if;
      v_changed := '{}'::text[];
      if v_price is not null then
        update public.product_variants set
          selling_minor = case when v_field = 'selling' then app.catalog_apply_percent(selling_minor, v_pct, v_rounding) else selling_minor end,
          mrp_minor = case when v_field = 'mrp' then app.catalog_apply_percent(mrp_minor, v_pct, v_rounding) else mrp_minor end,
          cost_minor = case when v_field = 'cost' then app.catalog_apply_percent(cost_minor, v_pct, v_rounding) else cost_minor end,
          updated_by = v_actor
        where product_id = v_id and is_active;
        v_changed := array_append(v_changed, 'pricing');
      end if;
      v_rate := v_p.tax_rate_bp;
      v_cess := v_p.cess_bp;
      v_hsn := v_p.hsn_sac;
      if v_tax is not null then
        v_rate := case when v_tax ? 'taxRateBasisPoints' then (v_tax ->> 'taxRateBasisPoints')::integer else v_rate end;
        v_cess := case when v_tax ? 'cessBasisPoints' then (v_tax ->> 'cessBasisPoints')::integer else v_cess end;
        if v_tax ? 'hsnSac' then
          v_hsn := nullif(trim(v_tax ->> 'hsnSac'), '');
        end if;
        if v_rate not between 0 and 10000 or v_cess not between 0 and 10000 then
          raise exception 'CATALOG_INVALID_TAX: rates are basis points between 0 and 10000';
        end if;
        -- an HSN code on a service or a SAC code on goods fails products_hsn_sac_matches_type, which
        -- the handler below reports as CATALOG_INVALID_TAX (the rule of validateTax)
        v_changed := array_append(v_changed, 'tax');
      end if;
      if v_set_category and v_category is distinct from v_p.category_id then
        v_changed := array_append(v_changed, 'category');
      end if;
      v_tags := v_p.tags;
      if cardinality(v_add) > 0 or cardinality(v_remove) > 0 then
        -- kept tags stay in order, added tags follow in first-seen order, nothing repeats
        v_tags := coalesce(array(select t from unnest(v_tags) with ordinality as u(t, i) where t <> all (v_remove) order by i), '{}'::text[]);
        foreach v_tag in array v_add loop
          if v_tag <> all (v_tags) then
            v_tags := v_tags || v_tag;
          end if;
        end loop;
        if cardinality(v_tags) > 30 then
          raise exception 'VALIDATION_FAILED: at most 30 tags';
        end if;
        if v_tags <> v_p.tags then
          v_changed := array_append(v_changed, 'tags');
        end if;
      end if;
      v_next_status := v_p.status;
      if v_status is not null and v_status <> v_p.status then
        if v_status not in ('draft', 'active') then
          raise exception 'INVALID_STATE_TRANSITION: % -> %', v_p.status, v_status;
        end if;
        v_next_status := v_status;
        v_changed := array_append(v_changed, 'status');
      end if;
      if cardinality(v_changed) = 0 then
        v_outcomes := v_outcomes || jsonb_build_object('productId', v_id, 'status', 'skipped', 'reason', 'NO_CHANGE');
        continue;
      end if;
      perform set_config('app.catalog_publish', 'on', true);
      update public.products set
        tax_rate_bp = v_rate,
        cess_bp = v_cess,
        hsn_sac = v_hsn,
        is_tax_inclusive = case when v_tax is not null and v_tax ? 'isTaxInclusive' then (v_tax ->> 'isTaxInclusive')::boolean else is_tax_inclusive end,
        category_id = case when v_set_category then v_category else category_id end,
        tags = v_tags,
        status = v_next_status,
        is_published = case when v_next_status = 'active' then is_published else false end,
        is_featured = case when v_next_status = 'active' then is_featured else false end,
        published_at = case when v_next_status = 'active' then published_at else null end,
        updated_by = v_actor
      where id = v_id;
      perform set_config('app.catalog_publish', '', true);
      if v_p.is_published and v_next_status <> 'active' then
        perform app.append_event('ProductUnpublished', 1, p_org, v_actor, jsonb_build_object('organizationId', p_org, 'productId', v_id), p_correlation_id);
      end if;
      perform app.append_event('ProductUpdated', 1, p_org, v_actor,
        jsonb_build_object('organizationId', p_org, 'productId', v_id, 'changedFields', to_jsonb(v_changed)), p_correlation_id);
      v_outcomes := v_outcomes || jsonb_build_object('productId', v_id, 'status', 'updated', 'reason', null);
    exception when others then
      get stacked diagnostics v_constraint = constraint_name;
      v_outcomes := v_outcomes || jsonb_build_object('productId', v_id, 'status', 'skipped', 'reason', app.catalog_error_code(sqlstate, sqlerrm, v_constraint));
    end;
  end loop;
  return v_outcomes;
end $$;
revoke all on function public.catalog_bulk_edit(uuid, uuid[], jsonb, text) from public, anon;
grant execute on function public.catalog_bulk_edit(uuid, uuid[], jsonb, text) to authenticated, service_role;
