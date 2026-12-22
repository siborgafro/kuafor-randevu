-- Kervan Berber Evi: ilk şema
-- Saatler Europe/Istanbul'a göre yorumlanır. Randevular timestamptz olarak tutulur.

create extension if not exists btree_gist with schema extensions;

-- ---------- tablolar ----------
create table public.services (
  id text primary key,
  name text not null,
  description text not null default '',
  minutes int not null check (minutes > 0 and minutes % 15 = 0),
  price int not null check (price >= 0),
  featured boolean not null default false,
  sort int not null default 0,
  active boolean not null default true
);

create table public.staff (
  id text primary key,
  name text not null,
  role text not null default 'Usta',
  bio text not null default '',
  tags text[] not null default '{}',
  years int not null default 0,
  sort int not null default 0,
  active boolean not null default true
);

-- weekday: 0 = Pazar ... 6 = Cumartesi. Dakika cinsinden (480 = 08:00, 1440 = 24:00)
create table public.business_hours (
  weekday int primary key check (weekday between 0 and 6),
  closed boolean not null default false,
  open_min int not null default 480 check (open_min between 0 and 1440),
  close_min int not null default 1440 check (close_min between 0 and 1440),
  break_start int check (break_start between 0 and 1440),
  break_end int check (break_end between 0 and 1440),
  check (open_min < close_min),
  check ((break_start is null) = (break_end is null)),
  check (break_start is null or break_start < break_end)
);

-- staff_id boşsa tüm salon kapalı demektir
create table public.time_off (
  id uuid primary key default gen_random_uuid(),
  staff_id text references public.staff(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text not null default '',
  created_at timestamptz not null default now(),
  check (starts_at < ends_at)
);
create index time_off_range_idx on public.time_off (starts_at, ends_at);
create index time_off_staff_idx on public.time_off (staff_id);

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default ('KRV-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))),
  staff_id text not null references public.staff(id),
  service_ids text[] not null check (cardinality(service_ids) > 0),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  price int not null default 0,
  customer_name text not null check (char_length(customer_name) between 2 and 80),
  customer_phone text not null,
  note text not null default '' check (char_length(note) <= 300),
  status text not null default 'confirmed' check (status in ('confirmed', 'done', 'no_show', 'cancelled')),
  source text not null default 'web' check (source in ('web', 'admin')),
  created_at timestamptz not null default now(),
  check (starts_at < ends_at),
  -- aynı ustaya çakışan iki randevu yazılamaz
  constraint appointments_no_overlap exclude using gist (
    staff_id with =,
    tstzrange(starts_at, ends_at) with &&
  ) where (status <> 'cancelled')
);
create index appointments_starts_idx on public.appointments (starts_at);
create index appointments_phone_idx on public.appointments (customer_phone);

create table public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- ---------- yetki ----------
create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.admins where user_id = (select auth.uid()));
$$;

alter table public.services enable row level security;
alter table public.staff enable row level security;
alter table public.business_hours enable row level security;
alter table public.time_off enable row level security;
alter table public.appointments enable row level security;
alter table public.admins enable row level security;

-- herkes: aktif hizmet/usta ve saatleri okuyabilir
create policy "services_read" on public.services for select to anon, authenticated
  using (active or (select public.is_admin()));
create policy "staff_read" on public.staff for select to anon, authenticated
  using (active or (select public.is_admin()));
create policy "hours_read" on public.business_hours for select to anon, authenticated
  using (true);

-- yönetici: tüm tablolarda yazma
create policy "services_admin_ins" on public.services for insert to authenticated with check ((select public.is_admin()));
create policy "services_admin_upd" on public.services for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "services_admin_del" on public.services for delete to authenticated using ((select public.is_admin()));
create policy "staff_admin_ins" on public.staff for insert to authenticated with check ((select public.is_admin()));
create policy "staff_admin_upd" on public.staff for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "staff_admin_del" on public.staff for delete to authenticated using ((select public.is_admin()));
create policy "hours_admin_upd" on public.business_hours for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- izinler ve randevular yalnızca yöneticiye açık (müşteriler doluluğu get_busy ile görür)
create policy "time_off_admin" on public.time_off for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "appointments_admin" on public.appointments for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admins_self" on public.admins for select to authenticated
  using (user_id = (select auth.uid()));

grant select on public.services, public.staff, public.business_hours to anon, authenticated;
grant insert, update, delete on public.services, public.staff to authenticated;
grant update on public.business_hours to authenticated;
grant select, insert, update, delete on public.time_off, public.appointments to authenticated;
grant select on public.admins to authenticated;

-- ---------- müşteri fonksiyonları ----------

-- Doluluk: kişisel bilgi içermeden dolu aralıkları döndürür (en fazla 31 gün)
create or replace function public.get_busy(p_from date, p_to date)
returns table (staff_id text, starts_at timestamptz, ends_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select a.staff_id, a.starts_at, a.ends_at
    from public.appointments a
   where p_to >= p_from and p_to - p_from <= 31
     and a.status <> 'cancelled'
     and a.starts_at < ((p_to + 1)::timestamp at time zone 'Europe/Istanbul')
     and a.ends_at > (p_from::timestamp at time zone 'Europe/Istanbul')
  union all
  select t.staff_id, t.starts_at, t.ends_at
    from public.time_off t
   where p_to >= p_from and p_to - p_from <= 31
     and t.starts_at < ((p_to + 1)::timestamp at time zone 'Europe/Istanbul')
     and t.ends_at > (p_from::timestamp at time zone 'Europe/Istanbul');
$$;

-- Randevu al. p_staff = 'any' ise o saatte boş olan ilk usta atanır.
-- Hata kodları: invalid_name, invalid_phone, invalid_services, invalid_staff, invalid_time,
-- past, too_far, closed, break, too_many, slot_taken
create or replace function public.book_appointment(
  p_staff text,
  p_services text[],
  p_start timestamptz,
  p_name text,
  p_phone text,
  p_note text default ''
)
returns json
language plpgsql security definer set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_uniq text[] := array(select distinct unnest(coalesce(p_services, '{}')));
  v_cnt int; v_min int; v_price int;
  v_local timestamp; v_wd int; v_smin int; v_emin int;
  v_end timestamptz;
  h public.business_hours%rowtype;
  v_staff text; v_row public.appointments%rowtype;
begin
  if char_length(v_name) < 2 or char_length(v_name) > 80 then raise exception 'invalid_name'; end if;
  if v_phone !~ '^05[0-9]{9}$' then raise exception 'invalid_phone'; end if;
  if cardinality(v_uniq) = 0 or cardinality(v_uniq) > 6 then raise exception 'invalid_services'; end if;

  select count(*), coalesce(sum(minutes), 0), coalesce(sum(price), 0)
    into v_cnt, v_min, v_price
    from public.services where id = any(v_uniq) and active;
  if v_cnt <> cardinality(v_uniq) then raise exception 'invalid_services'; end if;

  if p_staff is null or (p_staff <> 'any' and not exists (select 1 from public.staff where id = p_staff and active)) then
    raise exception 'invalid_staff';
  end if;

  if p_start < now() + interval '10 minutes' then raise exception 'past'; end if;
  if p_start > now() + interval '31 days' then raise exception 'too_far'; end if;

  v_local := p_start at time zone 'Europe/Istanbul';
  if extract(second from v_local) <> 0 or extract(minute from v_local)::int % 15 <> 0 then
    raise exception 'invalid_time';
  end if;
  v_wd := extract(dow from v_local)::int;
  v_smin := extract(hour from v_local)::int * 60 + extract(minute from v_local)::int;
  v_emin := v_smin + v_min;

  select * into h from public.business_hours where weekday = v_wd;
  if not found or h.closed or v_smin < h.open_min or v_emin > h.close_min then raise exception 'closed'; end if;
  if h.break_start is not null and v_smin < h.break_end and v_emin > h.break_start then raise exception 'break'; end if;

  if (select count(*) from public.appointments
       where customer_phone = v_phone and status = 'confirmed' and starts_at > now()) >= 3 then
    raise exception 'too_many';
  end if;

  v_end := p_start + make_interval(mins => v_min);

  for v_staff in
    select s.id from public.staff s
     where s.active and (p_staff = 'any' or s.id = p_staff)
       and not exists (
         select 1 from public.time_off t
          where (t.staff_id = s.id or t.staff_id is null)
            and t.starts_at < v_end and t.ends_at > p_start)
     order by s.sort, s.id
  loop
    begin
      insert into public.appointments (staff_id, service_ids, starts_at, ends_at, price,
                                       customer_name, customer_phone, note, source)
      values (v_staff, v_uniq, p_start, v_end, v_price, v_name, v_phone,
              left(btrim(coalesce(p_note, '')), 300), 'web')
      returning * into v_row;
      return json_build_object('code', v_row.code, 'staff_id', v_row.staff_id,
                               'starts_at', v_row.starts_at, 'ends_at', v_row.ends_at, 'price', v_row.price);
    exception when exclusion_violation then
      -- bu usta dolu, sıradakini dene
      null;
    end;
  end loop;

  raise exception 'slot_taken';
end;
$$;

-- Müşteri iptali: kod + telefon. Randevudan en geç 2 saat önce.
create or replace function public.cancel_appointment(p_code text, p_phone text)
returns json
language plpgsql security definer set search_path = ''
as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_row public.appointments%rowtype;
begin
  select * into v_row from public.appointments
   where code = v_code and customer_phone = v_phone and status = 'confirmed' and starts_at > now();
  if not found then raise exception 'not_found'; end if;
  if v_row.starts_at < now() + interval '2 hours' then raise exception 'too_late'; end if;
  update public.appointments set status = 'cancelled' where id = v_row.id;
  return json_build_object('code', v_row.code, 'starts_at', v_row.starts_at);
end;
$$;

revoke all on function public.get_busy(date, date) from public;
revoke all on function public.book_appointment(text, text[], timestamptz, text, text, text) from public;
revoke all on function public.cancel_appointment(text, text) from public;
revoke all on function public.is_admin() from public;
grant execute on function public.get_busy(date, date) to anon, authenticated;
grant execute on function public.book_appointment(text, text[], timestamptz, text, text, text) to anon, authenticated;
grant execute on function public.cancel_appointment(text, text) to anon, authenticated;
grant execute on function public.is_admin() to anon, authenticated;

-- ---------- başlangıç verisi (örnek; panelden değiştirilebilir) ----------
insert into public.services (id, name, description, minutes, price, featured, sort) values
  ('kesim',  'Saç Kesimi',     'Yıkama, kesim ve şekillendirme',            45,  500, false, 1),
  ('fade',   'Skin Fade',      'Sıfırdan geçişli kesim, ustura ile kontur', 60,  600, false, 2),
  ('sakal',  'Sakal Tasarımı', 'Şekillendirme, sıcak havlu, sakal yağı',    30,  350, false, 3),
  ('ustura', 'Ustura Tıraşı',  'Sıcak havlu ve köpükle klasik tıraş',       30,  400, false, 4),
  ('cilt',   'Cilt Bakımı',    'Buhar, kömür maske, nemlendirme',           30,  450, false, 5),
  ('cocuk',  'Çocuk Kesimi',   '12 yaş altı',                               30,  350, false, 6),
  ('kas',    'Kaş ve Kulak',   'Ağda ve iple düzenleme',                    15,  150, false, 7),
  ('damat',  'Damat Paketi',   'Kesim, tıraş, cilt bakımı, fön ve ikram',   150, 3000, true, 8);

insert into public.staff (id, name, role, bio, tags, years, sort) values
  ('emre',  'Emre Aksoy',    'Kurucu usta', 'Klasik kesimler ve ustura tıraşında 16 yıl.', '{"Klasik kesim","Ustura","Damat"}', 16, 1),
  ('burak', 'Burak Demirel', 'Usta',        'Geçişli ve dokulu modern kesimler.',          '{"Skin fade","Taper","Doku"}',     9,  2),
  ('kaan',  'Kaan Yıldız',   'Usta',        'Sakal tasarımı ve cilt bakımı.',              '{"Sakal","Cilt bakımı","Çocuk"}',  6,  3);

insert into public.business_hours (weekday, closed, open_min, close_min, break_start, break_end) values
  (0, true,  480, 1440, null, null),
  (1, false, 480, 1440, 780, 825),
  (2, false, 480, 1440, 780, 825),
  (3, false, 480, 1440, 780, 825),
  (4, false, 480, 1440, 780, 825),
  (5, false, 480, 1440, 780, 825),
  (6, false, 480, 1440, 780, 825);
