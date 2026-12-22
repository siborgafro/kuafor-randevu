-- Yeni hizmet, usta ve saatlere geçiş (taslak v2, 2026-12-22).
-- 2026-12-22 uygulandı (Afro onayı, deneme amaçlı).
-- Uygulanan sürümdeki kişi adları bu kopyada örnek adlarla değiştirildi.
-- Eski kayıtlar silinmez, pasifleştirilir (eski randevular bozulmasın).
-- Fiyatlar ÖRNEKTİR; gerçek fiyatlar gelince güncellenmeli.

alter table public.staff add column if not exists photo text;

update public.services set active = false;
update public.staff set active = false;

insert into public.services (id, name, description, minutes, price, featured, sort, active) values
  ('imza', 'İmza kesim', 'Kafa yapısına ve saç çıkışına göre planlanır', 60, 900, true, 1, true),
  ('kesim', 'Saç kesimi', 'Yıkama, kesim ve şekillendirme', 45, 600, false, 2, true),
  ('fade', 'Taper / skin fade', 'Ense ve yanlarda geçişli kesim', 45, 700, false, 3, true),
  ('sakal', 'Sakal tasarımı', 'Kontur, ustura ve bakım yağı', 30, 350, false, 4, true),
  ('kesim-sakal', 'Saç + sakal', 'Kesim ve sakal tasarımı tek randevuda', 75, 850, false, 5, true),
  ('perma', 'Saç perması', 'Dalgalı ve dokulu görünüm için kalıcı dalga', 120, 1800, false, 6, true),
  ('analiz', 'Saç analizi', 'Baş derisi ve saç yapısı incelemesi, bakım önerisi', 30, 500, false, 7, true),
  ('ozon', 'Ozon terapi', 'Baş derisi için ozon bakımı', 45, 750, false, 8, true)
on conflict (id) do update set name = excluded.name, description = excluded.description, minutes = excluded.minutes,
  price = excluded.price, featured = excluded.featured, sort = excluded.sort, active = true;

insert into public.staff (id, name, role, bio, tags, years, sort, active, photo) values
  ('levent', 'Levent Yaman', 'Kurucu · İmza kesim', 'Kesimi kafa yapısına ve saçın çıkış yönüne göre planlar.', '{İmza kesim,Fade,Perma}', 0, 1, true, 'img/usta.webp'),
  ('cem', 'Cem', 'Usta', 'Kesim, fade ve sakal tasarımı.', '{Fade,Sakal}', 0, 2, true, null)
on conflict (id) do update set name = excluded.name, role = excluded.role, bio = excluded.bio, tags = excluded.tags,
  sort = excluded.sort, active = true, photo = excluded.photo;

-- 08:00–20:00, Pazar kapalı (Afro: "şimdilik"; Google'da kapanış 21:00 görünüyor).
update public.business_hours set closed = (weekday = 0), open_min = 480, close_min = 1200, break_start = null, break_end = null;

alter table public.appointments alter column code
  set default ('PR-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)));
