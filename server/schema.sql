-- ONMCONNECT schema. Safe to run repeatedly (applied at every start).
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null, password_hash text not null,
  full_name text not null, company text, phone text not null, country text not null,
  account_type text not null check (account_type in ('mine_owner','mineral_supplier','investor','mineral_buyer','mining_company','equipment_provider')),
  website text, bio text,
  role text not null default 'user' check (role in ('user','admin')),
  email_verified boolean not null default false,
  suspended boolean not null default false,
  owner_verified boolean not null default false,
  company_verified boolean not null default false,
  listed boolean not null default true,
  trial_ends_at timestamptz, paid_until timestamptz,
  avatar_file uuid, logo_file uuid,
  created_at timestamptz not null default now()
);
create unique index if not exists users_email on users (lower(email));

create table if not exists sessions (token_hash text primary key, user_id uuid not null references users on delete cascade, expires_at timestamptz not null);
create table if not exists tokens (token_hash text primary key, user_id uuid not null references users on delete cascade, kind text not null, expires_at timestamptz not null);

create table if not exists listings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references users on delete cascade,
  kind text not null check (kind in ('mineral','mine','opportunity','equipment','logistics')),
  title text not null, category text not null, country text not null, location text not null,
  price numeric check (price >= 0), price_unit text, quantity numeric check (quantity >= 0), unit text,
  grade numeric check (grade >= 0), grade_unit text, op_status text, description text not null,
  details jsonb not null default '{}',
  status text not null default 'pending' check (status in ('pending','approved','rejected','removed')),
  reject_reason text, licence_verified boolean not null default false, featured boolean not null default false,
  views int not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists listings_browse on listings (kind, status, category, country);

create table if not exists files (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references users on delete cascade,
  listing_id uuid references listings on delete cascade,
  message_id uuid,
  purpose text not null, name text not null, mime text not null, size int not null, storage_key text not null,
  review text not null default 'unverified' check (review in ('unverified','verified','rejected')),
  review_note text, created_at timestamptz not null default now()
);
create index if not exists files_listing on files (listing_id);

create table if not exists saved (user_id uuid references users on delete cascade, listing_id uuid references listings on delete cascade, primary key (user_id, listing_id));

create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references users on delete cascade,
  user_b uuid not null references users on delete cascade,
  listing_id uuid references listings on delete set null,
  created_at timestamptz not null default now(), last_at timestamptz not null default now(),
  check (user_a < user_b)
);
create unique index if not exists conv_pair on conversations (user_a, user_b, coalesce(listing_id, '00000000-0000-0000-0000-000000000000'::uuid));
create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations on delete cascade,
  sender_id uuid not null references users on delete cascade,
  body text not null, created_at timestamptz not null default now(), read_at timestamptz
);
create index if not exists messages_conv on messages (conversation_id, created_at);

create table if not exists blocks (blocker uuid references users on delete cascade, blocked uuid references users on delete cascade, primary key (blocker, blocked));
create table if not exists reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references users on delete cascade,
  listing_id uuid references listings on delete set null,
  user_id uuid references users on delete set null,
  conversation_id uuid references conversations on delete set null,
  reason text not null, details text,
  status text not null default 'open', resolution text, created_at timestamptz not null default now()
);
create table if not exists notifications (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references users on delete cascade,
  body text not null, link text not null, read boolean not null default false, created_at timestamptz not null default now()
);

create table if not exists subscriptions (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references users on delete cascade,
  provider text not null, provider_ref text not null, cancel_token text,
  status text not null default 'pending', created_at timestamptz not null default now(), canceled_at timestamptz,
  unique (provider, provider_ref)
);
create table if not exists payments (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references users on delete cascade,
  provider text not null, provider_ref text not null,
  amount_cents int not null, currency text not null default 'USD',
  status text not null default 'pending' check (status in ('pending','paid','failed')),
  note text, created_at timestamptz not null default now(), paid_at timestamptz, period_end timestamptz,
  unique (provider, provider_ref)
);
alter table payments add column if not exists months int not null default 1;
alter table payments add column if not exists product text not null default 'membership';
alter table users add column if not exists equipment_credits int not null default 0;
alter table listings add column if not exists pack_until timestamptz;
create table if not exists reminders (user_id uuid references users on delete cascade, key text, primary key (user_id, key));
create table if not exists emails (
  id uuid primary key default gen_random_uuid(), to_addr text not null, subject text not null, body text not null,
  sent_at timestamptz, attempts int not null default 0, error text, created_at timestamptz not null default now()
);
create table if not exists contact_messages (
  id uuid primary key default gen_random_uuid(), name text not null, email text not null, subject text not null,
  message text not null, handled boolean not null default false, created_at timestamptz not null default now()
);
create table if not exists content (key text primary key, value text not null, updated_at timestamptz not null default now());
create table if not exists audit (id bigserial primary key, admin_id uuid, action text not null, target text, created_at timestamptz not null default now());

create table if not exists visit_salt (day date primary key, salt text not null);
create table if not exists visitors (day date not null, hash text not null, primary key (day, hash));
create table if not exists page_views (day date not null, path text not null, views int not null default 0, primary key (day, path));
create table if not exists withdrawals (
  id uuid primary key default gen_random_uuid(), request_id uuid not null unique,
  provider text not null, amount_cents int not null check (amount_cents > 0), currency text not null default 'USD',
  method text not null, status text not null check (status in ('sending','sent','failed')),
  reference text, note text, created_at timestamptz not null default now()
);

-- Growth: referrals, saved-search alerts
alter table users add column if not exists referral_code text;
alter table users add column if not exists alerts_off boolean not null default false;
alter table users add column if not exists alert_token text not null default replace(gen_random_uuid()::text, '-', '');
create unique index if not exists users_referral on users (referral_code);
alter table listings add column if not exists approved_at timestamptz;
update listings set approved_at = coalesce(updated_at, created_at) where status = 'approved' and approved_at is null;
create table if not exists referrals (
  referred uuid primary key references users on delete cascade, referrer uuid not null references users on delete cascade,
  rewarded_at timestamptz, created_at timestamptz not null default now()
);
create index if not exists referrals_referrer on referrals (referrer);
create table if not exists saved_searches (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references users on delete cascade,
  kind text not null, params jsonb not null, label text not null,
  last_checked timestamptz not null default now(), created_at timestamptz not null default now()
);
create index if not exists saved_searches_user on saved_searches (user_id);

-- The app connects as the table owner. Row level security with no policies denies everyone else,
-- including the public REST API that hosts such as Supabase put in front of the "public" schema.
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' and tableowner = current_user loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Extras: two-step sign-in, reviews, document expiry, featuring requests
alter table users add column if not exists totp_secret text;
alter table users add column if not exists totp_on boolean not null default false;
alter table files add column if not exists expires_on date;
create table if not exists reviews (
  id uuid primary key default gen_random_uuid(),
  reviewer uuid not null references users on delete cascade,
  reviewee uuid not null references users on delete cascade,
  rating int not null check (rating between 1 and 5),
  body text not null,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  unique (reviewer, reviewee), check (reviewer <> reviewee)
);
create index if not exists reviews_reviewee on reviews (reviewee);
alter table reviews enable row level security;

-- Mining equipment and logistics sections: widen the allowed values on databases created earlier
alter table users drop constraint if exists users_account_type_check;
alter table users add constraint users_account_type_check check (account_type in ('mine_owner','mineral_supplier','investor','mineral_buyer','mining_company','equipment_provider'));
alter table listings drop constraint if exists listings_kind_check;
alter table listings add constraint listings_kind_check check (kind in ('mineral','mine','opportunity','equipment','logistics'));
alter table saved_searches drop constraint if exists saved_searches_kind_check;

-- Requests for quotes and news
create table if not exists rfqs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users on delete cascade,
  type text not null check (type in ('mineral','equipment','logistics')),
  category text not null, title text not null, quantity text, country text not null,
  budget text, details text not null,
  status text not null default 'open' check (status in ('open','closed','removed')),
  expires_at timestamptz not null default now() + interval '30 days',
  created_at timestamptz not null default now()
);
create index if not exists rfqs_browse on rfqs (status, type, country);
create table if not exists rfq_replies (rfq_id uuid not null references rfqs on delete cascade, user_id uuid not null references users on delete cascade, created_at timestamptz not null default now(), primary key (rfq_id, user_id));
create table if not exists news (
  id uuid primary key default gen_random_uuid(), slug text not null unique, title text not null, summary text not null, body text not null,
  published boolean not null default false, published_at timestamptz, created_at timestamptz not null default now()
);
alter table rfqs enable row level security; alter table rfq_replies enable row level security; alter table news enable row level security;
