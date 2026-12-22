# Online randevulu kuaför sitesi

- Yayın: https://siborgafro.github.io/kuafor-randevu/ (GitHub Actions ile derlenir)
- Basit sürüm (WhatsApp randevu): https://github.com/siborgafro/kuafor-sitesi
- Deneme sürümü (şu anki yayın): `VITE_DEMO` 0 değilken site ve panel örnek veriyle yalnız tarayıcıda çalışır, panel şifresizdir, Supabase'e bağlanılmaz.
- Gerçek sürüm: `.github/workflows/pages.yml` ve `.env.local` içinde `VITE_DEMO` değerini `0` yapın; veritabanı ve şifreli giriş geri gelir.
- Perdah uydurma bir markadır; fiyatlar örnektir, görseller yapay zekâyla üretilmiştir.


Bir kuaför salonu için web sitesi, online randevu sistemi ve yönetim paneli.

- **Site:** `index.html` + `src/site.js`. Hizmetler, ustalar ve boş saatler Supabase'den gelir.
- **Yönetim paneli:** `admin.html` + `src/admin.js` (adres: `/admin.html`).
- **Veritabanı:** Supabase (Frankfurt). Şema: `supabase/migrations/`.

## Geliştirme

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # dist/ klasörüne üretim çıktısı
```

## Nasıl çalışır

- Müşteri randevuyu `book_appointment` fonksiyonuyla alır. Fonksiyon çalışma saatlerini, molayı,
  izinleri ve çakışmaları veritabanında kontrol eder. Aynı ustaya çakışan iki randevu yazılamaz.
- Müşteri boş saatleri `get_busy` ile görür; bu fonksiyon kişisel bilgi döndürmez.
- Müşteri, randevu kodu ve telefon numarasıyla 2 saat öncesine kadar iptal edebilir (`cancel_appointment`).
- Randevu listesi ve düzenleme yalnızca `admins` tablosundaki hesaplara açıktır.

## Yönetici ekleme

1. Supabase panelinde **Authentication → Users → Add user** ile e-posta ve şifre belirleyin.
2. SQL Editor'de:
   ```sql
   insert into public.admins (user_id)
   select id from auth.users where email = 'ornek@eposta.com';
   ```

Saatler Europe/Istanbul (UTC+3) saatine göre hesaplanır.
