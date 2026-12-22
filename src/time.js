// Salon saati Europe/Istanbul (UTC+3, yaz saati uygulaması yok).
const OFFSET_MS = 3 * 3600e3;
const pad = n => String(n).padStart(2, '0');

export const hhmm = m => pad(Math.floor(m / 60) % 24) + ':' + pad(m % 60);
export const todayKey = () => new Date(Date.now() + OFFSET_MS).toISOString().slice(0, 10);
export const nowMin = () => { const d = new Date(Date.now() + OFFSET_MS); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
export const addDays = (key, n) => { const d = new Date(key + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const dow = key => new Date(key + 'T12:00:00Z').getUTCDay();
export const dateParts = key => { const [y, m, d] = key.split('-').map(Number); return { y, m, d }; };
/** Gün anahtarı + dakika -> ISO zaman (İstanbul) */
export const toISO = (key, min) => {
  const k = min >= 1440 ? addDays(key, Math.floor(min / 1440)) : key;
  return `${k}T${hhmm(min % 1440)}:00+03:00`;
};
export const toMs = (key, min) => Date.parse(toISO(key, min));
/** ISO zaman -> { key, min } (İstanbul) */
export const fromISO = iso => {
  const d = new Date(new Date(iso).getTime() + OFFSET_MS);
  return { key: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes() };
};

export const DAYS = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
export const DAYS_LONG = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
export const MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
export const MONTHS_LONG = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

export function dayText(key, rel) {
  const { m, d } = dateParts(key);
  if (rel) {
    const t = todayKey();
    if (key === t) return 'Bugün';
    if (key === addDays(t, 1)) return 'Yarın';
  }
  return `${d} ${MONTHS_LONG[m - 1]} ${DAYS_LONG[dow(key)]}`;
}

export const tl = n => Number(n).toLocaleString('tr-TR') + ' ₺';
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Telefon: Türkiye cep numarası 05xxxxxxxxx olarak, yabancı numara +ülkekodu ile saklanır.
// "+90 5xx..." ve "0090 5xx..." da 05xx biçimine çevrilir. Veritabanındaki public.norm_phone ile aynı kural.
export const normPhone = v => {
  const s = String(v || '').trim(), d = s.replace(/\D/g, '');
  if (s.startsWith('+')) return d.startsWith('90') ? '0' + d.slice(2) : '+' + d;
  if (d.startsWith('0090')) return '0' + d.slice(4);
  if (/^905\d{9}$/.test(d)) return '0' + d.slice(2); // 90 5xx...
  if (/^5\d{9}$/.test(d)) return '0' + d;            // 5xx...
  return d;
};
export const phoneValid = v => /^(05\d{9}|\+[1-9]\d{7,14})$/.test(normPhone(v));
export const fmtPhone = v => {
  const s = String(v || '').trim();
  if (s.startsWith('+')) return '+' + s.replace(/\D/g, '').slice(0, 15);
  const d = s.replace(/\D/g, '');
  // baştaki parçanın uzunluğu yazılış biçimine göre değişir: 05xx, 5xx, 90 5xx, 0090 5xx
  const sizes = d.startsWith('0090') ? [4, 3, 3, 2, 2] : d.startsWith('90') ? [2, 3, 3, 2, 2] : d.startsWith('5') ? [3, 3, 2, 2] : [4, 3, 2, 2];
  let i = 0;
  return sizes.map(n => d.slice(i, i += n)).filter(Boolean).join(' ');
};
