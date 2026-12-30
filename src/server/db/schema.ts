/** Kept in its own schema so Supabase's public API can't reach these tables. Safe to run repeatedly. */
export const schema = `
create schema if not exists shop;
create table if not exists shop.products (
  id text primary key, brand text not null, name text not null, description text not null default '',
  format text not null, price int not null check (price > 0), regular_price int,
  image text not null default '', youtube_url text not null default '', instagram_url text not null default '',
  access_url text not null default '', includes text not null default '', active boolean not null default true,
  sort serial
);
create table if not exists shop.bumps (
  id text primary key, offer text not null references shop.products(id), price int not null check (price > 0),
  show_with text not null, title text not null, text text not null default '', active boolean not null default true,
  sort serial
);
create table if not exists shop.testimonials (
  id serial primary key, brand text not null, text text not null default '', author text not null default '',
  context text not null default '', image text not null default '', video_url text not null default '',
  active boolean not null default true
);
create table if not exists shop.settings (key text primary key, value text not null);
create table if not exists shop.orders (
  id uuid primary key default gen_random_uuid(), number serial, created_at timestamptz not null default now(),
  status text not null check (status in ('pending','paid','demo')), paid_at timestamptz,
  total int not null, shipping int not null default 0,
  name text not null, email text not null, phone text not null, address text not null default '',
  razorpay_order_id text unique, razorpay_payment_id text
);
create table if not exists shop.order_items (
  order_id uuid not null references shop.orders(id) on delete cascade, product_id text not null,
  name text not null, brand text not null, price int not null, is_bump boolean not null default false
);
alter table shop.products add column if not exists category text not null default '';
create table if not exists shop.customers (
  id serial primary key, name text not null, email text not null unique, password text not null, created_at timestamptz not null default now()
);
alter table shop.customers alter column password drop not null;
create table if not exists shop.customer_sessions (
  token_hash text primary key, customer_id int not null references shop.customers(id) on delete cascade,
  expires_at timestamptz not null
);
create table if not exists shop.checkouts (
  id serial primary key, brand text not null, items text not null,
  ticket_hash text unique, token_hash text unique,
  customer_session text references shop.customer_sessions(token_hash) on delete cascade,
  created_at timestamptz not null default now()
);
alter table shop.orders add column if not exists customer_id int references shop.customers(id) on delete set null;
alter table shop.orders add column if not exists checkout_id int references shop.checkouts(id) on delete set null;
alter table shop.checkouts add column if not exists bumps text not null default '';
alter table shop.orders add column if not exists posted_at timestamptz;
alter table shop.orders add column if not exists tracking text not null default '';
alter table shop.customers add column if not exists phone text not null default '';
alter table shop.orders add column if not exists brand text not null default '';
alter table shop.orders add column if not exists emailed_at timestamptz;
create table if not exists shop.password_resets (
  token_hash text primary key, customer_id int not null references shop.customers(id) on delete cascade, expires_at timestamptz not null
);
create table if not exists shop.policies (
  brand text not null, kind text not null, text text not null, live boolean not null default false,
  updated_at timestamptz not null default now(), primary key (brand, kind)
);
create table if not exists shop.coupons (
  code text primary key, brand text not null default '', kind text not null check (kind in ('percent','rupees')), amount int not null check (amount > 0),
  min_order int not null default 0, ends_on text not null default '', max_uses int, active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table shop.checkouts add column if not exists coupon text not null default '';
alter table shop.orders add column if not exists coupon text not null default '';
alter table shop.orders add column if not exists discount int not null default 0;
alter table shop.order_items add column if not exists discount int not null default 0;
create table if not exists shop.addresses (
  id serial primary key, customer_id int not null references shop.customers(id) on delete cascade,
  label text not null default 'Home', address text not null, city text not null, state text not null, pin text not null,
  is_default boolean not null default false
);
create index if not exists addresses_customer on shop.addresses(customer_id);
create index if not exists orders_checkout on shop.orders(checkout_id);
create index if not exists orders_coupon on shop.orders(coupon) where coupon <> '';
create index if not exists orders_customer on shop.orders(customer_id);
create index if not exists order_items_order on shop.order_items(order_id);
create index if not exists orders_created on shop.orders(created_at desc);
create table if not exists shop.admins (
  id serial primary key, name text not null, email text not null unique, password text not null
);
create table if not exists shop.sessions (
  token_hash text primary key, admin_id int not null references shop.admins(id) on delete cascade, expires_at timestamptz not null
);
create table if not exists shop.sso_sessions (
  token_hash text primary key, customer_id int not null references shop.customers(id) on delete cascade,
  expires_at timestamptz not null
);
create table if not exists shop.sso_codes (
  code_hash text primary key, client text not null, redirect_uri text not null, challenge text not null,
  sso_hash text not null references shop.sso_sessions(token_hash) on delete cascade, expires_at timestamptz not null
);
alter table shop.customer_sessions add column if not exists sso_hash text references shop.sso_sessions(token_hash) on delete cascade;
create index if not exists customer_sessions_sso on shop.customer_sessions(sso_hash);
create table if not exists shop.login_failures (email text not null, at timestamptz not null default now());
create table if not exists shop.media (id uuid primary key default gen_random_uuid(), bytes bytea not null, created_at timestamptz not null default now());
create table if not exists shop.cart_items (
  customer_id int not null references shop.customers(id) on delete cascade,
  product_id text not null references shop.products(id) on delete cascade,
  added_at timestamptz not null default now(), primary key (customer_id, product_id)
);
`;
