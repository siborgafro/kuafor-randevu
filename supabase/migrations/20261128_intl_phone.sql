-- Yurt dışı telefon desteği. Türkiye cep: 05xxxxxxxxx, yabancı: +ülkekodu (E.164).
-- "+90 5xx" ve "0090 5xx" 05xx biçimine çevrilir. src/time.js içindeki normPhone ile aynı kural.
create or replace function public.norm_phone(p text)
returns text
language sql immutable set search_path = ''
as $$
  select case
    when s.v like '+%' then case when s.d like '90%' then '0' || substr(s.d, 3) else '+' || s.d end
    when s.d like '0090%' then '0' || substr(s.d, 5)
    else s.d
  end
  from (select btrim(coalesce(p, '')) as v, regexp_replace(coalesce(p, ''), '\D', '', 'g') as d) s;
$$;

create or replace function public.book_appointment(
  p_staff text,
  p_services text[],
  p_start timestamptz,
  p_name text,
  p_phone text,
  p_note text default '',
  p_privacy_version text default null
)
returns json
language plpgsql security definer set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_phone text := public.norm_phone(p_phone);
  v_uniq text[] := array(select distinct unnest(coalesce(p_services, '{}')));
  v_cnt int; v_min int; v_price int;
  v_local timestamp; v_wd int; v_smin int; v_emin int;
  v_end timestamptz;
  h public.business_hours%rowtype;
  v_staff text; v_row public.appointments%rowtype;
begin
  if char_length(v_name) < 2 or char_length(v_name) > 80 then raise exception 'invalid_name'; end if;
  if v_phone !~ '^(05[0-9]{9}|\+[1-9][0-9]{7,14})$' then raise exception 'invalid_phone'; end if;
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
                                       customer_name, customer_phone, note, source,
                                       privacy_version, privacy_ack_at)
      values (v_staff, v_uniq, p_start, v_end, v_price, v_name, v_phone,
              left(btrim(coalesce(p_note, '')), 300), 'web',
              left(p_privacy_version, 20), case when p_privacy_version is null then null else now() end)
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

create or replace function public.cancel_appointment(p_code text, p_phone text)
returns json
language plpgsql security definer set search_path = ''
as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_phone text := public.norm_phone(p_phone);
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
