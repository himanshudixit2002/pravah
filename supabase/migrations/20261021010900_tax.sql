-- =============================================================================
-- tax: HSN/SAC master, effective-dated GST rate schedule and the per-document GST ledger that feeds
-- GSTR-1, GSTR-3B and the HSN summary. Reference data is readable by everyone and written by platform
-- admins; the ledger is maintained by event handlers (service role) and read by report viewers.
-- See docs/modules/tax.md.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.hsn_master (
  code text primary key check (code ~ '^[0-9]{2,8}$'),
  description text not null check (length(description) between 3 and 200),
  -- Combined GST slab in basis points (18% = 1800) that applies unless the schedule says otherwise.
  default_rate_bp integer not null check (default_rate_bp between 0 and 10000),
  default_cess_bp integer not null default 0 check (default_cess_bp between 0 and 10000),
  is_service boolean not null generated always as (code like '99%') stored,
  chapter char(2) not null generated always as (left(code, 2)) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid
);
comment on table public.hsn_master is 'HSN (goods) and SAC (services) codes with descriptions and default rates. Public reference data.';
-- explain: type-ahead matches description words; code prefixes use the primary key with text_pattern_ops
create index hsn_master_description_trgm_idx on public.hsn_master using gin (description gin_trgm_ops);
create index hsn_master_code_pattern_idx on public.hsn_master (code text_pattern_ops);
select app.add_standard_triggers('public.hsn_master');

create table public.gst_rate_schedule (
  id uuid primary key default gen_random_uuid(),
  -- A chapter ('09'), heading ('0902') or full code; lookups prefer the longest prefix of the product code.
  hsn_sac text not null check (hsn_sac ~ '^[0-9]{2,8}$'),
  rate_bp integer not null check (rate_bp between 0 and 10000),
  cess_bp integer not null default 0 check (cess_bp between 0 and 10000),
  effective_from date not null,
  -- Inclusive; null while the rate is current.
  effective_to date check (effective_to is null or effective_to >= effective_from),
  description text check (description is null or length(description) <= 200),
  is_service boolean not null generated always as (hsn_sac like '99%') stored,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  -- One rate per code per day: ranges of the same code never overlap.
  constraint gst_rate_schedule_no_overlap exclude using gist (
    hsn_sac with =,
    daterange(effective_from, effective_to, '[]') with &&
  )
);
comment on table public.gst_rate_schedule is 'Effective-dated GST rates as data. Platform admins publish changes; no deploy needed.';
-- explain: tax_rate_for scans the prefixes of one code, newest first
create index gst_rate_schedule_hsn_sac_effective_from_idx on public.gst_rate_schedule (hsn_sac, effective_from desc);
select app.add_standard_triggers('public.gst_rate_schedule');

create table public.gst_ledger (
  id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  period char(7) not null check (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  document_type text not null check (document_type in ('invoice', 'credit_note', 'vendor_bill', 'debit_note')),
  document_id uuid not null,
  document_number text not null check (length(document_number) between 1 and 100),
  counterparty_id uuid,
  counterparty_gstin text check (
    counterparty_gstin is null or counterparty_gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$'),
  place_of_supply char(2),
  supply_category text not null check (supply_category in ('b2b', 'b2cl', 'b2cs', 'export', 'nil', 'exempt')),
  reverse_charge boolean not null default false,
  is_inter_state boolean not null default false,
  taxable_minor bigint not null,
  cgst_minor bigint not null default 0,
  sgst_minor bigint not null default 0,
  igst_minor bigint not null default 0,
  cess_minor bigint not null default 0,
  total_minor bigint not null,
  -- GST returns are filed in rupees; a foreign-currency row would break every return of its period
  currency char(3) not null default 'INR' check (currency = 'INR'),
  occurred_at timestamptz not null,
  -- Per combined rate: [{kind, rate_bp, taxable_minor, cgst_minor, sgst_minor, igst_minor, cess_minor}]
  rate_buckets jsonb not null default '[]' check (jsonb_typeof(rate_buckets) = 'array'),
  -- Per line: [{hsn_sac, description, quantity_scaled, unit, taxable_minor, tax_minor}]
  hsn_lines jsonb not null default '[]' check (jsonb_typeof(hsn_lines) = 'array'),
  -- The event that voided the document; reversed rows stay for audit and leave every return.
  reversed_by uuid,
  reversed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  constraint gst_ledger_document_unique unique (document_type, document_id)
);
comment on table public.gst_ledger is 'One row per sales or purchase document with its GST heads. Financial: never deleted, voids set reversed_by.';
-- explain: every return reads "all rows of one organization in one period", paged by id (keyset) because
-- PostgREST caps a response at max_rows; the builders sort by date and number in memory
create index gst_ledger_organization_id_period_id_idx on public.gst_ledger (organization_id, period, id);
select app.add_standard_triggers('public.gst_ledger');

-- -----------------------------------------------------------------------------
-- Seed: a representative HSN/SAC master and its rate history. Rates follow the GST Council's
-- rationalisation effective 22 September 2025 with the 2017 slabs kept as history; they are
-- indicative and platform admins correct them as data. Kept in step with
-- packages/modules/tax/src/domain/hsn-master-*.ts (a test checks every code appears here).
-- -----------------------------------------------------------------------------
insert into public.hsn_master (code, description, default_rate_bp, default_cess_bp) values
  ('0401', 'Milk, fresh, pasteurised or UHT (not concentrated)', 0, 0),
  ('0402', 'Milk powder, condensed milk', 500, 0),
  ('0403', 'Yoghurt, curd, lassi, buttermilk (pre-packaged)', 500, 0),
  ('0405', 'Butter, ghee and other milk fats', 500, 0),
  ('0406', 'Cheese', 500, 0),
  ('040610', 'Paneer, fresh (pre-packaged)', 0, 0),
  ('0407', 'Birds eggs, in shell', 0, 0),
  ('0409', 'Natural honey', 500, 0),
  ('0701', 'Potatoes, fresh', 0, 0),
  ('0702', 'Tomatoes, fresh', 0, 0),
  ('0703', 'Onions, garlic, leeks, fresh', 0, 0),
  ('0710', 'Frozen vegetables', 500, 0),
  ('0713', 'Dried pulses and lentils (pre-packaged)', 500, 0),
  ('0801', 'Coconuts, cashew nuts, Brazil nuts', 500, 0),
  ('0802', 'Almonds, pistachios, walnuts and other nuts', 500, 0),
  ('0803', 'Bananas, fresh', 0, 0),
  ('0804', 'Dates, figs, pineapples, mangoes, fresh', 0, 0),
  ('080410', 'Dates, dried', 500, 0),
  ('0805', 'Citrus fruit, fresh', 0, 0),
  ('0806', 'Grapes, fresh', 0, 0),
  ('0808', 'Apples, pears, fresh', 0, 0),
  ('0813', 'Dried fruit and mixtures of nuts', 500, 0),
  ('0901', 'Coffee, roasted or ground', 500, 0),
  ('0902', 'Tea', 500, 0),
  ('0904', 'Pepper and chillies', 500, 0),
  ('0906', 'Cinnamon', 500, 0),
  ('0908', 'Nutmeg, mace, cardamom', 500, 0),
  ('0909', 'Seeds of cumin, coriander, fennel', 500, 0),
  ('0910', 'Ginger, turmeric, curry and other spices', 500, 0),
  ('1001', 'Wheat (pre-packaged and labelled)', 500, 0),
  ('1005', 'Maize (corn), pre-packaged', 500, 0),
  ('1006', 'Rice (pre-packaged and labelled)', 500, 0),
  ('1008', 'Millets: bajra, jowar, ragi (pre-packaged)', 500, 0),
  ('1101', 'Wheat flour, atta (pre-packaged)', 500, 0),
  ('1102', 'Other cereal flours', 500, 0),
  ('1106', 'Flour of pulses, besan', 500, 0),
  ('1507', 'Soya-bean oil', 500, 0),
  ('1508', 'Groundnut oil', 500, 0),
  ('1511', 'Palm oil', 500, 0),
  ('1512', 'Sunflower oil', 500, 0),
  ('1514', 'Mustard and rapeseed oil', 500, 0),
  ('1515', 'Coconut and other fixed vegetable oils', 500, 0),
  ('1516', 'Vanaspati, hydrogenated vegetable fats', 500, 0),
  ('1701', 'Cane or beet sugar', 500, 0),
  ('170113', 'Jaggery (gur)', 0, 0),
  ('1704', 'Sugar confectionery, toffees, candies', 500, 0),
  ('1806', 'Chocolates and cocoa preparations', 1800, 0),
  ('1902', 'Pasta, noodles, vermicelli', 500, 0),
  ('1904', 'Cornflakes and breakfast cereals', 500, 0),
  ('1905', 'Biscuits, cakes, pastries, rusks', 500, 0),
  ('190590', 'Bread, unbranded', 0, 0),
  ('2007', 'Jams, fruit jellies, marmalades', 500, 0),
  ('2008', 'Preserved fruits and nuts, roasted nuts', 500, 0),
  ('2009', 'Fruit and vegetable juices', 500, 0),
  ('2101', 'Instant coffee, tea and coffee extracts', 1800, 0),
  ('2103', 'Sauces, ketchup, pickles, condiments', 500, 0),
  ('2105', 'Ice cream and edible ice', 500, 0),
  ('2106', 'Namkeen, bhujia, mixtures and other food preparations', 500, 0),
  ('21069020', 'Pan masala', 2800, 6000),
  ('2201', 'Packaged drinking water, mineral water', 500, 0),
  ('220210', 'Aerated waters and sugar-sweetened beverages', 4000, 0),
  ('2208', 'Spirits, liqueurs, alcoholic beverages (outside GST)', 0, 0),
  ('2402', 'Cigarettes, cigars (plus specific cess per thousand sticks)', 2800, 3600),
  ('2403', 'Chewing tobacco, zarda, other manufactured tobacco', 2800, 6000),
  ('2501', 'Salt', 0, 0),
  ('2523', 'Portland cement', 1800, 0),
  ('2701', 'Coal', 1800, 0),
  ('2710', 'Petrol, diesel, aviation turbine fuel (outside GST)', 0, 0),
  ('271112', 'LPG for domestic supply', 500, 0),
  ('2716', 'Electrical energy', 0, 0),
  ('3004', 'Medicaments, put up in measured doses', 500, 0),
  ('300490', 'Specified life-saving drugs', 0, 0),
  ('3303', 'Perfumes and toilet waters', 1800, 0),
  ('3304', 'Beauty and make-up preparations, skin care', 1800, 0),
  ('3305', 'Hair oil, shampoo, hair preparations', 500, 0),
  ('3306', 'Toothpaste, tooth powder, dental care', 500, 0),
  ('3307', 'Shaving cream, after-shave, deodorants, talcum powder', 500, 0),
  ('3401', 'Toilet soap, soap bars', 500, 0),
  ('3402', 'Detergents, washing powders and liquids', 1800, 0),
  ('3105', 'Mineral or chemical fertilisers', 500, 0),
  ('3808', 'Insecticides, pesticides, herbicides', 1800, 0),
  ('380891', 'Bio-pesticides and micro-nutrients', 500, 0),
  ('3917', 'Plastic pipes, tubes and fittings', 1800, 0),
  ('3923', 'Plastic packaging: boxes, bottles, bags', 1800, 0),
  ('3924', 'Plastic tableware, kitchenware, household articles', 1800, 0),
  ('3926', 'Other articles of plastics', 1800, 0),
  ('4011', 'New pneumatic tyres of rubber', 1800, 0),
  ('4015', 'Rubber gloves and apparel', 1800, 0),
  ('4202', 'Handbags, suitcases, travel bags, wallets', 1800, 0),
  ('420310', 'Leather apparel', 1800, 0),
  ('4802', 'Uncoated paper and paperboard', 1800, 0),
  ('4818', 'Toilet paper, tissues, napkins', 1800, 0),
  ('4819', 'Cartons, boxes and cases of paper', 1800, 0),
  ('4820', 'Exercise books, notebooks, registers', 0, 0),
  ('4901', 'Printed books, brochures', 0, 0),
  ('4902', 'Newspapers, journals, periodicals', 0, 0),
  ('5007', 'Woven fabrics of silk', 500, 0),
  ('5205', 'Cotton yarn', 500, 0),
  ('5208', 'Woven fabrics of cotton', 500, 0),
  ('5402', 'Synthetic filament yarn', 500, 0),
  ('5407', 'Woven fabrics of synthetic filament yarn', 500, 0),
  ('5503', 'Synthetic staple fibres (polyester)', 500, 0),
  ('5703', 'Carpets and floor coverings, tufted', 500, 0),
  ('6109', 'T-shirts, singlets, vests (up to ₹2,500 per piece; 18% above)', 500, 0),
  ('6203', 'Men''s suits, jackets, trousers, shorts (up to ₹2,500 per piece; 18% above)', 500, 0),
  ('6204', 'Women''s suits, dresses, skirts, trousers (up to ₹2,500 per piece; 18% above)', 500, 0),
  ('6211', 'Track suits, sportswear, salwar kameez (up to ₹2,500 per piece; 18% above)', 500, 0),
  ('6302', 'Bed linen, table linen, towels', 500, 0),
  ('6304', 'Furnishing articles, cushions, curtains', 500, 0),
  ('6305', 'Sacks and bags for packing goods', 500, 0),
  ('6402', 'Footwear with rubber or plastic uppers (up to ₹2,500 per pair; 18% above)', 500, 0),
  ('6403', 'Footwear with leather uppers (up to ₹2,500 per pair; 18% above)', 500, 0),
  ('6404', 'Sports and textile footwear (up to ₹2,500 per pair; 18% above)', 500, 0),
  ('6601', 'Umbrellas and sun umbrellas', 500, 0),
  ('6907', 'Ceramic tiles, flags and paving', 1800, 0),
  ('6911', 'Porcelain or china tableware, kitchenware', 500, 0),
  ('6912', 'Ceramic tableware, kitchenware (other than porcelain)', 500, 0),
  ('7007', 'Safety glass, toughened or laminated', 1800, 0),
  ('7013', 'Glassware for table, kitchen, office', 1800, 0),
  ('7102', 'Diamonds, rough or unworked', 25, 0),
  ('710239', 'Diamonds, cut and polished', 150, 0),
  ('7108', 'Gold, unwrought or semi-manufactured', 300, 0),
  ('7113', 'Jewellery of precious metal', 300, 0),
  ('7117', 'Imitation jewellery', 300, 0),
  ('7208', 'Flat-rolled products of iron or steel', 1800, 0),
  ('7214', 'Bars and rods of iron or steel', 1800, 0),
  ('7306', 'Tubes and pipes of iron or steel', 1800, 0),
  ('7308', 'Structures and parts of iron or steel', 1800, 0),
  ('7321', 'Stoves, cookers, gas burners', 1800, 0),
  ('7323', 'Kitchen and table articles of iron or steel, utensils', 500, 0),
  ('7324', 'Sanitary ware of iron or steel', 1800, 0),
  ('7403', 'Refined copper and copper alloys', 1800, 0),
  ('7601', 'Unwrought aluminium', 1800, 0),
  ('7615', 'Kitchen and table articles of aluminium', 500, 0),
  ('8211', 'Knives with cutting blades', 1800, 0),
  ('8215', 'Spoons, forks, ladles, kitchen cutlery', 500, 0),
  ('8301', 'Padlocks and locks', 1800, 0),
  ('8302', 'Base metal mountings, fittings, hardware', 1800, 0),
  ('8413', 'Pumps for liquids', 1800, 0),
  ('8414', 'Fans, air compressors, ventilation hoods', 1800, 0),
  ('8415', 'Air conditioners', 1800, 0),
  ('8418', 'Refrigerators, freezers', 1800, 0),
  ('8419', 'Water heaters, geysers (non-electric)', 1800, 0),
  ('841919', 'Solar water heaters', 500, 0),
  ('8422', 'Dishwashers, packing machinery', 1800, 0),
  ('8423', 'Weighing machinery', 1800, 0),
  ('8432', 'Agricultural machinery: ploughs, seeders, sprayers', 500, 0),
  ('8433', 'Harvesting and threshing machinery', 500, 0),
  ('8443', 'Printers, photocopiers, printing machinery', 1800, 0),
  ('8450', 'Washing machines', 1800, 0),
  ('8452', 'Sewing machines', 500, 0),
  ('8471', 'Computers, laptops, data processing machines', 1800, 0),
  ('8473', 'Parts and accessories of computers', 1800, 0),
  ('8481', 'Taps, cocks, valves', 1800, 0),
  ('8504', 'Transformers, chargers, UPS, adapters', 1800, 0),
  ('8506', 'Primary cells and batteries', 1800, 0),
  ('8507', 'Rechargeable batteries, lithium-ion, power banks', 1800, 0),
  ('8508', 'Vacuum cleaners', 1800, 0),
  ('8509', 'Mixers, grinders, juicers, domestic appliances', 1800, 0),
  ('8510', 'Shavers, hair clippers, trimmers', 1800, 0),
  ('8516', 'Electric water heaters, irons, microwaves, toasters', 1800, 0),
  ('8517', 'Mobile phones, routers, telephone sets', 1800, 0),
  ('8518', 'Headphones, microphones, speakers', 1800, 0),
  ('8523', 'Memory cards, USB drives, discs', 1800, 0),
  ('8525', 'Cameras, transmission apparatus', 1800, 0),
  ('8528', 'Televisions, monitors, projectors', 1800, 0),
  ('8536', 'Switches, sockets, plugs, circuit breakers', 1800, 0),
  ('8539', 'LED lamps and bulbs', 1800, 0),
  ('8541', 'Solar cells and photovoltaic modules', 500, 0),
  ('8544', 'Insulated wires and cables', 1800, 0),
  ('8701', 'Tractors (other than road tractors)', 500, 0),
  ('8702', 'Buses and motor vehicles for ten or more persons', 1800, 0),
  ('870321', 'Small cars: petrol up to 1200 cc, diesel up to 1500 cc, under 4 m', 1800, 0),
  ('870323', 'Cars above the small-car limits, SUVs', 4000, 0),
  ('870380', 'Electric vehicles', 500, 0),
  ('8704', 'Goods transport vehicles, trucks', 1800, 0),
  ('8708', 'Parts and accessories of motor vehicles', 1800, 0),
  ('871120', 'Motorcycles and scooters up to 350 cc', 1800, 0),
  ('871140', 'Motorcycles above 350 cc', 4000, 0),
  ('8712', 'Bicycles', 500, 0),
  ('8713', 'Wheelchairs, carriages for disabled persons', 500, 0),
  ('871491', 'Bicycle parts and accessories', 500, 0),
  ('900490', 'Spectacles for correcting vision', 500, 0),
  ('9018', 'Medical, surgical and dental instruments, diagnostic kits', 500, 0),
  ('9021', 'Hearing aids, orthopaedic appliances', 0, 0),
  ('9028', 'Electricity, gas and water meters', 1800, 0),
  ('9102', 'Wrist watches', 1800, 0),
  ('9105', 'Clocks', 1800, 0),
  ('9401', 'Seats and chairs', 1800, 0),
  ('9403', 'Furniture of wood, metal or plastic', 1800, 0),
  ('9404', 'Mattresses, quilts, pillows', 1800, 0),
  ('9405', 'Lamps and lighting fittings', 1800, 0),
  ('950300', 'Toys, non-electronic (electronic toys 18%)', 500, 0),
  ('9504', 'Video game consoles, playing cards, board games', 1800, 0),
  ('9506', 'Sports goods, gym and fitness equipment', 500, 0),
  ('960321', 'Toothbrushes', 500, 0),
  ('9608', 'Ball-point pens, fountain pens, markers', 500, 0),
  ('9609', 'Pencils, crayons, chalk', 0, 0),
  ('9617', 'Vacuum flasks', 1800, 0),
  ('9619', 'Sanitary towels, tampons', 0, 0),
  ('9954', 'Construction services (works contract)', 1800, 0),
  ('995411', 'Construction of residential buildings', 1800, 0),
  ('9961', 'Services in wholesale trade, commission agents', 1800, 0),
  ('9962', 'Services in retail trade', 1800, 0),
  ('996311', 'Hotel accommodation, room tariff up to ₹7,500 per night', 500, 0),
  ('996312', 'Hotel accommodation, room tariff above ₹7,500 per night', 1800, 0),
  ('996331', 'Restaurant services, standalone (without ITC)', 500, 0),
  ('996334', 'Outdoor catering', 500, 0),
  ('996411', 'Local passenger transport: taxi, cab, auto', 500, 0),
  ('996425', 'Air passenger transport, economy class', 500, 0),
  ('996426', 'Air passenger transport, business class', 1800, 0),
  ('996511', 'Goods transport agency, road (reverse charge)', 500, 0),
  ('996512', 'Courier and express delivery services', 1800, 0),
  ('996601', 'Rental of passenger vehicles with operator', 1800, 0),
  ('996712', 'Storage and warehousing services', 1800, 0),
  ('996719', 'Warehousing of agricultural produce', 0, 0),
  ('997111', 'Banking and financial services, charges and fees', 1800, 0),
  ('997132', 'Life insurance, individual policies', 0, 0),
  ('997133', 'Health insurance, individual policies', 0, 0),
  ('997211', 'Renting of residential dwelling for residence', 0, 0),
  ('997212', 'Renting of commercial or industrial property', 1800, 0),
  ('997331', 'Licensing of software, IP rights', 1800, 0),
  ('998111', 'Research and development services', 1800, 0),
  ('998211', 'Legal services (reverse charge for business entities)', 1800, 0),
  ('998221', 'Accounting, bookkeeping, auditing', 1800, 0),
  ('998311', 'Management consulting', 1800, 0),
  ('998313', 'IT consulting and support', 1800, 0),
  ('998314', 'Software development, IT design services', 1800, 0),
  ('998361', 'Advertising services', 1800, 0),
  ('998411', 'Telecommunication, voice services', 1800, 0),
  ('998422', 'Internet access services', 1800, 0),
  ('998513', 'Manpower supply, contract staffing', 1800, 0),
  ('998521', 'Security services', 1800, 0),
  ('998533', 'Cleaning and housekeeping services', 1800, 0),
  ('998596', 'Event management services', 1800, 0),
  ('998612', 'Agricultural support services: harvesting, cultivation', 0, 0),
  ('998714', 'Maintenance and repair of motor vehicles', 1800, 0),
  ('998715', 'Repair of electrical household appliances', 1800, 0),
  ('998821', 'Job work on textiles and apparel', 500, 0),
  ('998873', 'Job work, other manufacturing services', 1800, 0),
  ('998912', 'Printing and reproduction services', 1800, 0),
  ('999210', 'Pre-primary and school education', 0, 0),
  ('999293', 'Commercial training and coaching', 1800, 0),
  ('999311', 'Inpatient hospital services', 0, 0),
  ('999312', 'Medical and dental services', 0, 0),
  ('999331', 'Cosmetic and plastic surgery', 1800, 0),
  ('999411', 'Sewerage, waste collection and disposal', 1800, 0),
  ('999591', 'Services by religious and charitable organisations', 0, 0),
  ('999611', 'Film, video and audio production', 1800, 0),
  ('999621', 'Cinema admission, ticket up to ₹100', 500, 0),
  ('999622', 'Cinema admission, ticket above ₹100', 1800, 0),
  ('999651', 'Amusement parks, theme parks', 1800, 0),
  ('999692', 'Online money gaming, casinos, betting, race clubs', 4000, 0),
  ('999693', 'Gym, fitness centres, yoga classes', 500, 0),
  ('999711', 'Laundry and dry cleaning', 1800, 0),
  ('999721', 'Hairdressing, salon and beauty treatment', 500, 0),
  ('999729', 'Funeral and cremation services', 0, 0)
on conflict (code) do nothing;

insert into public.gst_rate_schedule (hsn_sac, rate_bp, cess_bp, effective_from, effective_to, description) values
  ('0401', 500, 0, '2017-07-01', '2025-09-21', 'Milk, fresh, pasteurised or UHT (not concentrated)'),
  ('0401', 0, 0, '2025-09-22', null, 'Milk, fresh, pasteurised or UHT (not concentrated)'),
  ('0402', 500, 0, '2017-07-01', null, 'Milk powder, condensed milk'),
  ('0403', 500, 0, '2017-07-01', null, 'Yoghurt, curd, lassi, buttermilk (pre-packaged)'),
  ('0405', 1200, 0, '2017-07-01', '2025-09-21', 'Butter, ghee and other milk fats'),
  ('0405', 500, 0, '2025-09-22', null, 'Butter, ghee and other milk fats'),
  ('0406', 1200, 0, '2017-07-01', '2025-09-21', 'Cheese'),
  ('0406', 500, 0, '2025-09-22', null, 'Cheese'),
  ('040610', 500, 0, '2017-07-01', '2025-09-21', 'Paneer, fresh (pre-packaged)'),
  ('040610', 0, 0, '2025-09-22', null, 'Paneer, fresh (pre-packaged)'),
  ('0407', 0, 0, '2017-07-01', null, 'Birds eggs, in shell'),
  ('0409', 500, 0, '2017-07-01', null, 'Natural honey'),
  ('0701', 0, 0, '2017-07-01', null, 'Potatoes, fresh'),
  ('0702', 0, 0, '2017-07-01', null, 'Tomatoes, fresh'),
  ('0703', 0, 0, '2017-07-01', null, 'Onions, garlic, leeks, fresh'),
  ('0710', 500, 0, '2017-07-01', null, 'Frozen vegetables'),
  ('0713', 500, 0, '2017-07-01', null, 'Dried pulses and lentils (pre-packaged)'),
  ('0801', 500, 0, '2017-07-01', null, 'Coconuts, cashew nuts, Brazil nuts'),
  ('0802', 1200, 0, '2017-07-01', '2025-09-21', 'Almonds, pistachios, walnuts and other nuts'),
  ('0802', 500, 0, '2025-09-22', null, 'Almonds, pistachios, walnuts and other nuts'),
  ('0803', 0, 0, '2017-07-01', null, 'Bananas, fresh'),
  ('0804', 0, 0, '2017-07-01', null, 'Dates, figs, pineapples, mangoes, fresh'),
  ('080410', 1200, 0, '2017-07-01', '2025-09-21', 'Dates, dried'),
  ('080410', 500, 0, '2025-09-22', null, 'Dates, dried'),
  ('0805', 0, 0, '2017-07-01', null, 'Citrus fruit, fresh'),
  ('0806', 0, 0, '2017-07-01', null, 'Grapes, fresh'),
  ('0808', 0, 0, '2017-07-01', null, 'Apples, pears, fresh'),
  ('0813', 1200, 0, '2017-07-01', '2025-09-21', 'Dried fruit and mixtures of nuts'),
  ('0813', 500, 0, '2025-09-22', null, 'Dried fruit and mixtures of nuts'),
  ('0901', 500, 0, '2017-07-01', null, 'Coffee, roasted or ground'),
  ('0902', 500, 0, '2017-07-01', null, 'Tea'),
  ('0904', 500, 0, '2017-07-01', null, 'Pepper and chillies'),
  ('0906', 500, 0, '2017-07-01', null, 'Cinnamon'),
  ('0908', 500, 0, '2017-07-01', null, 'Nutmeg, mace, cardamom'),
  ('0909', 500, 0, '2017-07-01', null, 'Seeds of cumin, coriander, fennel'),
  ('0910', 500, 0, '2017-07-01', null, 'Ginger, turmeric, curry and other spices'),
  ('1001', 500, 0, '2017-07-01', null, 'Wheat (pre-packaged and labelled)'),
  ('1005', 500, 0, '2017-07-01', null, 'Maize (corn), pre-packaged'),
  ('1006', 500, 0, '2017-07-01', null, 'Rice (pre-packaged and labelled)'),
  ('1008', 500, 0, '2017-07-01', null, 'Millets: bajra, jowar, ragi (pre-packaged)'),
  ('1101', 500, 0, '2017-07-01', null, 'Wheat flour, atta (pre-packaged)'),
  ('1102', 500, 0, '2017-07-01', null, 'Other cereal flours'),
  ('1106', 500, 0, '2017-07-01', null, 'Flour of pulses, besan'),
  ('1507', 500, 0, '2017-07-01', null, 'Soya-bean oil'),
  ('1508', 500, 0, '2017-07-01', null, 'Groundnut oil'),
  ('1511', 500, 0, '2017-07-01', null, 'Palm oil'),
  ('1512', 500, 0, '2017-07-01', null, 'Sunflower oil'),
  ('1514', 500, 0, '2017-07-01', null, 'Mustard and rapeseed oil'),
  ('1515', 500, 0, '2017-07-01', null, 'Coconut and other fixed vegetable oils'),
  ('1516', 500, 0, '2017-07-01', null, 'Vanaspati, hydrogenated vegetable fats'),
  ('1701', 500, 0, '2017-07-01', null, 'Cane or beet sugar'),
  ('170113', 0, 0, '2017-07-01', null, 'Jaggery (gur)'),
  ('1704', 1800, 0, '2017-07-01', '2025-09-21', 'Sugar confectionery, toffees, candies'),
  ('1704', 500, 0, '2025-09-22', null, 'Sugar confectionery, toffees, candies'),
  ('1806', 1800, 0, '2017-07-01', null, 'Chocolates and cocoa preparations'),
  ('1902', 1200, 0, '2017-07-01', '2025-09-21', 'Pasta, noodles, vermicelli'),
  ('1902', 500, 0, '2025-09-22', null, 'Pasta, noodles, vermicelli'),
  ('1904', 1800, 0, '2017-07-01', '2025-09-21', 'Cornflakes and breakfast cereals'),
  ('1904', 500, 0, '2025-09-22', null, 'Cornflakes and breakfast cereals'),
  ('1905', 1800, 0, '2017-07-01', '2025-09-21', 'Biscuits, cakes, pastries, rusks'),
  ('1905', 500, 0, '2025-09-22', null, 'Biscuits, cakes, pastries, rusks'),
  ('190590', 0, 0, '2017-07-01', null, 'Bread, unbranded'),
  ('2007', 1200, 0, '2017-07-01', '2025-09-21', 'Jams, fruit jellies, marmalades'),
  ('2007', 500, 0, '2025-09-22', null, 'Jams, fruit jellies, marmalades'),
  ('2008', 1200, 0, '2017-07-01', '2025-09-21', 'Preserved fruits and nuts, roasted nuts'),
  ('2008', 500, 0, '2025-09-22', null, 'Preserved fruits and nuts, roasted nuts'),
  ('2009', 1200, 0, '2017-07-01', '2025-09-21', 'Fruit and vegetable juices'),
  ('2009', 500, 0, '2025-09-22', null, 'Fruit and vegetable juices'),
  ('2101', 1800, 0, '2017-07-01', null, 'Instant coffee, tea and coffee extracts'),
  ('2103', 1200, 0, '2017-07-01', '2025-09-21', 'Sauces, ketchup, pickles, condiments'),
  ('2103', 500, 0, '2025-09-22', null, 'Sauces, ketchup, pickles, condiments'),
  ('2105', 1800, 0, '2017-07-01', '2025-09-21', 'Ice cream and edible ice'),
  ('2105', 500, 0, '2025-09-22', null, 'Ice cream and edible ice'),
  ('2106', 1200, 0, '2017-07-01', '2025-09-21', 'Namkeen, bhujia, mixtures and other food preparations'),
  ('2106', 500, 0, '2025-09-22', null, 'Namkeen, bhujia, mixtures and other food preparations'),
  ('21069020', 2800, 6000, '2017-07-01', null, 'Pan masala'),
  ('2201', 1800, 0, '2017-07-01', '2025-09-21', 'Packaged drinking water, mineral water'),
  ('2201', 500, 0, '2025-09-22', null, 'Packaged drinking water, mineral water'),
  ('220210', 2800, 1200, '2017-07-01', '2025-09-21', 'Aerated waters and sugar-sweetened beverages'),
  ('220210', 4000, 0, '2025-09-22', null, 'Aerated waters and sugar-sweetened beverages'),
  ('2208', 0, 0, '2017-07-01', null, 'Spirits, liqueurs, alcoholic beverages (outside GST)'),
  ('2402', 2800, 3600, '2017-07-01', null, 'Cigarettes, cigars (plus specific cess per thousand sticks)'),
  ('2403', 2800, 6000, '2017-07-01', null, 'Chewing tobacco, zarda, other manufactured tobacco'),
  ('2501', 0, 0, '2017-07-01', null, 'Salt'),
  ('2523', 2800, 0, '2017-07-01', '2025-09-21', 'Portland cement'),
  ('2523', 1800, 0, '2025-09-22', null, 'Portland cement'),
  ('2701', 500, 0, '2017-07-01', '2025-09-21', 'Coal'),
  ('2701', 1800, 0, '2025-09-22', null, 'Coal'),
  ('2710', 0, 0, '2017-07-01', null, 'Petrol, diesel, aviation turbine fuel (outside GST)'),
  ('271112', 500, 0, '2017-07-01', null, 'LPG for domestic supply'),
  ('2716', 0, 0, '2017-07-01', null, 'Electrical energy'),
  ('3004', 1200, 0, '2017-07-01', '2025-09-21', 'Medicaments, put up in measured doses'),
  ('3004', 500, 0, '2025-09-22', null, 'Medicaments, put up in measured doses'),
  ('300490', 500, 0, '2017-07-01', '2025-09-21', 'Specified life-saving drugs'),
  ('300490', 0, 0, '2025-09-22', null, 'Specified life-saving drugs'),
  ('3303', 1800, 0, '2017-07-01', null, 'Perfumes and toilet waters'),
  ('3304', 1800, 0, '2017-07-01', null, 'Beauty and make-up preparations, skin care'),
  ('3305', 1800, 0, '2017-07-01', '2025-09-21', 'Hair oil, shampoo, hair preparations'),
  ('3305', 500, 0, '2025-09-22', null, 'Hair oil, shampoo, hair preparations'),
  ('3306', 1800, 0, '2017-07-01', '2025-09-21', 'Toothpaste, tooth powder, dental care'),
  ('3306', 500, 0, '2025-09-22', null, 'Toothpaste, tooth powder, dental care'),
  ('3307', 1800, 0, '2017-07-01', '2025-09-21', 'Shaving cream, after-shave, deodorants, talcum powder'),
  ('3307', 500, 0, '2025-09-22', null, 'Shaving cream, after-shave, deodorants, talcum powder'),
  ('3401', 1800, 0, '2017-07-01', '2025-09-21', 'Toilet soap, soap bars'),
  ('3401', 500, 0, '2025-09-22', null, 'Toilet soap, soap bars'),
  ('3402', 1800, 0, '2017-07-01', null, 'Detergents, washing powders and liquids'),
  ('3105', 500, 0, '2017-07-01', null, 'Mineral or chemical fertilisers'),
  ('3808', 1800, 0, '2017-07-01', null, 'Insecticides, pesticides, herbicides'),
  ('380891', 1200, 0, '2017-07-01', '2025-09-21', 'Bio-pesticides and micro-nutrients'),
  ('380891', 500, 0, '2025-09-22', null, 'Bio-pesticides and micro-nutrients'),
  ('3917', 1800, 0, '2017-07-01', null, 'Plastic pipes, tubes and fittings'),
  ('3923', 1800, 0, '2017-07-01', null, 'Plastic packaging: boxes, bottles, bags'),
  ('3924', 1800, 0, '2017-07-01', null, 'Plastic tableware, kitchenware, household articles'),
  ('3926', 1800, 0, '2017-07-01', null, 'Other articles of plastics'),
  ('4011', 2800, 0, '2017-07-01', '2025-09-21', 'New pneumatic tyres of rubber'),
  ('4011', 1800, 0, '2025-09-22', null, 'New pneumatic tyres of rubber'),
  ('4015', 1800, 0, '2017-07-01', null, 'Rubber gloves and apparel'),
  ('4202', 1800, 0, '2017-07-01', null, 'Handbags, suitcases, travel bags, wallets'),
  ('420310', 1800, 0, '2017-07-01', null, 'Leather apparel'),
  ('4802', 1200, 0, '2017-07-01', '2025-09-21', 'Uncoated paper and paperboard'),
  ('4802', 1800, 0, '2025-09-22', null, 'Uncoated paper and paperboard'),
  ('4818', 1800, 0, '2017-07-01', null, 'Toilet paper, tissues, napkins'),
  ('4819', 1800, 0, '2017-07-01', null, 'Cartons, boxes and cases of paper'),
  ('4820', 1200, 0, '2017-07-01', '2025-09-21', 'Exercise books, notebooks, registers'),
  ('4820', 0, 0, '2025-09-22', null, 'Exercise books, notebooks, registers'),
  ('4901', 0, 0, '2017-07-01', null, 'Printed books, brochures'),
  ('4902', 0, 0, '2017-07-01', null, 'Newspapers, journals, periodicals'),
  ('5007', 500, 0, '2017-07-01', null, 'Woven fabrics of silk'),
  ('5205', 500, 0, '2017-07-01', null, 'Cotton yarn'),
  ('5208', 500, 0, '2017-07-01', null, 'Woven fabrics of cotton'),
  ('5402', 1200, 0, '2017-07-01', '2025-09-21', 'Synthetic filament yarn'),
  ('5402', 500, 0, '2025-09-22', null, 'Synthetic filament yarn'),
  ('5407', 500, 0, '2017-07-01', null, 'Woven fabrics of synthetic filament yarn'),
  ('5503', 1800, 0, '2017-07-01', '2025-09-21', 'Synthetic staple fibres (polyester)'),
  ('5503', 500, 0, '2025-09-22', null, 'Synthetic staple fibres (polyester)'),
  ('5703', 1200, 0, '2017-07-01', '2025-09-21', 'Carpets and floor coverings, tufted'),
  ('5703', 500, 0, '2025-09-22', null, 'Carpets and floor coverings, tufted'),
  ('6109', 500, 0, '2017-07-01', null, 'T-shirts, singlets, vests (up to ₹2,500 per piece; 18% above)'),
  ('6203', 500, 0, '2017-07-01', null, 'Men''s suits, jackets, trousers, shorts (up to ₹2,500 per piece; 18% above)'),
  ('6204', 500, 0, '2017-07-01', null, 'Women''s suits, dresses, skirts, trousers (up to ₹2,500 per piece; 18% above)'),
  ('6211', 500, 0, '2017-07-01', null, 'Track suits, sportswear, salwar kameez (up to ₹2,500 per piece; 18% above)'),
  ('6302', 500, 0, '2017-07-01', null, 'Bed linen, table linen, towels'),
  ('6304', 500, 0, '2017-07-01', null, 'Furnishing articles, cushions, curtains'),
  ('6305', 500, 0, '2017-07-01', null, 'Sacks and bags for packing goods'),
  ('6402', 500, 0, '2017-07-01', null, 'Footwear with rubber or plastic uppers (up to ₹2,500 per pair; 18% above)'),
  ('6403', 500, 0, '2017-07-01', null, 'Footwear with leather uppers (up to ₹2,500 per pair; 18% above)'),
  ('6404', 500, 0, '2017-07-01', null, 'Sports and textile footwear (up to ₹2,500 per pair; 18% above)'),
  ('6601', 1200, 0, '2017-07-01', '2025-09-21', 'Umbrellas and sun umbrellas'),
  ('6601', 500, 0, '2025-09-22', null, 'Umbrellas and sun umbrellas'),
  ('6907', 2800, 0, '2017-07-01', '2025-09-21', 'Ceramic tiles, flags and paving'),
  ('6907', 1800, 0, '2025-09-22', null, 'Ceramic tiles, flags and paving'),
  ('6911', 1200, 0, '2017-07-01', '2025-09-21', 'Porcelain or china tableware, kitchenware'),
  ('6911', 500, 0, '2025-09-22', null, 'Porcelain or china tableware, kitchenware'),
  ('6912', 1200, 0, '2017-07-01', '2025-09-21', 'Ceramic tableware, kitchenware (other than porcelain)'),
  ('6912', 500, 0, '2025-09-22', null, 'Ceramic tableware, kitchenware (other than porcelain)'),
  ('7007', 1800, 0, '2017-07-01', null, 'Safety glass, toughened or laminated'),
  ('7013', 1800, 0, '2017-07-01', null, 'Glassware for table, kitchen, office'),
  ('7102', 25, 0, '2017-07-01', null, 'Diamonds, rough or unworked'),
  ('710239', 150, 0, '2017-07-01', null, 'Diamonds, cut and polished'),
  ('7108', 300, 0, '2017-07-01', null, 'Gold, unwrought or semi-manufactured'),
  ('7113', 300, 0, '2017-07-01', null, 'Jewellery of precious metal'),
  ('7117', 300, 0, '2017-07-01', null, 'Imitation jewellery'),
  ('7208', 1800, 0, '2017-07-01', null, 'Flat-rolled products of iron or steel'),
  ('7214', 1800, 0, '2017-07-01', null, 'Bars and rods of iron or steel'),
  ('7306', 1800, 0, '2017-07-01', null, 'Tubes and pipes of iron or steel'),
  ('7308', 1800, 0, '2017-07-01', null, 'Structures and parts of iron or steel'),
  ('7321', 1800, 0, '2017-07-01', null, 'Stoves, cookers, gas burners'),
  ('7323', 1200, 0, '2017-07-01', '2025-09-21', 'Kitchen and table articles of iron or steel, utensils'),
  ('7323', 500, 0, '2025-09-22', null, 'Kitchen and table articles of iron or steel, utensils'),
  ('7324', 1800, 0, '2017-07-01', null, 'Sanitary ware of iron or steel'),
  ('7403', 1800, 0, '2017-07-01', null, 'Refined copper and copper alloys'),
  ('7601', 1800, 0, '2017-07-01', null, 'Unwrought aluminium'),
  ('7615', 1200, 0, '2017-07-01', '2025-09-21', 'Kitchen and table articles of aluminium'),
  ('7615', 500, 0, '2025-09-22', null, 'Kitchen and table articles of aluminium'),
  ('8211', 1800, 0, '2017-07-01', null, 'Knives with cutting blades'),
  ('8215', 1200, 0, '2017-07-01', '2025-09-21', 'Spoons, forks, ladles, kitchen cutlery'),
  ('8215', 500, 0, '2025-09-22', null, 'Spoons, forks, ladles, kitchen cutlery'),
  ('8301', 1800, 0, '2017-07-01', null, 'Padlocks and locks'),
  ('8302', 1800, 0, '2017-07-01', null, 'Base metal mountings, fittings, hardware'),
  ('8413', 1800, 0, '2017-07-01', null, 'Pumps for liquids'),
  ('8414', 1800, 0, '2017-07-01', null, 'Fans, air compressors, ventilation hoods'),
  ('8415', 2800, 0, '2017-07-01', '2025-09-21', 'Air conditioners'),
  ('8415', 1800, 0, '2025-09-22', null, 'Air conditioners'),
  ('8418', 1800, 0, '2017-07-01', null, 'Refrigerators, freezers'),
  ('8419', 1800, 0, '2017-07-01', null, 'Water heaters, geysers (non-electric)'),
  ('841919', 500, 0, '2017-07-01', null, 'Solar water heaters'),
  ('8422', 2800, 0, '2017-07-01', '2025-09-21', 'Dishwashers, packing machinery'),
  ('8422', 1800, 0, '2025-09-22', null, 'Dishwashers, packing machinery'),
  ('8423', 1800, 0, '2017-07-01', null, 'Weighing machinery'),
  ('8432', 1200, 0, '2017-07-01', '2025-09-21', 'Agricultural machinery: ploughs, seeders, sprayers'),
  ('8432', 500, 0, '2025-09-22', null, 'Agricultural machinery: ploughs, seeders, sprayers'),
  ('8433', 1200, 0, '2017-07-01', '2025-09-21', 'Harvesting and threshing machinery'),
  ('8433', 500, 0, '2025-09-22', null, 'Harvesting and threshing machinery'),
  ('8443', 1800, 0, '2017-07-01', null, 'Printers, photocopiers, printing machinery'),
  ('8450', 1800, 0, '2017-07-01', null, 'Washing machines'),
  ('8452', 1200, 0, '2017-07-01', '2025-09-21', 'Sewing machines'),
  ('8452', 500, 0, '2025-09-22', null, 'Sewing machines'),
  ('8471', 1800, 0, '2017-07-01', null, 'Computers, laptops, data processing machines'),
  ('8473', 1800, 0, '2017-07-01', null, 'Parts and accessories of computers'),
  ('8481', 1800, 0, '2017-07-01', null, 'Taps, cocks, valves'),
  ('8504', 1800, 0, '2017-07-01', null, 'Transformers, chargers, UPS, adapters'),
  ('8506', 1800, 0, '2017-07-01', null, 'Primary cells and batteries'),
  ('8507', 1800, 0, '2017-07-01', null, 'Rechargeable batteries, lithium-ion, power banks'),
  ('8508', 1800, 0, '2017-07-01', null, 'Vacuum cleaners'),
  ('8509', 1800, 0, '2017-07-01', null, 'Mixers, grinders, juicers, domestic appliances'),
  ('8510', 1800, 0, '2017-07-01', null, 'Shavers, hair clippers, trimmers'),
  ('8516', 1800, 0, '2017-07-01', null, 'Electric water heaters, irons, microwaves, toasters'),
  ('8517', 1800, 0, '2017-07-01', null, 'Mobile phones, routers, telephone sets'),
  ('8518', 1800, 0, '2017-07-01', null, 'Headphones, microphones, speakers'),
  ('8523', 1800, 0, '2017-07-01', null, 'Memory cards, USB drives, discs'),
  ('8525', 1800, 0, '2017-07-01', null, 'Cameras, transmission apparatus'),
  ('8528', 2800, 0, '2017-07-01', '2025-09-21', 'Televisions, monitors, projectors'),
  ('8528', 1800, 0, '2025-09-22', null, 'Televisions, monitors, projectors'),
  ('8536', 1800, 0, '2017-07-01', null, 'Switches, sockets, plugs, circuit breakers'),
  ('8539', 1200, 0, '2017-07-01', '2025-09-21', 'LED lamps and bulbs'),
  ('8539', 1800, 0, '2025-09-22', null, 'LED lamps and bulbs'),
  ('8541', 1200, 0, '2017-07-01', '2025-09-21', 'Solar cells and photovoltaic modules'),
  ('8541', 500, 0, '2025-09-22', null, 'Solar cells and photovoltaic modules'),
  ('8544', 1800, 0, '2017-07-01', null, 'Insulated wires and cables'),
  ('8701', 1200, 0, '2017-07-01', '2025-09-21', 'Tractors (other than road tractors)'),
  ('8701', 500, 0, '2025-09-22', null, 'Tractors (other than road tractors)'),
  ('8702', 2800, 0, '2017-07-01', '2025-09-21', 'Buses and motor vehicles for ten or more persons'),
  ('8702', 1800, 0, '2025-09-22', null, 'Buses and motor vehicles for ten or more persons'),
  ('870321', 2800, 100, '2017-07-01', '2025-09-21', 'Small cars: petrol up to 1200 cc, diesel up to 1500 cc, under 4 m'),
  ('870321', 1800, 0, '2025-09-22', null, 'Small cars: petrol up to 1200 cc, diesel up to 1500 cc, under 4 m'),
  ('870323', 2800, 2000, '2017-07-01', '2025-09-21', 'Cars above the small-car limits, SUVs'),
  ('870323', 4000, 0, '2025-09-22', null, 'Cars above the small-car limits, SUVs'),
  ('870380', 500, 0, '2017-07-01', null, 'Electric vehicles'),
  ('8704', 2800, 0, '2017-07-01', '2025-09-21', 'Goods transport vehicles, trucks'),
  ('8704', 1800, 0, '2025-09-22', null, 'Goods transport vehicles, trucks'),
  ('8708', 2800, 0, '2017-07-01', '2025-09-21', 'Parts and accessories of motor vehicles'),
  ('8708', 1800, 0, '2025-09-22', null, 'Parts and accessories of motor vehicles'),
  ('871120', 2800, 0, '2017-07-01', '2025-09-21', 'Motorcycles and scooters up to 350 cc'),
  ('871120', 1800, 0, '2025-09-22', null, 'Motorcycles and scooters up to 350 cc'),
  ('871140', 2800, 300, '2017-07-01', '2025-09-21', 'Motorcycles above 350 cc'),
  ('871140', 4000, 0, '2025-09-22', null, 'Motorcycles above 350 cc'),
  ('8712', 1200, 0, '2017-07-01', '2025-09-21', 'Bicycles'),
  ('8712', 500, 0, '2025-09-22', null, 'Bicycles'),
  ('8713', 500, 0, '2017-07-01', null, 'Wheelchairs, carriages for disabled persons'),
  ('871491', 1200, 0, '2017-07-01', '2025-09-21', 'Bicycle parts and accessories'),
  ('871491', 500, 0, '2025-09-22', null, 'Bicycle parts and accessories'),
  ('900490', 1200, 0, '2017-07-01', '2025-09-21', 'Spectacles for correcting vision'),
  ('900490', 500, 0, '2025-09-22', null, 'Spectacles for correcting vision'),
  ('9018', 1200, 0, '2017-07-01', '2025-09-21', 'Medical, surgical and dental instruments, diagnostic kits'),
  ('9018', 500, 0, '2025-09-22', null, 'Medical, surgical and dental instruments, diagnostic kits'),
  ('9021', 0, 0, '2017-07-01', null, 'Hearing aids, orthopaedic appliances'),
  ('9028', 1800, 0, '2017-07-01', null, 'Electricity, gas and water meters'),
  ('9102', 1800, 0, '2017-07-01', null, 'Wrist watches'),
  ('9105', 1800, 0, '2017-07-01', null, 'Clocks'),
  ('9401', 1800, 0, '2017-07-01', null, 'Seats and chairs'),
  ('9403', 1800, 0, '2017-07-01', null, 'Furniture of wood, metal or plastic'),
  ('9404', 1800, 0, '2017-07-01', null, 'Mattresses, quilts, pillows'),
  ('9405', 1800, 0, '2017-07-01', null, 'Lamps and lighting fittings'),
  ('950300', 1200, 0, '2017-07-01', '2025-09-21', 'Toys, non-electronic (electronic toys 18%)'),
  ('950300', 500, 0, '2025-09-22', null, 'Toys, non-electronic (electronic toys 18%)'),
  ('9504', 1800, 0, '2017-07-01', null, 'Video game consoles, playing cards, board games'),
  ('9506', 1200, 0, '2017-07-01', '2025-09-21', 'Sports goods, gym and fitness equipment'),
  ('9506', 500, 0, '2025-09-22', null, 'Sports goods, gym and fitness equipment'),
  ('960321', 1800, 0, '2017-07-01', '2025-09-21', 'Toothbrushes'),
  ('960321', 500, 0, '2025-09-22', null, 'Toothbrushes'),
  ('9608', 1800, 0, '2017-07-01', '2025-09-21', 'Ball-point pens, fountain pens, markers'),
  ('9608', 500, 0, '2025-09-22', null, 'Ball-point pens, fountain pens, markers'),
  ('9609', 1200, 0, '2017-07-01', '2025-09-21', 'Pencils, crayons, chalk'),
  ('9609', 0, 0, '2025-09-22', null, 'Pencils, crayons, chalk'),
  ('9617', 1800, 0, '2017-07-01', null, 'Vacuum flasks'),
  ('9619', 0, 0, '2017-07-01', null, 'Sanitary towels, tampons'),
  ('9954', 1800, 0, '2017-07-01', null, 'Construction services (works contract)'),
  ('995411', 1800, 0, '2017-07-01', null, 'Construction of residential buildings'),
  ('9961', 1800, 0, '2017-07-01', null, 'Services in wholesale trade, commission agents'),
  ('9962', 1800, 0, '2017-07-01', null, 'Services in retail trade'),
  ('996311', 1200, 0, '2017-07-01', '2025-09-21', 'Hotel accommodation, room tariff up to ₹7,500 per night'),
  ('996311', 500, 0, '2025-09-22', null, 'Hotel accommodation, room tariff up to ₹7,500 per night'),
  ('996312', 1800, 0, '2017-07-01', null, 'Hotel accommodation, room tariff above ₹7,500 per night'),
  ('996331', 500, 0, '2017-07-01', null, 'Restaurant services, standalone (without ITC)'),
  ('996334', 500, 0, '2017-07-01', null, 'Outdoor catering'),
  ('996411', 500, 0, '2017-07-01', null, 'Local passenger transport: taxi, cab, auto'),
  ('996425', 500, 0, '2017-07-01', null, 'Air passenger transport, economy class'),
  ('996426', 1200, 0, '2017-07-01', '2025-09-21', 'Air passenger transport, business class'),
  ('996426', 1800, 0, '2025-09-22', null, 'Air passenger transport, business class'),
  ('996511', 500, 0, '2017-07-01', null, 'Goods transport agency, road (reverse charge)'),
  ('996512', 1800, 0, '2017-07-01', null, 'Courier and express delivery services'),
  ('996601', 1800, 0, '2017-07-01', null, 'Rental of passenger vehicles with operator'),
  ('996712', 1800, 0, '2017-07-01', null, 'Storage and warehousing services'),
  ('996719', 0, 0, '2017-07-01', null, 'Warehousing of agricultural produce'),
  ('997111', 1800, 0, '2017-07-01', null, 'Banking and financial services, charges and fees'),
  ('997132', 1800, 0, '2017-07-01', '2025-09-21', 'Life insurance, individual policies'),
  ('997132', 0, 0, '2025-09-22', null, 'Life insurance, individual policies'),
  ('997133', 1800, 0, '2017-07-01', '2025-09-21', 'Health insurance, individual policies'),
  ('997133', 0, 0, '2025-09-22', null, 'Health insurance, individual policies'),
  ('997211', 0, 0, '2017-07-01', null, 'Renting of residential dwelling for residence'),
  ('997212', 1800, 0, '2017-07-01', null, 'Renting of commercial or industrial property'),
  ('997331', 1800, 0, '2017-07-01', null, 'Licensing of software, IP rights'),
  ('998111', 1800, 0, '2017-07-01', null, 'Research and development services'),
  ('998211', 1800, 0, '2017-07-01', null, 'Legal services (reverse charge for business entities)'),
  ('998221', 1800, 0, '2017-07-01', null, 'Accounting, bookkeeping, auditing'),
  ('998311', 1800, 0, '2017-07-01', null, 'Management consulting'),
  ('998313', 1800, 0, '2017-07-01', null, 'IT consulting and support'),
  ('998314', 1800, 0, '2017-07-01', null, 'Software development, IT design services'),
  ('998361', 1800, 0, '2017-07-01', null, 'Advertising services'),
  ('998411', 1800, 0, '2017-07-01', null, 'Telecommunication, voice services'),
  ('998422', 1800, 0, '2017-07-01', null, 'Internet access services'),
  ('998513', 1800, 0, '2017-07-01', null, 'Manpower supply, contract staffing'),
  ('998521', 1800, 0, '2017-07-01', null, 'Security services'),
  ('998533', 1800, 0, '2017-07-01', null, 'Cleaning and housekeeping services'),
  ('998596', 1800, 0, '2017-07-01', null, 'Event management services'),
  ('998612', 0, 0, '2017-07-01', null, 'Agricultural support services: harvesting, cultivation'),
  ('998714', 1800, 0, '2017-07-01', null, 'Maintenance and repair of motor vehicles'),
  ('998715', 1800, 0, '2017-07-01', null, 'Repair of electrical household appliances'),
  ('998821', 500, 0, '2017-07-01', null, 'Job work on textiles and apparel'),
  ('998873', 1200, 0, '2017-07-01', '2025-09-21', 'Job work, other manufacturing services'),
  ('998873', 1800, 0, '2025-09-22', null, 'Job work, other manufacturing services'),
  ('998912', 1800, 0, '2017-07-01', null, 'Printing and reproduction services'),
  ('999210', 0, 0, '2017-07-01', null, 'Pre-primary and school education'),
  ('999293', 1800, 0, '2017-07-01', null, 'Commercial training and coaching'),
  ('999311', 0, 0, '2017-07-01', null, 'Inpatient hospital services'),
  ('999312', 0, 0, '2017-07-01', null, 'Medical and dental services'),
  ('999331', 1800, 0, '2017-07-01', null, 'Cosmetic and plastic surgery'),
  ('999411', 1800, 0, '2017-07-01', null, 'Sewerage, waste collection and disposal'),
  ('999591', 0, 0, '2017-07-01', null, 'Services by religious and charitable organisations'),
  ('999611', 1800, 0, '2017-07-01', null, 'Film, video and audio production'),
  ('999621', 1200, 0, '2017-07-01', '2025-09-21', 'Cinema admission, ticket up to ₹100'),
  ('999621', 500, 0, '2025-09-22', null, 'Cinema admission, ticket up to ₹100'),
  ('999622', 1800, 0, '2017-07-01', null, 'Cinema admission, ticket above ₹100'),
  ('999651', 1800, 0, '2017-07-01', null, 'Amusement parks, theme parks'),
  ('999692', 2800, 0, '2017-07-01', '2025-09-21', 'Online money gaming, casinos, betting, race clubs'),
  ('999692', 4000, 0, '2025-09-22', null, 'Online money gaming, casinos, betting, race clubs'),
  ('999693', 1800, 0, '2017-07-01', '2025-09-21', 'Gym, fitness centres, yoga classes'),
  ('999693', 500, 0, '2025-09-22', null, 'Gym, fitness centres, yoga classes'),
  ('999711', 1800, 0, '2017-07-01', null, 'Laundry and dry cleaning'),
  ('999721', 1800, 0, '2017-07-01', '2025-09-21', 'Hairdressing, salon and beauty treatment'),
  ('999721', 500, 0, '2025-09-22', null, 'Hairdressing, salon and beauty treatment'),
  ('999729', 0, 0, '2017-07-01', null, 'Funeral and cremation services')
on conflict do nothing;

-- -----------------------------------------------------------------------------
-- Row Level Security
-- -----------------------------------------------------------------------------
alter table public.hsn_master enable row level security;
alter table public.gst_rate_schedule enable row level security;
alter table public.gst_ledger enable row level security;

-- Reference data is public, who edited it is not: anonymous readers get the reference columns only
-- (created_by / updated_by hold platform staff user ids).
revoke all on public.hsn_master, public.gst_rate_schedule from anon;
grant select (code, description, default_rate_bp, default_cess_bp, is_service, chapter)
  on public.hsn_master to anon;
grant select (id, hsn_sac, rate_bp, cess_bp, effective_from, effective_to, description, is_service)
  on public.gst_rate_schedule to anon;
create policy hsn_master_select_all on public.hsn_master for select to anon, authenticated using (true);
create policy hsn_master_write_platform_admins on public.hsn_master for all to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());
create policy gst_rate_schedule_select_all on public.gst_rate_schedule for select to anon, authenticated using (true);
create policy gst_rate_schedule_write_platform_admins on public.gst_rate_schedule for all to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());

-- Report viewers and accountants read their organization's ledger; only the worker writes it.
create policy gst_ledger_select_report_viewers on public.gst_ledger for select to authenticated
  using (app.has_permission(organization_id, 'report.view') or app.has_permission(organization_id, 'ledger.view'));
revoke insert, update, delete on public.gst_ledger from authenticated;
revoke all on public.gst_ledger from anon;

-- -----------------------------------------------------------------------------
-- Functions: public reference lookups (anon, authenticated)
-- -----------------------------------------------------------------------------

-- The rate for a product code on a date: among entries effective that day whose code prefixes the
-- product code, the longest code wins (ties: the later start). Null when nothing matches. Every prefix
-- of the code (2 to 8 digits) is an equality probe on (hsn_sac, effective_from); only the public
-- columns leave the function because anonymous callers use it.
create or replace function public.tax_rate_for(p_hsn_sac text, p_on date default current_date) returns jsonb
language sql stable security definer set search_path = public as $$
  with code as (select regexp_replace(coalesce(p_hsn_sac, ''), '\s+', '', 'g') as v)
  select jsonb_build_object(
           'id', r.id, 'hsn_sac', r.hsn_sac, 'rate_bp', r.rate_bp, 'cess_bp', r.cess_bp,
           'effective_from', r.effective_from, 'effective_to', r.effective_to,
           'description', r.description, 'is_service', r.is_service)
    from public.gst_rate_schedule r, code
   where r.hsn_sac in (select left(code.v, n) from generate_series(2, least(length(code.v), 8)) n)
     and r.effective_from <= p_on
     and (r.effective_to is null or r.effective_to >= p_on)
   order by length(r.hsn_sac) desc, r.effective_from desc
   limit 1
$$;

-- Type-ahead over the master: digits match codes (exact, prefix, contained); words match descriptions
-- (every word present ranks above partial matches, shorter descriptions first). Returns the public
-- columns only (anonymous callers).
create or replace function public.tax_suggest_hsn(p_query text, p_limit integer default 10)
returns table (
  code text,
  description text,
  default_rate_bp integer,
  default_cess_bp integer,
  is_service boolean,
  chapter char(2)
)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_q text := lower(btrim(coalesce(p_query, '')));
  v_digits text;
  v_limit integer := least(greatest(coalesce(p_limit, 10), 1), 50);
  v_words text[];
begin
  if v_q = '' then
    return;
  end if;
  v_digits := regexp_replace(v_q, '\s+', '', 'g');
  if v_digits ~ '^[0-9]+$' then
    return query
      select h.code, h.description, h.default_rate_bp, h.default_cess_bp, h.is_service, h.chapter
        from public.hsn_master h
       where h.code = v_digits
          or h.code like v_digits || '%'
          or v_digits like h.code || '%'
          or h.code like '%' || v_digits || '%'
       order by case
                  when h.code = v_digits then 0
                  when h.code like v_digits || '%' then 1
                  when v_digits like h.code || '%' then 2
                  else 3
                end,
                length(h.code), h.code
       limit v_limit;
    return;
  end if;
  select array_agg(w) into v_words from regexp_split_to_table(v_q, '[^a-z0-9]+') w where w <> '';
  if v_words is null then
    return;
  end if;
  return query
    select h.code, h.description, h.default_rate_bp, h.default_cess_bp, h.is_service, h.chapter
      from public.hsn_master h
     where exists (select 1 from unnest(v_words) w where lower(h.description) like '%' || w || '%')
     order by (select bool_and(lower(h.description) like '%' || w || '%') from unnest(v_words) w) desc,
              (lower(h.description) ~ ('\m' || v_words[1])) desc,
              length(h.description), h.code
     limit v_limit;
end $$;

-- Public lookups are meant for everyone, anonymous visitors included.
revoke all on function public.tax_rate_for(text, date), public.tax_suggest_hsn(text, integer) from public;
grant execute on function public.tax_rate_for(text, date), public.tax_suggest_hsn(text, integer)
  to anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Functions: platform admin (authenticated, checked inside)
-- -----------------------------------------------------------------------------

-- Publishes one rate entry: validates, optionally closes the open entry of the same code the day
-- before, then inserts or replaces by id. Overlaps surface as TAX_RATE_OVERLAP.
create or replace function public.tax_admin_upsert_rate(
  p_id uuid,
  p_hsn_sac text,
  p_rate_bp integer,
  p_cess_bp integer default 0,
  p_effective_from date default current_date,
  p_effective_to date default null,
  p_description text default null,
  p_close_previous boolean default true
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_code text := regexp_replace(coalesce(p_hsn_sac, ''), '\s+', '', 'g');
  v_id uuid := coalesce(p_id, gen_random_uuid());
  v_user uuid := auth.uid();
  v_row public.gst_rate_schedule%rowtype;
begin
  if not app.is_platform_admin() then
    raise exception 'FORBIDDEN: platform admin only' using errcode = '42501';
  end if;
  if v_code !~ '^[0-9]{2,8}$' then
    raise exception 'TAX_INVALID_HSN: %', coalesce(p_hsn_sac, '');
  end if;
  if p_rate_bp is null or p_rate_bp not between 0 and 10000 or coalesce(p_cess_bp, 0) not between 0 and 10000 then
    raise exception 'TAX_INVALID_RATE: basis points must be between 0 and 10000';
  end if;
  if p_effective_from is null or (p_effective_to is not null and p_effective_to < p_effective_from) then
    raise exception 'TAX_INVALID_PERIOD: effective end must not precede the start';
  end if;
  if p_close_previous then
    update public.gst_rate_schedule
       set effective_to = p_effective_from - 1, updated_by = v_user
     where hsn_sac = v_code and effective_to is null and effective_from < p_effective_from and id <> v_id;
  end if;
  begin
    insert into public.gst_rate_schedule (id, hsn_sac, rate_bp, cess_bp, effective_from, effective_to, description, created_by, updated_by)
    values (v_id, v_code, p_rate_bp, coalesce(p_cess_bp, 0), p_effective_from, p_effective_to, p_description, v_user, v_user)
    on conflict (id) do update
      set hsn_sac = excluded.hsn_sac,
          rate_bp = excluded.rate_bp,
          cess_bp = excluded.cess_bp,
          effective_from = excluded.effective_from,
          effective_to = excluded.effective_to,
          description = excluded.description,
          updated_by = v_user
    returning * into v_row;
  exception when exclusion_violation then
    raise exception 'TAX_RATE_OVERLAP: % already has a rate for part of % to %',
      v_code, p_effective_from, coalesce(p_effective_to::text, 'open');
  end;
  return to_jsonb(v_row);
end $$;

-- Publishes a batch of entries in one transaction, in order: either every entry lands or none does,
-- so a rate notification is never half applied. Returns the saved rows as a jsonb array.
create or replace function public.tax_admin_upsert_rates(p_entries jsonb, p_close_previous boolean default true)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_entry jsonb;
  v_saved jsonb := '[]'::jsonb;
begin
  if not app.is_platform_admin() then
    raise exception 'FORBIDDEN: platform admin only' using errcode = '42501';
  end if;
  if p_entries is null or jsonb_typeof(p_entries) <> 'array' or jsonb_array_length(p_entries) not between 1 and 500 then
    raise exception 'VALIDATION_FAILED: entries must be an array of 1 to 500 rates';
  end if;
  for v_entry in select e from jsonb_array_elements(p_entries) e loop
    v_saved := v_saved || jsonb_build_array(public.tax_admin_upsert_rate(
      (v_entry ->> 'id')::uuid,
      v_entry ->> 'hsn_sac',
      (v_entry ->> 'rate_bp')::integer,
      coalesce((v_entry ->> 'cess_bp')::integer, 0),
      (v_entry ->> 'effective_from')::date,
      (v_entry ->> 'effective_to')::date,
      v_entry ->> 'description',
      coalesce(p_close_previous, true)));
  end loop;
  return v_saved;
end $$;

-- Supabase grants EXECUTE on new functions to anon and authenticated through default privileges;
-- `revoke ... from public` does not undo those per-role grants, so they are revoked by name.
revoke all on function
  public.tax_admin_upsert_rate(uuid, text, integer, integer, date, date, text, boolean),
  public.tax_admin_upsert_rates(jsonb, boolean)
from public, anon;
grant execute on function
  public.tax_admin_upsert_rate(uuid, text, integer, integer, date, date, text, boolean),
  public.tax_admin_upsert_rates(jsonb, boolean)
to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Functions: worker side (service role)
-- -----------------------------------------------------------------------------
-- The grants below are the first line of defence; each function also refuses API roles in its body,
-- in case a grant ever leaks (Supabase default privileges). An empty role is a direct database
-- connection (migrations, cron, tests).

-- One document in, one row out. Replays replace the amounts, keep the first id and never clear a
-- reversal that already happened (a redelivered issue after a void must not resurrect the invoice).
-- A document id already filed under another organization is refused rather than overwritten, and so
-- is a document in another currency (returns are filed in rupees).
create or replace function public.tax_ledger_upsert(p_entry jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_row public.gst_ledger%rowtype;
begin
  if coalesce(auth.role(), '') not in ('service_role', '') then
    raise exception 'FORBIDDEN: the GST ledger is written by the event worker only' using errcode = '42501';
  end if;
  if p_entry is null or p_entry ->> 'organization_id' is null or p_entry ->> 'document_id' is null then
    raise exception 'VALIDATION_FAILED: organization_id and document_id are required';
  end if;
  if coalesce(p_entry ->> 'currency', 'INR') <> 'INR' then
    raise exception 'TAX_CURRENCY_MISMATCH: the GST ledger holds INR documents only, got %', p_entry ->> 'currency';
  end if;
  insert into public.gst_ledger (
    id, organization_id, period, document_type, document_id, document_number, counterparty_id, counterparty_gstin,
    place_of_supply, supply_category, reverse_charge, is_inter_state, taxable_minor, cgst_minor, sgst_minor,
    igst_minor, cess_minor, total_minor, currency, occurred_at, rate_buckets, hsn_lines, reversed_by, reversed_at)
  values (
    coalesce((p_entry ->> 'id')::uuid, gen_random_uuid()),
    (p_entry ->> 'organization_id')::uuid,
    p_entry ->> 'period',
    p_entry ->> 'document_type',
    (p_entry ->> 'document_id')::uuid,
    p_entry ->> 'document_number',
    (p_entry ->> 'counterparty_id')::uuid,
    p_entry ->> 'counterparty_gstin',
    p_entry ->> 'place_of_supply',
    p_entry ->> 'supply_category',
    coalesce((p_entry ->> 'reverse_charge')::boolean, false),
    coalesce((p_entry ->> 'is_inter_state')::boolean, false),
    (p_entry ->> 'taxable_minor')::bigint,
    coalesce((p_entry ->> 'cgst_minor')::bigint, 0),
    coalesce((p_entry ->> 'sgst_minor')::bigint, 0),
    coalesce((p_entry ->> 'igst_minor')::bigint, 0),
    coalesce((p_entry ->> 'cess_minor')::bigint, 0),
    (p_entry ->> 'total_minor')::bigint,
    coalesce(p_entry ->> 'currency', 'INR'),
    (p_entry ->> 'occurred_at')::timestamptz,
    coalesce(p_entry -> 'rate_buckets', '[]'::jsonb),
    coalesce(p_entry -> 'hsn_lines', '[]'::jsonb),
    (p_entry ->> 'reversed_by')::uuid,
    case when p_entry ->> 'reversed_by' is null then null else now() end)
  on conflict (document_type, document_id) do update
    set period = excluded.period,
        document_number = excluded.document_number,
        counterparty_id = excluded.counterparty_id,
        counterparty_gstin = excluded.counterparty_gstin,
        place_of_supply = excluded.place_of_supply,
        supply_category = excluded.supply_category,
        reverse_charge = excluded.reverse_charge,
        is_inter_state = excluded.is_inter_state,
        taxable_minor = excluded.taxable_minor,
        cgst_minor = excluded.cgst_minor,
        sgst_minor = excluded.sgst_minor,
        igst_minor = excluded.igst_minor,
        cess_minor = excluded.cess_minor,
        total_minor = excluded.total_minor,
        currency = excluded.currency,
        occurred_at = excluded.occurred_at,
        rate_buckets = excluded.rate_buckets,
        hsn_lines = excluded.hsn_lines,
        reversed_by = coalesce(public.gst_ledger.reversed_by, excluded.reversed_by),
        reversed_at = coalesce(public.gst_ledger.reversed_at, excluded.reversed_at)
    where public.gst_ledger.organization_id = excluded.organization_id
  returning * into v_row;
  if not found then
    raise exception 'CONFLICT: % % is recorded for another organization',
      p_entry ->> 'document_type', p_entry ->> 'document_id';
  end if;
  return to_jsonb(v_row);
end $$;

-- Marks a document voided. When the void arrives before the document (out-of-order delivery, or the
-- issue handler still retrying), a reversed placeholder holds the void in the void's period; the
-- document's later upsert fills in the amounts and keeps reversed_by, so a voided invoice never
-- reaches a return. True when this call reversed the document; false when it was already reversed
-- or the document belongs to another organization.
create or replace function public.tax_ledger_reverse(
  p_organization_id uuid,
  p_document_type text,
  p_document_id uuid,
  p_reversed_by uuid,
  p_period text,
  p_occurred_at timestamptz
) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_count integer;
begin
  if coalesce(auth.role(), '') not in ('service_role', '') then
    raise exception 'FORBIDDEN: the GST ledger is written by the event worker only' using errcode = '42501';
  end if;
  if p_organization_id is null or p_document_type is null or p_document_id is null or p_reversed_by is null
     or p_period is null or p_occurred_at is null then
    raise exception 'VALIDATION_FAILED: organization, document, reversing event, period and date are required';
  end if;
  insert into public.gst_ledger (
    id, organization_id, period, document_type, document_id, document_number, supply_category,
    taxable_minor, total_minor, currency, occurred_at, reversed_by, reversed_at)
  values (
    p_reversed_by, p_organization_id, p_period, p_document_type, p_document_id, p_document_id::text, 'exempt',
    0, 0, 'INR', p_occurred_at, p_reversed_by, now())
  on conflict do nothing;
  get diagnostics v_count = row_count;
  if v_count > 0 then
    return true;
  end if;
  update public.gst_ledger
     set reversed_by = p_reversed_by, reversed_at = now()
   where organization_id = p_organization_id
     and document_type = p_document_type
     and document_id = p_document_id
     and reversed_by is null;
  get diagnostics v_count = row_count;
  return v_count > 0;
end $$;

-- The GSTIN of a customer or vendor, read from the owning module's table when it exists.
create or replace function public.tax_counterparty_gstin(p_organization_id uuid, p_kind text, p_id uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  v_table text := case p_kind when 'customer' then 'public.customers' when 'vendor' then 'public.vendors' else null end;
  v_gstin text;
begin
  if coalesce(auth.role(), '') not in ('service_role', '') then
    raise exception 'FORBIDDEN: counterparty GSTINs are read by the event worker only' using errcode = '42501';
  end if;
  if v_table is null then
    raise exception 'VALIDATION_FAILED: kind must be customer or vendor';
  end if;
  if to_regclass(v_table) is null then
    return null;
  end if;
  begin
    execute format('select gstin::text from %s where id = $1 and organization_id = $2', v_table)
      into v_gstin using p_id, p_organization_id;
  exception when undefined_column then
    return null;
  end;
  return v_gstin;
end $$;

revoke all on function
  public.tax_ledger_upsert(jsonb),
  public.tax_ledger_reverse(uuid, text, uuid, uuid, text, timestamptz),
  public.tax_counterparty_gstin(uuid, text, uuid)
from public, anon, authenticated;
grant execute on function
  public.tax_ledger_upsert(jsonb),
  public.tax_ledger_reverse(uuid, text, uuid, uuid, text, timestamptz),
  public.tax_counterparty_gstin(uuid, text, uuid)
to service_role;
