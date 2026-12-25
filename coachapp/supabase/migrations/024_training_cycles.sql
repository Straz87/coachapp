-- Programmazione generale del trainer. Resta separata dai programmi
-- individuali a durata fissa e dagli allenamenti assegnati agli atleti.
begin;

create table if not exists public.training_cycles (
  id uuid primary key default gen_random_uuid(),
  trainer_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  subtitle text not null default '',
  start_date date not null,
  week_count integer not null default 4 check (week_count between 1 and 52),
  goals jsonb not null default '[]'::jsonb,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.training_sessions (
  id uuid primary key default gen_random_uuid(),
  cycle_id uuid not null references public.training_cycles(id) on delete cascade,
  trainer_id uuid not null references public.profiles(id) on delete cascade,
  session_date date not null,
  week_number integer not null check (week_number between 1 and 52),
  domain text not null default '',
  title text not null,
  duration text not null default '',
  notes text not null default '',
  sections jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists training_cycles_trainer_idx
  on public.training_cycles (trainer_id, created_at desc);
create index if not exists training_sessions_cycle_date_idx
  on public.training_sessions (cycle_id, session_date);

alter table public.training_cycles enable row level security;
alter table public.training_sessions enable row level security;

drop policy if exists training_cycles_trainer_all on public.training_cycles;
create policy training_cycles_trainer_all on public.training_cycles
  for all using (trainer_id = auth.uid())
  with check (trainer_id = auth.uid());

drop policy if exists training_sessions_trainer_all on public.training_sessions;
create policy training_sessions_trainer_all on public.training_sessions
  for all
  using (
    trainer_id = auth.uid()
    and exists (
      select 1 from public.training_cycles c
      where c.id = cycle_id and c.trainer_id = auth.uid()
    )
  )
  with check (
    trainer_id = auth.uid()
    and exists (
      select 1 from public.training_cycles c
      where c.id = cycle_id and c.trainer_id = auth.uid()
    )
  );

commit;
