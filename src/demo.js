// DENEME VERİSİ: VITE_DEMO=1 iken site ve panel bu hizmet/usta/saatlerle başlar (bkz. demo-db.js).
// Fiyatlar örnektir (Afro, 2026-12-22: gerçek fiyat yok). Yayından önce değiştirilecek.
export const DEMO_SERVICES = [
  { id: 'imza', name: 'İmza kesim', description: 'Kafa yapısına ve saç çıkışına göre planlanır', minutes: 60, price: 900, featured: true },
  { id: 'kesim', name: 'Saç kesimi', description: 'Yıkama, kesim ve şekillendirme', minutes: 45, price: 600 },
  { id: 'fade', name: 'Taper / skin fade', description: 'Ense ve yanlarda geçişli kesim', minutes: 45, price: 700 },
  { id: 'sakal', name: 'Sakal tasarımı', description: 'Kontur, ustura ve bakım yağı', minutes: 30, price: 350 },
  { id: 'kesim-sakal', name: 'Saç + sakal', description: 'Kesim ve sakal tasarımı tek randevuda', minutes: 75, price: 850 },
  { id: 'perma', name: 'Saç perması', description: 'Dalgalı ve dokulu görünüm için kalıcı dalga', minutes: 120, price: 1800 },
  { id: 'analiz', name: 'Saç analizi', description: 'Baş derisi ve saç yapısı incelemesi, bakım önerisi', minutes: 30, price: 500 },
  { id: 'ozon', name: 'Ozon terapi', description: 'Baş derisi için ozon bakımı', minutes: 45, price: 750 },
];
export const DEMO_STAFF = [
  { id: 'levent', name: 'Levent Yaman', role: 'Kurucu · İmza kesim', bio: 'Kesimi kafa yapısına ve saçın çıkış yönüne göre planlar.', tags: ['İmza kesim', 'Fade', 'Perma'], photo: 'img/usta.webp' }, // yapay zekâyla üretilmiş görsel
  { id: 'cem', name: 'Cem', role: 'Usta', bio: 'Kesim, fade ve sakal tasarımı.', tags: ['Fade', 'Sakal'] },
];
// 0 = Pazar. 08:00–20:00, Pazar kapalı (Afro, 2026-12-22: "şimdilik").
export const DEMO_HOURS = [0, 1, 2, 3, 4, 5, 6].map(d => ({ weekday: d, closed: d === 0, open_min: 480, close_min: 1200, break_start: null, break_end: null }));
