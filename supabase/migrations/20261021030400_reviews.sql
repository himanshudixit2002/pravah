-- =============================================================================
-- reviews: customers review businesses and their products (1-5 stars, title, body, up to five photos);
-- an invoice of theirs from that business, issued within 90 days, earns the verified-purchase badge.
-- One live review per reviewer and subject, editable by its author for 30 days with every edit kept;
-- one business reply (editable); helpful votes; moderation outcomes arrive from platform-admin as
-- ReviewModerated and are applied by the worker; cached rating aggregates per business and product are
-- recomputed by trigger, which also appends RatingAggregateChanged.
--
-- Public reads: anonymous callers never read a review table. They call reviews_list_public and
-- reviews_get_public (security definer), which return published reviews of public subjects with the
-- author's name masked ("Priya M.") and no account, customer or invoice ids. rating_aggregates holds
-- only counts and averages and is the one table anyone may select.
--
-- Convention: functions raise 'CODE: detail'; the TypeScript adapters map CODE to domain errors.
-- The review.reply permission ("Reply to and report reviews") is registered by the foundation.
-- See docs/modules/reviews.md.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  subject_type text not null check (subject_type in ('business', 'product')),
  -- a business review's subject is the organization itself; a product review's, one of its products
  subject_id uuid not null,
  -- the product of a product review, so a composite foreign key keeps it inside the organization
  product_id uuid generated always as (case when subject_type = 'product' then subject_id end) stored,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- the reviewer's customer record at the business (set by reviews_post, never by clients)
  customer_id uuid,
  rating smallint not null check (rating between 1 and 5),
  title text check (title is null or (length(title) between 1 and 120 and title !~ '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]')),
  body text check (body is null or (length(body) between 1 and 4000 and body !~ '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]')),
  photo_file_ids uuid[] not null default '{}' check (cardinality(photo_file_ids) <= 5 and array_position(photo_file_ids, null) is null),
  invoice_id uuid,
  verified_purchase boolean not null default false,
  status text not null default 'visible' check (status in ('visible', 'hidden', 'removed')),
  removed_reason text check (removed_reason in ('author', 'moderation')),
  removed_at timestamptz,
  moderation_reason text check (moderation_reason is null or length(moderation_reason) <= 1000),
  moderated_by text check (moderated_by is null or length(moderated_by) <= 128),
  moderated_at timestamptz,
  edited_at timestamptz,
  -- superseded versions, oldest first: [{ rating, title, body, photoFileIds, replacedAt }]
  edit_history jsonb not null default '[]' check (jsonb_typeof(edit_history) = 'array' and jsonb_array_length(edit_history) <= 10),
  helpful_count integer not null default 0 check (helpful_count >= 0),
  -- content version: bumps on edits and status changes, never on helpful votes (reviews_bump_content_version)
  version integer not null default 1,
  -- Millisecond precision: list cursors travel through JavaScript dates and must match their row exactly.
  created_at timestamptz not null default date_trunc('milliseconds', now()),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint reviews_business_subject_is_organization check (subject_type <> 'business' or subject_id = organization_id),
  constraint reviews_removed_consistent check ((status = 'removed') = (removed_reason is not null and removed_at is not null)),
  constraint reviews_verified_needs_invoice check (not verified_purchase or invoice_id is not null),
  constraint reviews_created_at_ms check (created_at = date_trunc('milliseconds', created_at)),
  -- target of the replies' and votes' composite keys: they can never hang off another tenant's review
  constraint reviews_id_organization_id_key unique (id, organization_id),
  constraint reviews_product_same_org_fkey foreign key (organization_id, product_id)
    references public.products (organization_id, id) on delete cascade,
  constraint reviews_customer_same_org_fkey foreign key (customer_id, organization_id)
    references public.customers (id, organization_id) on delete set null (customer_id)
);
comment on table public.reviews is 'Customer reviews of a business or one of its products. Written only through the reviews_* functions; read by their author, by members holding review.reply and, masked, by anyone through reviews_list_public.';
-- explain: one live review per reviewer and subject; removed reviews free the slot
create unique index reviews_one_live_per_subject_idx on public.reviews (subject_type, subject_id, user_id) where status <> 'removed';
-- explain: the public listing, one index per sort, each ending in the (created_at, id) tiebreaker
create index reviews_subject_recent_idx on public.reviews (subject_type, subject_id, created_at desc, id desc) where status = 'visible';
create index reviews_subject_highest_idx on public.reviews (subject_type, subject_id, rating desc, created_at desc, id desc) where status = 'visible';
create index reviews_subject_lowest_idx on public.reviews (subject_type, subject_id, rating, created_at desc, id desc) where status = 'visible';
create index reviews_subject_helpful_idx on public.reviews (subject_type, subject_id, helpful_count desc, created_at desc, id desc) where status = 'visible';
-- explain: "reviews I wrote" pages by (created_at desc, id desc)
create index reviews_user_id_created_idx on public.reviews (user_id, created_at desc, id desc);
-- explain: the business's reviews page pages by (created_at desc, id desc)
create index reviews_organization_id_created_idx on public.reviews (organization_id, created_at desc, id desc);
-- explain: merges repoint by customer; the product foreign key cascades by product
create index reviews_customer_id_idx on public.reviews (customer_id) where customer_id is not null;
create index reviews_product_idx on public.reviews (organization_id, product_id) where product_id is not null;
create index reviews_invoice_id_idx on public.reviews (invoice_id) where invoice_id is not null;
select app.add_standard_triggers('public.reviews');

create table public.review_replies (
  review_id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  body text not null check (length(body) between 1 and 2000 and body !~ '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]'),
  replied_by uuid not null,
  replied_at timestamptz not null default now(),
  edited_by uuid,
  edited_at timestamptz,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint review_replies_review_fkey foreign key (review_id, organization_id)
    references public.reviews (id, organization_id) on delete cascade
);
comment on table public.review_replies is 'The business''s single, editable public answer to a review.';
create index review_replies_organization_id_idx on public.review_replies (organization_id);
select app.add_standard_triggers('public.review_replies');

create table public.review_votes (
  review_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (review_id, user_id),
  constraint review_votes_review_fkey foreign key (review_id, organization_id)
    references public.reviews (id, organization_id) on delete cascade
);
comment on table public.review_votes is '"This review was helpful" marks, one per user and review; reviews.helpful_count always equals their number.';
-- explain: the owner select policy and the user cascade
create index review_votes_user_id_idx on public.review_votes (user_id);
select app.add_standard_triggers('public.review_votes');

create table public.rating_aggregates (
  subject_type text not null check (subject_type in ('business', 'product')),
  subject_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  review_count integer not null default 0 check (review_count >= 0),
  average numeric(3,2) check (average is null or average between 1 and 5),
  histogram jsonb not null default '{"1": 0, "2": 0, "3": 0, "4": 0, "5": 0}' check (jsonb_typeof(histogram) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  primary key (subject_type, subject_id),
  constraint rating_aggregates_average_needs_reviews check ((review_count = 0) = (average is null))
);
comment on table public.rating_aggregates is 'Cached rating per business and product over its visible reviews: count, average to two decimals, per-star histogram. Maintained only by reviews_refresh_aggregate; public read model.';
create index rating_aggregates_organization_id_idx on public.rating_aggregates (organization_id);
select app.add_standard_triggers('public.rating_aggregates');

-- -----------------------------------------------------------------------------
-- Triggers
-- -----------------------------------------------------------------------------
-- The standard trigger bumps version on every update, including the helpful-count updates every
-- vote makes; an author's edit would then fail with CONFLICT whenever someone voted meanwhile.
-- Reviews version their content instead.
drop trigger reviews_bump_version on public.reviews;
create or replace function app.reviews_bump_content_version() returns trigger
language plpgsql set search_path = public as $$
begin
  if (new.rating, new.title, new.body, new.photo_file_ids, new.status)
     is distinct from (old.rating, old.title, old.body, old.photo_file_ids, old.status) then
    new.version := old.version + 1;
  else
    new.version := old.version;
  end if;
  return new;
end $$;
create trigger reviews_bump_content_version before update on public.reviews
  for each row execute function app.reviews_bump_content_version();

create or replace function app.reviews_iso(p_at timestamptz) returns text
language sql immutable set search_path = public as $$
  select case when p_at is null then null else to_char(p_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end
$$;

-- Recomputes the subject's rating from its visible reviews and announces it. An advisory lock per
-- subject serialises concurrent writers, so each recount (a new statement, a new snapshot) sees the
-- reviews committed before it and the stored aggregate is never stale.
create or replace function app.reviews_refresh_aggregate() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_type text;
  v_id uuid;
  v_org uuid;
  v_count integer;
  v_sum integer;
  v_average numeric(3,2);
  v_histogram jsonb;
begin
  if tg_op = 'DELETE' then
    v_type := old.subject_type; v_id := old.subject_id; v_org := old.organization_id;
  else
    v_type := new.subject_type; v_id := new.subject_id; v_org := new.organization_id;
  end if;
  -- an organization being deleted takes its aggregates with it
  if not exists (select 1 from public.organizations where id = v_org) then
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('reviews_aggregate:' || v_type || ':' || v_id::text, 0));
  select count(*)::integer, coalesce(sum(rating), 0)::integer,
         jsonb_build_object(
           '1', count(*) filter (where rating = 1), '2', count(*) filter (where rating = 2),
           '3', count(*) filter (where rating = 3), '4', count(*) filter (where rating = 4),
           '5', count(*) filter (where rating = 5))
    into v_count, v_sum, v_histogram
    from public.reviews
   where subject_type = v_type and subject_id = v_id and status = 'visible';
  v_average := case when v_count = 0 then null else round(v_sum::numeric / v_count, 2) end;
  insert into public.rating_aggregates (subject_type, subject_id, organization_id, review_count, average, histogram)
  values (v_type, v_id, v_org, v_count, v_average, v_histogram)
  on conflict (subject_type, subject_id) do update
    set review_count = excluded.review_count, average = excluded.average, histogram = excluded.histogram,
        organization_id = excluded.organization_id;
  perform app.append_event('RatingAggregateChanged', 1, v_org, auth.uid(),
    jsonb_build_object('organizationId', v_org, 'subjectType', v_type, 'subjectId', v_id, 'count', v_count,
      'average', v_average, 'histogram', v_histogram, 'changedAt', app.reviews_iso(now())));
  return null;
end $$;
-- Fires only when the set of visible reviews or their ratings changes.
create trigger reviews_refresh_aggregate_on_insert after insert on public.reviews
  for each row when (new.status = 'visible') execute function app.reviews_refresh_aggregate();
create trigger reviews_refresh_aggregate_on_update after update of rating, status on public.reviews
  for each row when ((old.status = 'visible' or new.status = 'visible')
    and (old.rating is distinct from new.rating or old.status is distinct from new.status))
  execute function app.reviews_refresh_aggregate();
create trigger reviews_refresh_aggregate_on_delete after delete on public.reviews
  for each row when (old.status = 'visible') execute function app.reviews_refresh_aggregate();

-- helpful_count equals the number of votes, also when votes disappear with their user. The review row
-- is locked before the recount so concurrent voters never overwrite each other's count.
create or replace function app.review_votes_recount() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_review uuid := case when tg_op = 'DELETE' then old.review_id else new.review_id end;
begin
  perform 1 from public.reviews where id = v_review for update;
  update public.reviews
     set helpful_count = (select count(*) from public.review_votes where review_id = v_review)
   where id = v_review;
  return null;
end $$;
create trigger review_votes_recount after insert or delete on public.review_votes
  for each row execute function app.review_votes_recount();

-- -----------------------------------------------------------------------------
-- Helpers (app schema, called only from the functions below)
-- -----------------------------------------------------------------------------
create or replace function app.reviews_require_user() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'UNAUTHENTICATED: sign in' using errcode = '28000';
  end if;
  return v_user;
end $$;

-- Worker-only functions (the event worker uses the service role, without a user). The grant is the
-- first line of defence; this check is the second, for the day a default privilege leaks EXECUTE.
create or replace function app.reviews_require_worker() returns void
language plpgsql stable set search_path = public as $$
begin
  if auth.uid() is not null or coalesce(auth.role(), '') in ('anon', 'authenticated') then
    raise exception 'FORBIDDEN: server only' using errcode = '42501';
  end if;
end $$;

-- "Priya Mehta" -> "Priya M.": the first word and the last word's initial; ASCII whitespace separates
-- words and only ASCII letters are capitalised, exactly as maskAuthorName does in TypeScript.
create or replace function app.reviews_mask_name(p_name text) returns text
language plpgsql immutable set search_path = public as $$
declare
  v_words text[];
  v_first text;
  v_initial text;
begin
  if p_name is null then
    return null;
  end if;
  v_words := array_remove(regexp_split_to_array(p_name, '[ \t\n\r\f\v]+'), '');
  if coalesce(cardinality(v_words), 0) = 0 then
    return null;
  end if;
  v_first := v_words[1];
  if left(v_first, 1) ~ '^[a-z]$' then
    v_first := upper(left(v_first, 1)) || substr(v_first, 2);
  end if;
  if cardinality(v_words) = 1 then
    return v_first;
  end if;
  v_initial := left(v_words[cardinality(v_words)], 1);
  if v_initial ~ '^[a-z]$' then
    v_initial := upper(v_initial);
  end if;
  return v_first || ' ' || v_initial || '.';
end $$;

-- The masked public name of a platform user; null for unknown or deleted accounts.
create or replace function app.reviews_author_name(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select app.reviews_mask_name(p.display_name) from public.user_profiles p where p.id = p_user and p.deleted_at is null
$$;

-- Optional review text: blank is null; otherwise trimmed, at most p_max characters, no control
-- characters other than tab and line breaks (the TypeScript validation applies the same rules).
create or replace function app.reviews_clean_text(p_value text, p_field text, p_max integer) returns text
language plpgsql immutable set search_path = public as $$
declare v_text text := nullif(btrim(p_value, E' \t\r\n'), '');
begin
  if v_text is null then
    return null;
  end if;
  if length(v_text) > p_max then
    raise exception 'VALIDATION_FAILED: % must be at most % characters', p_field, p_max;
  end if;
  if v_text ~ '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]' then
    raise exception 'VALIDATION_FAILED: % contains control characters', p_field;
  end if;
  return v_text;
end $$;

create or replace function app.reviews_photo_list(p_ids uuid[]) returns uuid[]
language plpgsql immutable set search_path = public as $$
begin
  if p_ids is null or cardinality(p_ids) = 0 then
    return '{}';
  end if;
  if cardinality(p_ids) > 5 then
    raise exception 'VALIDATION_FAILED: at most 5 photos';
  end if;
  if array_position(p_ids, null) is not null
     or (select count(distinct x) from unnest(p_ids) x) <> cardinality(p_ids) then
    raise exception 'VALIDATION_FAILED: photo ids must be distinct';
  end if;
  return p_ids;
end $$;

-- The photos among p_ids that are not finished public uploads of p_user (files module), in order.
create or replace function app.reviews_unusable_photo_ids(p_user uuid, p_ids uuid[]) returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(t.id order by t.ord), '{}')
    from unnest(coalesce(p_ids, '{}')) with ordinality as t(id, ord)
   where not exists (
     select 1 from public.files f
      where f.id = t.id and (f.owner_user_id = p_user or f.created_by = p_user)
        and f.visibility = 'public' and f.status = 'ready' and f.deleted_at is null)
$$;

-- The organization of a subject that is public and can take reviews now: an active business, or an
-- active (not draft, not archived) product of an active business. Null otherwise.
create or replace function app.reviews_public_subject_org(p_subject_type text, p_subject_id uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select case p_subject_type
    when 'business' then (
      select o.id from public.organizations o
       where o.id = p_subject_id and o.status = 'active' and o.deleted_at is null)
    when 'product' then (
      select p.organization_id from public.products p
        join public.organizations o on o.id = p.organization_id
       where p.id = p_subject_id and p.status = 'active' and p.deleted_at is null
         and o.status = 'active' and o.deleted_at is null)
  end
$$;

-- The verified-purchase rules, reading sales' invoices directly: the invoice is the business's and
-- belongs to a customer record (after following merges) linked to p_user; it is issued, not a draft,
-- proforma or void, at most 90 days old; for a product review it sold the product. `reason` names
-- the first rule that failed; `customer_id` is the reviewer's record when every rule holds.
create or replace function app.reviews_check_invoice(
  p_org uuid,
  p_invoice uuid,
  p_user uuid,
  p_product uuid,
  out customer_id uuid,
  out reason text
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_status text;
  v_proforma boolean;
  v_issued timestamptz;
  v_customer uuid;
begin
  select i.status, i.is_proforma, i.issued_at, i.customer_id
    into v_status, v_proforma, v_issued, v_customer
    from public.invoices i
   where i.id = p_invoice and i.organization_id = p_org;
  if not found or v_customer is null then
    reason := 'not_found';
    return;
  end if;
  v_customer := app.customers_resolve_merged(p_org, v_customer);
  if not exists (select 1 from public.customers c
                  where c.id = v_customer and c.organization_id = p_org and c.user_id = p_user) then
    reason := 'not_found';
    return;
  end if;
  if v_status not in ('issued', 'partially_paid', 'paid', 'overdue') or coalesce(v_proforma, false)
     or v_issued is null or v_issued > now() then
    reason := 'not_issued';
    return;
  end if;
  if v_issued < now() - interval '90 days' then
    reason := 'too_old';
    return;
  end if;
  if p_product is not null and not exists (
       select 1 from public.invoice_lines l where l.invoice_id = p_invoice and l.product_id = p_product) then
    reason := 'product_not_on_invoice';
    return;
  end if;
  customer_id := v_customer;
end $$;

-- A review as anyone may see it: masked author, the reply, flags about the viewer; no account,
-- customer or invoice ids.
create or replace function app.reviews_public_json(p_review public.reviews, p_viewer uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p_review.id,
    'organization_id', p_review.organization_id,
    'subject_type', p_review.subject_type,
    'subject_id', p_review.subject_id,
    'rating', p_review.rating,
    'title', p_review.title,
    'body', p_review.body,
    'photo_file_ids', to_jsonb(p_review.photo_file_ids),
    'verified_purchase', p_review.verified_purchase,
    'status', p_review.status,
    'author_name', app.reviews_author_name(p_review.user_id),
    'posted_at', p_review.created_at,
    'edited_at', p_review.edited_at,
    'helpful_count', p_review.helpful_count,
    'reply', (select jsonb_build_object('body', rr.body, 'replied_at', rr.replied_at, 'edited_at', rr.edited_at)
                from public.review_replies rr where rr.review_id = p_review.id),
    'viewer_is_author', p_viewer is not null and p_review.user_id = p_viewer,
    'viewer_has_voted', p_viewer is not null and exists (
      select 1 from public.review_votes v where v.review_id = p_review.id and v.user_id = p_viewer))
$$;

-- The full record for the review's author and for the business: the row, the reply, the masked name.
create or replace function app.reviews_record_json(p_review public.reviews) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'review', to_jsonb(p_review) - 'product_id',
    'reply', (select to_jsonb(rr) from public.review_replies rr where rr.review_id = p_review.id),
    'author_name', app.reviews_author_name(p_review.user_id))
$$;

-- -----------------------------------------------------------------------------
-- Writes
-- -----------------------------------------------------------------------------
-- A signed-in customer posts a review. Decides here, whatever the client sent: the subject's
-- organization, that the reviewer is not a member there, one live review per subject, that the
-- photos are their own public uploads, the verified badge (reviews_check_invoice) and the customer
-- link. Appends ReviewPosted; the aggregate trigger appends RatingAggregateChanged.
create or replace function public.reviews_post(
  p_id uuid,
  p_subject_type text,
  p_subject_id uuid,
  p_rating integer,
  p_title text,
  p_body text,
  p_photo_file_ids uuid[],
  p_invoice_id uuid,
  p_correlation_id text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := app.reviews_require_user();
  v_org uuid;
  v_title text;
  v_body text;
  v_photos uuid[];
  v_unusable uuid[];
  v_existing uuid;
  v_customer uuid;
  v_verified boolean := false;
  v_check record;
  v_constraint text;
  r public.reviews%rowtype;
begin
  if p_subject_type is null or p_subject_type not in ('business', 'product') then
    raise exception 'VALIDATION_FAILED: subject_type must be business or product';
  end if;
  if p_rating is null or p_rating not between 1 and 5 then
    raise exception 'VALIDATION_FAILED: rating must be a whole number from 1 to 5';
  end if;
  v_title := app.reviews_clean_text(p_title, 'title', 120);
  v_body := app.reviews_clean_text(p_body, 'body', 4000);
  v_photos := app.reviews_photo_list(p_photo_file_ids);
  v_org := app.reviews_public_subject_org(p_subject_type, p_subject_id);
  if v_org is null then
    raise exception 'REVIEW_SUBJECT_NOT_FOUND: % %', p_subject_type, p_subject_id;
  end if;
  if app.is_member(v_org) then
    raise exception 'REVIEW_SELF_REVIEW: members cannot review %', v_org;
  end if;
  select id into v_existing from public.reviews
   where user_id = v_user and subject_type = p_subject_type and subject_id = p_subject_id and status <> 'removed';
  if v_existing is not null then
    raise exception 'REVIEW_ALREADY_EXISTS: %', v_existing;
  end if;
  v_unusable := app.reviews_unusable_photo_ids(v_user, v_photos);
  if cardinality(v_unusable) > 0 then
    raise exception 'REVIEW_PHOTOS_NOT_USABLE: %', array_to_string(v_unusable, ',');
  end if;
  if p_invoice_id is not null then
    select * into v_check
      from app.reviews_check_invoice(v_org, p_invoice_id, v_user,
        case when p_subject_type = 'product' then p_subject_id end);
    if v_check.reason is not null then
      raise exception 'REVIEW_INVOICE_NOT_ELIGIBLE: %', v_check.reason;
    end if;
    v_customer := v_check.customer_id;
    v_verified := true;
  else
    select c.id into v_customer from public.customers c
     where c.organization_id = v_org and c.user_id = v_user and c.status = 'active' and c.deleted_at is null
     order by c.linked_at nulls last, c.id
     limit 1;
  end if;
  begin
    insert into public.reviews (id, organization_id, subject_type, subject_id, user_id, customer_id, rating, title,
                                body, photo_file_ids, invoice_id, verified_purchase, created_by, updated_by)
    values (coalesce(p_id, gen_random_uuid()), v_org, p_subject_type, p_subject_id, v_user, v_customer, p_rating,
            v_title, v_body, v_photos, case when v_verified then p_invoice_id end, v_verified, v_user, v_user)
    returning * into r;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'reviews_one_live_per_subject_idx' then
      raise exception 'REVIEW_ALREADY_EXISTS: % %', p_subject_type, p_subject_id;
    end if;
    raise;
  end;
  perform app.append_event('ReviewPosted', 1, v_org, v_user,
    jsonb_build_object('organizationId', v_org, 'reviewId', r.id, 'userId', v_user, 'customerId', r.customer_id,
      'subjectType', r.subject_type, 'subjectId', r.subject_id, 'rating', r.rating,
      'verifiedPurchase', r.verified_purchase, 'invoiceId', r.invoice_id, 'postedAt', app.reviews_iso(r.created_at)),
    p_correlation_id, null);
  return to_jsonb(r) - 'product_id';
end $$;

-- The author edits a published review within 30 days of posting, at most ten times, at the expected
-- content version; the superseded version goes onto edit_history. An unchanged edit is a no-op.
create or replace function public.reviews_edit(
  p_review_id uuid,
  p_expected_version integer,
  p_rating integer,
  p_title text,
  p_body text,
  p_photo_file_ids uuid[]
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := app.reviews_require_user();
  r public.reviews%rowtype;
  v_title text;
  v_body text;
  v_photos uuid[];
  v_unusable uuid[];
begin
  select * into r from public.reviews where id = p_review_id for update;
  if not found then
    raise exception 'REVIEW_NOT_FOUND: %', p_review_id;
  end if;
  if r.user_id <> v_user then
    raise exception 'FORBIDDEN: only the author can edit a review' using errcode = '42501';
  end if;
  if r.version <> p_expected_version then
    raise exception 'CONFLICT: review is at version %, not %', r.version, p_expected_version;
  end if;
  if r.status <> 'visible' then
    raise exception 'REVIEW_NOT_EDITABLE: %', r.status;
  end if;
  if now() > r.created_at + interval '30 days' then
    raise exception 'REVIEW_EDIT_WINDOW_CLOSED: %', app.reviews_iso(r.created_at + interval '30 days');
  end if;
  if jsonb_array_length(r.edit_history) >= 10 then
    raise exception 'REVIEW_EDIT_LIMIT_REACHED: 10';
  end if;
  if p_rating is null or p_rating not between 1 and 5 then
    raise exception 'VALIDATION_FAILED: rating must be a whole number from 1 to 5';
  end if;
  v_title := app.reviews_clean_text(p_title, 'title', 120);
  v_body := app.reviews_clean_text(p_body, 'body', 4000);
  v_photos := app.reviews_photo_list(p_photo_file_ids);
  if (p_rating::smallint, v_title, v_body, v_photos) is not distinct from (r.rating, r.title, r.body, r.photo_file_ids) then
    return to_jsonb(r) - 'product_id';
  end if;
  -- only photos this edit adds need checking; the ones already on the review passed when added
  v_unusable := app.reviews_unusable_photo_ids(v_user,
    array(select x from unnest(v_photos) x where not x = any (r.photo_file_ids)));
  if cardinality(v_unusable) > 0 then
    raise exception 'REVIEW_PHOTOS_NOT_USABLE: %', array_to_string(v_unusable, ',');
  end if;
  update public.reviews
     set rating = p_rating, title = v_title, body = v_body, photo_file_ids = v_photos,
         edit_history = r.edit_history || jsonb_build_array(jsonb_build_object(
           'rating', r.rating, 'title', r.title, 'body', r.body, 'photoFileIds', to_jsonb(r.photo_file_ids),
           'replacedAt', app.reviews_iso(now()))),
         edited_at = now(), updated_by = v_user
   where id = r.id
  returning * into r;
  return to_jsonb(r) - 'product_id';
end $$;

-- The author deletes their review (status removed, reason author); deleting a removed review is a no-op.
create or replace function public.reviews_delete_own(p_review_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := app.reviews_require_user();
  r public.reviews%rowtype;
begin
  select * into r from public.reviews where id = p_review_id for update;
  if not found then
    raise exception 'REVIEW_NOT_FOUND: %', p_review_id;
  end if;
  if r.user_id <> v_user then
    raise exception 'FORBIDDEN: only the author can delete a review' using errcode = '42501';
  end if;
  if r.status <> 'removed' then
    update public.reviews
       set status = 'removed', removed_reason = 'author', removed_at = now(), updated_by = v_user
     where id = r.id
    returning * into r;
  end if;
  return to_jsonb(r) - 'product_id';
end $$;

-- The business replies once (p_expected_version null) or edits its reply at the expected version.
-- Needs review.reply in the review's organization; another tenant's review reads as missing.
create or replace function public.reviews_reply(
  p_review_id uuid,
  p_body text,
  p_expected_version integer default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := app.reviews_require_user();
  v_review public.reviews%rowtype;
  v_reply public.review_replies%rowtype;
  v_body text;
begin
  -- the review row lock serialises the first reply against a concurrent one
  select * into v_review from public.reviews where id = p_review_id for update;
  if not found or not app.is_member(v_review.organization_id) then
    raise exception 'REVIEW_NOT_FOUND: %', p_review_id;
  end if;
  if not app.has_permission(v_review.organization_id, 'review.reply') then
    raise exception 'FORBIDDEN: review.reply' using errcode = '42501';
  end if;
  if v_review.status = 'removed' then
    raise exception 'REVIEW_REMOVED: %', p_review_id;
  end if;
  v_body := app.reviews_clean_text(p_body, 'body', 2000);
  if v_body is null then
    raise exception 'VALIDATION_FAILED: body is required';
  end if;
  select * into v_reply from public.review_replies where review_id = p_review_id for update;
  if p_expected_version is null then
    if found then
      raise exception 'CONFLICT: a reply already exists at version %', v_reply.version;
    end if;
    insert into public.review_replies (review_id, organization_id, body, replied_by, created_by, updated_by)
    values (v_review.id, v_review.organization_id, v_body, v_user, v_user, v_user)
    returning * into v_reply;
  else
    if not found or v_reply.version <> p_expected_version then
      raise exception 'CONFLICT: the reply is not at version %', p_expected_version;
    end if;
    if v_reply.body <> v_body then
      update public.review_replies
         set body = v_body, edited_by = v_user, edited_at = now(), updated_by = v_user
       where review_id = v_review.id
      returning * into v_reply;
    end if;
  end if;
  return to_jsonb(v_reply);
end $$;

-- Adds (p_helpful) or withdraws the caller's helpful vote, idempotently; the vote trigger keeps
-- helpful_count equal to the votes. Votes go to published reviews of public subjects by someone else.
create or replace function public.reviews_vote(p_review_id uuid, p_helpful boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := app.reviews_require_user();
  r public.reviews%rowtype;
  v_count integer;
begin
  select * into r from public.reviews where id = p_review_id for update;
  if not found then
    raise exception 'REVIEW_NOT_FOUND: %', p_review_id;
  end if;
  if coalesce(p_helpful, true) then
    if r.status <> 'visible' or app.reviews_public_subject_org(r.subject_type, r.subject_id) is null then
      raise exception 'REVIEW_NOT_VISIBLE: %', p_review_id;
    end if;
    if r.user_id = v_user then
      raise exception 'REVIEW_OWN_VOTE: %', p_review_id;
    end if;
    insert into public.review_votes (review_id, user_id, organization_id, created_by, updated_by)
    values (r.id, v_user, r.organization_id, v_user, v_user)
    on conflict (review_id, user_id) do nothing;
  else
    delete from public.review_votes where review_id = r.id and user_id = v_user;
  end if;
  select helpful_count into v_count from public.reviews where id = r.id;
  return jsonb_build_object('review_id', r.id, 'helpful_count', v_count, 'voted', coalesce(p_helpful, true));
end $$;

-- Worker (ReviewModerated): applies platform moderation. approved restores a hidden review, hidden
-- hides, removed removes; idempotent, and a removed review stays removed. Null for an unknown review.
create or replace function public.reviews_apply_moderation(
  p_review_id uuid,
  p_organization_id uuid,
  p_action text,
  p_reason text,
  p_moderated_by text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r public.reviews%rowtype;
  v_target text;
begin
  perform app.reviews_require_worker();
  v_target := case p_action when 'approved' then 'visible' when 'hidden' then 'hidden' when 'removed' then 'removed' end;
  if v_target is null then
    raise exception 'VALIDATION_FAILED: action must be approved, hidden or removed';
  end if;
  select * into r from public.reviews where id = p_review_id and organization_id = p_organization_id for update;
  if not found then
    return null;
  end if;
  if r.status = v_target or r.status = 'removed' then
    return to_jsonb(r) - 'product_id';
  end if;
  update public.reviews
     set status = v_target,
         removed_reason = case when v_target = 'removed' then 'moderation' end,
         removed_at = case when v_target = 'removed' then now() end,
         moderation_reason = left(p_reason, 1000),
         moderated_by = left(p_moderated_by, 128),
         moderated_at = now()
   where id = r.id
  returning * into r;
  return to_jsonb(r) - 'product_id';
end $$;

-- Worker (CustomerMerged, ADR-0075): points the losers' reviews at the survivor. customers_merge
-- already repoints public.reviews in its own transaction, so this normally moves nothing; it keeps
-- the handler idempotent and repairs a review a concurrent post attached to a loser.
create or replace function public.reviews_fold_merged_customers(
  p_organization_id uuid,
  p_survivor uuid,
  p_losers uuid[]
) returns integer
language plpgsql security definer set search_path = public as $$
declare v_moved integer;
begin
  perform app.reviews_require_worker();
  update public.reviews
     set customer_id = p_survivor
   where organization_id = p_organization_id and customer_id = any (coalesce(p_losers, '{}'))
     and customer_id <> p_survivor;
  get diagnostics v_moved = row_count;
  return v_moved;
end $$;

-- -----------------------------------------------------------------------------
-- Reads
-- -----------------------------------------------------------------------------
-- Whether the subject takes reviews and whether the caller is a member of its business.
create or replace function public.reviews_subject_context(p_subject_type text, p_subject_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_user uuid := app.reviews_require_user();
  v_org uuid := app.reviews_public_subject_org(p_subject_type, p_subject_id);
begin
  if v_org is null or v_user is null then
    return null;
  end if;
  return jsonb_build_object('subject_type', p_subject_type, 'subject_id', p_subject_id,
    'organization_id', v_org, 'reviewer_is_member', app.is_member(v_org));
end $$;

-- Which of the given photos are not the caller's finished public uploads.
create or replace function public.reviews_unusable_photos(p_file_ids uuid[]) returns uuid[]
language plpgsql stable security definer set search_path = public as $$
declare v_user uuid := app.reviews_require_user();
begin
  return app.reviews_unusable_photo_ids(v_user, p_file_ids);
end $$;

-- The public listing (anyone): published reviews of a public subject, masked, in one of four orders,
-- keyset-paged after (p_after_rating | p_after_helpful, p_after_at, p_after_id).
create or replace function public.reviews_list_public(
  p_subject_type text,
  p_subject_id uuid,
  p_sort text default 'recent',
  p_after_at timestamptz default null,
  p_after_id uuid default null,
  p_after_rating integer default null,
  p_after_helpful integer default null,
  p_limit integer default 25
) returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_viewer uuid := auth.uid();
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 101);
  v_sort text := coalesce(p_sort, 'recent');
begin
  if v_sort not in ('recent', 'highest', 'lowest', 'most_helpful') then
    raise exception 'VALIDATION_FAILED: sort must be recent, highest, lowest or most_helpful';
  end if;
  if (p_after_at is null) <> (p_after_id is null)
     or (p_after_at is not null and v_sort in ('highest', 'lowest') and p_after_rating is null)
     or (p_after_at is not null and v_sort = 'most_helpful' and p_after_helpful is null) then
    raise exception 'REVIEW_CURSOR_INVALID: %', v_sort;
  end if;
  if app.reviews_public_subject_org(p_subject_type, p_subject_id) is null then
    return;
  end if;
  if v_sort = 'recent' then
    return query
      select app.reviews_public_json(r, v_viewer) from public.reviews r
       where r.subject_type = p_subject_type and r.subject_id = p_subject_id and r.status = 'visible'
         and (p_after_at is null or (r.created_at, r.id) < (p_after_at, p_after_id))
       order by r.created_at desc, r.id desc
       limit v_limit;
  elsif v_sort = 'highest' then
    return query
      select app.reviews_public_json(r, v_viewer) from public.reviews r
       where r.subject_type = p_subject_type and r.subject_id = p_subject_id and r.status = 'visible'
         and (p_after_at is null or r.rating < p_after_rating
              or (r.rating = p_after_rating and (r.created_at, r.id) < (p_after_at, p_after_id)))
       order by r.rating desc, r.created_at desc, r.id desc
       limit v_limit;
  elsif v_sort = 'lowest' then
    return query
      select app.reviews_public_json(r, v_viewer) from public.reviews r
       where r.subject_type = p_subject_type and r.subject_id = p_subject_id and r.status = 'visible'
         and (p_after_at is null or r.rating > p_after_rating
              or (r.rating = p_after_rating and (r.created_at, r.id) < (p_after_at, p_after_id)))
       order by r.rating, r.created_at desc, r.id desc
       limit v_limit;
  else
    return query
      select app.reviews_public_json(r, v_viewer) from public.reviews r
       where r.subject_type = p_subject_type and r.subject_id = p_subject_id and r.status = 'visible'
         and (p_after_at is null or r.helpful_count < p_after_helpful
              or (r.helpful_count = p_after_helpful and (r.created_at, r.id) < (p_after_at, p_after_id)))
       order by r.helpful_count desc, r.created_at desc, r.id desc
       limit v_limit;
  end if;
end $$;

-- One review (anyone): a published review of a public subject, or any review of the caller's own.
create or replace function public.reviews_get_public(p_review_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_viewer uuid := auth.uid();
  r public.reviews%rowtype;
begin
  select * into r from public.reviews where id = p_review_id;
  if not found then
    return null;
  end if;
  if (r.status = 'visible' and app.reviews_public_subject_org(r.subject_type, r.subject_id) is not null)
     or (v_viewer is not null and r.user_id = v_viewer) then
    return app.reviews_public_json(r, v_viewer);
  end if;
  return null;
end $$;

-- "Reviews I wrote", newest first: everything but the author's own deletions.
create or replace function public.reviews_list_mine(
  p_after_at timestamptz default null,
  p_after_id uuid default null,
  p_limit integer default 25
) returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_user uuid := app.reviews_require_user();
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 101);
begin
  if (p_after_at is null) <> (p_after_id is null) then
    raise exception 'REVIEW_CURSOR_INVALID: recent';
  end if;
  return query
    select app.reviews_record_json(r) from public.reviews r
     where r.user_id = v_user and not (r.status = 'removed' and r.removed_reason = 'author')
       and (p_after_at is null or (r.created_at, r.id) < (p_after_at, p_after_id))
     order by r.created_at desc, r.id desc
     limit v_limit;
end $$;

-- The caller's live review of one subject, or null.
create or replace function public.reviews_find_mine(p_subject_type text, p_subject_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_user uuid := app.reviews_require_user();
  r public.reviews%rowtype;
begin
  select * into r from public.reviews
   where user_id = v_user and subject_type = p_subject_type and subject_id = p_subject_id and status <> 'removed';
  if not found then
    return null;
  end if;
  return app.reviews_record_json(r);
end $$;

-- The business's reviews page (review.reply): every status, newest first, optional filters.
create or replace function public.reviews_list_for_organization(
  p_organization_id uuid,
  p_status text default null,
  p_subject_type text default null,
  p_subject_id uuid default null,
  p_after_at timestamptz default null,
  p_after_id uuid default null,
  p_limit integer default 25
) returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 101);
begin
  perform app.reviews_require_user();
  if not app.has_permission(p_organization_id, 'review.reply') then
    raise exception 'FORBIDDEN: review.reply' using errcode = '42501';
  end if;
  if (p_after_at is null) <> (p_after_id is null) then
    raise exception 'REVIEW_CURSOR_INVALID: recent';
  end if;
  return query
    select app.reviews_record_json(r) from public.reviews r
     where r.organization_id = p_organization_id
       and (p_status is null or r.status = p_status)
       and (p_subject_type is null or r.subject_type = p_subject_type)
       and (p_subject_id is null or r.subject_id = p_subject_id)
       and (p_after_at is null or (r.created_at, r.id) < (p_after_at, p_after_id))
     order by r.created_at desc, r.id desc
     limit v_limit;
end $$;

-- -----------------------------------------------------------------------------
-- Grants. Supabase's default privileges grant EXECUTE on every new function to anon and
-- authenticated, so each function is revoked from all three and granted back to exactly its callers.
-- -----------------------------------------------------------------------------
revoke all on function
  public.reviews_post(uuid, text, uuid, integer, text, text, uuid[], uuid, text),
  public.reviews_edit(uuid, integer, integer, text, text, uuid[]),
  public.reviews_delete_own(uuid),
  public.reviews_reply(uuid, text, integer),
  public.reviews_vote(uuid, boolean),
  public.reviews_apply_moderation(uuid, uuid, text, text, text),
  public.reviews_fold_merged_customers(uuid, uuid, uuid[]),
  public.reviews_subject_context(text, uuid),
  public.reviews_unusable_photos(uuid[]),
  public.reviews_list_public(text, uuid, text, timestamptz, uuid, integer, integer, integer),
  public.reviews_get_public(uuid),
  public.reviews_list_mine(timestamptz, uuid, integer),
  public.reviews_find_mine(text, uuid),
  public.reviews_list_for_organization(uuid, text, text, uuid, timestamptz, uuid, integer)
from public, anon, authenticated;
-- anyone, signed in or not: the masked public read path
grant execute on function
  public.reviews_list_public(text, uuid, text, timestamptz, uuid, integer, integer, integer),
  public.reviews_get_public(uuid)
to anon, authenticated, service_role;
-- signed-in users (customers and members; permissions are checked inside)
grant execute on function
  public.reviews_post(uuid, text, uuid, integer, text, text, uuid[], uuid, text),
  public.reviews_edit(uuid, integer, integer, text, text, uuid[]),
  public.reviews_delete_own(uuid),
  public.reviews_reply(uuid, text, integer),
  public.reviews_vote(uuid, boolean),
  public.reviews_subject_context(text, uuid),
  public.reviews_unusable_photos(uuid[]),
  public.reviews_list_mine(timestamptz, uuid, integer),
  public.reviews_find_mine(text, uuid),
  public.reviews_list_for_organization(uuid, text, text, uuid, timestamptz, uuid, integer)
to authenticated;
-- the event worker
grant execute on function
  public.reviews_apply_moderation(uuid, uuid, text, text, text),
  public.reviews_fold_merged_customers(uuid, uuid, uuid[])
to service_role;
revoke all on function
  app.reviews_bump_content_version(),
  app.reviews_refresh_aggregate(),
  app.review_votes_recount(),
  app.reviews_require_user(),
  app.reviews_require_worker(),
  app.reviews_mask_name(text),
  app.reviews_author_name(uuid),
  app.reviews_clean_text(text, text, integer),
  app.reviews_photo_list(uuid[]),
  app.reviews_unusable_photo_ids(uuid, uuid[]),
  app.reviews_public_subject_org(text, uuid),
  app.reviews_check_invoice(uuid, uuid, uuid, uuid),
  app.reviews_public_json(public.reviews, uuid),
  app.reviews_record_json(public.reviews),
  app.reviews_iso(timestamptz)
from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Row Level Security
-- -----------------------------------------------------------------------------
alter table public.reviews enable row level security;
alter table public.review_replies enable row level security;
alter table public.review_votes enable row level security;
alter table public.rating_aggregates enable row level security;

-- Supabase's default privileges hand anon and authenticated every privilege on new tables. Anonymous
-- callers get none here (the public read path is the functions above, plus rating_aggregates); signed-in
-- users only select, under the policies below; every write goes through the functions.
revoke all on public.reviews, public.review_replies, public.review_votes, public.rating_aggregates from anon, authenticated;
grant select on public.reviews, public.review_replies, public.review_votes, public.rating_aggregates to authenticated;
grant select on public.rating_aggregates to anon;

-- reviews: the author, members of the reviewed business holding review.reply, platform admins (moderation).
create policy reviews_select_author_or_managers on public.reviews for select to authenticated
  using (user_id = auth.uid() or app.has_permission(organization_id, 'review.reply') or app.is_platform_admin());

-- replies: the business (review.reply), platform admins, and the author of the review answered.
create policy review_replies_select_managers_or_author on public.review_replies for select to authenticated
  using (app.has_permission(organization_id, 'review.reply') or app.is_platform_admin()
         or exists (select 1 from public.reviews r where r.id = review_id and r.user_id = auth.uid()));

-- votes: each user sees only their own marks (counts are public on the review).
create policy review_votes_select_own on public.review_votes for select to authenticated
  using (user_id = auth.uid());

-- aggregates: public numbers about public subjects.
create policy rating_aggregates_select_all on public.rating_aggregates for select to anon, authenticated
  using (true);
