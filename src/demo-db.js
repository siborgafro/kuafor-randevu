// DENEME SÜRÜMÜ: Supabase yerine geçen, yalnız tarayıcıda çalışan küçük veri katmanı.
// VITE_DEMO=1 iken kullanılır. Site ve panel aynı cihazda aynı örnek veriyi paylaşır;
// hiçbir randevu ya da müşteri bilgisi internete gönderilmez.
// Satıştan sonra VITE_DEMO=0 yapılınca gerçek veritabanı ve şifreli giriş geri gelir.
// Kurallar supabase/migrations içindeki fonksiyonlarla aynıdır.
import { DEMO_SERVICES, DEMO_STAFF, DEMO_HOURS } from './demo.js';
import { todayKey, addDays, dow, toISO, fromISO, normPhone, phoneValid } from './time.js';

const KEY = 'perdah-demo-v1';
const uid = () => 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const newCode = () => 'PR-' + Array.from({ length: 6 }, () => '0123456789ABCDEF'[Math.floor(Math.random() * 16)]).join('');
const ms = v => Date.parse(v);
const overlaps = (a, b) => ms(a.starts_at) < ms(b.ends_at) && ms(a.ends_at) > ms(b.starts_at);
const clash = (rows, r) => r.status !== 'cancelled' && rows.some(x => x.id !== r.id && x.status !== 'cancelled' && x.staff_id === r.staff_id && overlaps(x, r));

// [gün (0 = bugün, iş günü sayılır), başlangıç dk, usta, hizmet, ad, not] · adlar ve numaralar uydurma
const SEED = [
  [-2, 600, 'levent', 'imza', 'Kerem Aydın', ''], [-2, 660, 'cem', 'sakal', 'Tolga Şen', ''], [-2, 900, 'levent', 'perma', 'Emir Koç', ''],
  [-1, 570, 'cem', 'fade', 'Onur Çelik', ''], [-1, 690, 'levent', 'kesim-sakal', 'Barış Yalın', ''], [-1, 960, 'cem', 'kesim', 'Arda Güneş', ''],
  [0, 540, 'levent', 'imza', 'Murat Demir', 'Yanlar kısa kalsın'], [0, 570, 'cem', 'fade', 'Can Yıldız', ''], [0, 660, 'levent', 'kesim-sakal', 'Hakan Er', ''],
  [0, 780, 'cem', 'sakal', 'Serkan Ak', ''], [0, 870, 'levent', 'analiz', 'Deniz Kurt', ''], [0, 960, 'cem', 'kesim', 'Yusuf Tan', ''], [0, 1050, 'levent', 'fade', 'Eren Bulut', ''],
  [1, 600, 'levent', 'perma', 'Kaan Sezer', 'Dalga yumuşak olsun'], [1, 630, 'cem', 'kesim', 'Berk Toprak', ''], [1, 900, 'levent', 'imza', 'İlker Oral', ''],
  [2, 660, 'cem', 'kesim-sakal', 'Ozan Işık', ''], [2, 840, 'levent', 'ozon', 'Volkan Acar', ''],
];
function workday(n) { // n iş günü ileri/geri; Pazar atlanır
  let k = todayKey(); const step = n < 0 ? -1 : 1;
  while (dow(k) === 0) k = addDays(k, 1);
  for (let i = Math.abs(n); i > 0;) { k = addDays(k, step); if (dow(k) !== 0) i--; }
  return k;
}
function seedAppts(services) {
  return SEED.map(([d, start, staff_id, sid, customer_name, note], i) => {
    const s = services.find(x => x.id === sid) || DEMO_SERVICES.find(x => x.id === sid), key = workday(d);
    const ends_at = toISO(key, start + s.minutes);
    return { id: 'ornek-' + i, code: newCode(), staff_id, service_ids: [sid], starts_at: toISO(key, start), ends_at, price: s.price, customer_name,
      customer_phone: '050000000' + String(10 + i), note, status: ms(ends_at) > Date.now() ? 'confirmed' : i === 4 ? 'no_show' : 'done', source: i % 3 ? 'web' : 'admin', sample: true };
  });
}
function seedOff() {
  const k = workday(1);
  return [{ id: 'ornek-izin', staff_id: 'cem', starts_at: toISO(k, 780), ends_at: toISO(k, 900), reason: 'Örnek izin', sample: true }];
}
const fresh = () => ({
  day: todayKey(),
  services: DEMO_SERVICES.map((s, i) => ({ featured: false, ...s, sort: i + 1, active: true })),
  staff: DEMO_STAFF.map((s, i) => ({ years: 0, photo: null, ...s, sort: i + 1, active: true })),
  business_hours: DEMO_HOURS.map(h => ({ ...h })),
  appointments: seedAppts(DEMO_SERVICES), time_off: seedOff(),
});

let mem = null; // depolama kapalıysa sekme açık kaldıkça çalışsın
function save(db) { mem = db; try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* depolama kapalı */ } }
function load() {
  let db = mem;
  try { db = JSON.parse(localStorage.getItem(KEY) || 'null') || mem; } catch (e) { /* bozuk ya da kapalı */ }
  if (!db) { db = fresh(); save(db); }
  if (db.day !== todayKey()) { // örnek randevular her gün bugüne taşınır, elle eklenenler kalır
    const own = db.appointments.filter(a => !a.sample);
    db.appointments = own.concat(seedAppts(db.services).filter(a => !clash(own, a)));
    db.time_off = db.time_off.filter(o => !o.sample).concat(seedOff());
    db.day = todayKey(); save(db);
  }
  return db;
}
export function resetDemo() { save(fresh()); }

// ---------- supabase-js'in bu projede kullanılan kısmı ----------
const val = (r, c) => c.endsWith('_at') && r[c] ? ms(r[c]) : r[c];
const arg = (c, v) => c.endsWith('_at') && v ? ms(v) : v;
class Query {
  constructor(table) { this.t = table; this.f = []; this.op = 'select'; }
  select(_cols, opt) { this.opt = opt; return this; }
  insert(row) { this.op = 'insert'; this.row = row; return this; }
  update(row) { this.op = 'update'; this.row = row; return this; }
  delete() { this.op = 'delete'; return this; }
  eq(c, v) { this.f.push(r => r[c] === v); return this; }
  neq(c, v) { this.f.push(r => r[c] !== v); return this; }
  gt(c, v) { this.f.push(r => val(r, c) > arg(c, v)); return this; }
  gte(c, v) { this.f.push(r => val(r, c) >= arg(c, v)); return this; }
  lt(c, v) { this.f.push(r => val(r, c) < arg(c, v)); return this; }
  or(expr) { // yalnız "a.is.null,b.eq.x" biçimi
    const parts = expr.split(',').map(p => { const [c, op, ...v] = p.split('.'); return op === 'is' ? r => r[c] == null : r => r[c] === v.join('.'); });
    this.f.push(r => parts.some(p => p(r))); return this;
  }
  order(c, o) { this.o = [c, o?.ascending === false ? -1 : 1]; return this; }
  limit(n) { this.n = n; return this; }
  run() {
    const db = load(), rows = db[this.t], hit = r => this.f.every(f => f(r));
    if (this.op === 'insert') {
      const appt = this.t === 'appointments';
      const row = { id: uid(), ...(appt ? { code: newCode(), status: 'confirmed', source: 'web', note: '' } : {}), ...this.row };
      if (rows.some(r => r.id === row.id)) return { data: null, error: { code: '23505', message: 'duplicate' } };
      if (appt && clash(rows, row)) return { data: null, error: { code: '23P01', message: 'overlap' } };
      rows.push(row); save(db); return { data: null, error: null };
    }
    if (this.op === 'update') {
      const next = rows.map(r => hit(r) ? { ...r, ...this.row, ...(this.t === 'appointments' ? { sample: false } : {}) } : r);
      if (this.t === 'appointments' && next.some(r => hit(r) && clash(next, r))) return { data: null, error: { code: '23P01', message: 'overlap' } };
      db[this.t] = next; save(db); return { data: null, error: null };
    }
    if (this.op === 'delete') { db[this.t] = rows.filter(r => !hit(r)); save(db); return { data: null, error: null }; }
    let out = rows.filter(hit);
    if (this.o) { const [c, d] = this.o; out.sort((a, b) => (val(a, c) - val(b, c)) * d); }
    const count = out.length;
    if (this.n) out = out.slice(0, this.n);
    return { data: this.opt?.head ? null : out, count, error: null };
  }
  then(ok, bad) { return Promise.resolve().then(() => this.run()).then(ok, bad); }
}

const fail = m => { throw new Error(m); };
const RPC = {
  is_admin: () => true,
  get_busy({ p_from, p_to }) {
    const db = load(), a = ms(toISO(p_from, 0)), z = ms(toISO(addDays(p_to, 1), 0));
    return db.appointments.filter(x => x.status !== 'cancelled').concat(db.time_off)
      .filter(x => ms(x.starts_at) < z && ms(x.ends_at) > a)
      .map(({ staff_id, starts_at, ends_at }) => ({ staff_id, starts_at, ends_at }));
  },
  book_appointment({ p_staff, p_services, p_start, p_name, p_phone, p_note }) {
    const db = load(), name = String(p_name || '').trim(), phone = normPhone(p_phone), ids = [...new Set(p_services || [])];
    if (name.length < 2 || name.length > 80) fail('invalid_name');
    if (!phoneValid(phone)) fail('invalid_phone');
    const sv = db.services.filter(s => ids.includes(s.id) && s.active);
    if (!ids.length || ids.length > 6 || sv.length !== ids.length) fail('invalid_services');
    const pool = db.staff.filter(s => s.active && (p_staff === 'any' || s.id === p_staff)).sort((a, b) => a.sort - b.sort);
    if (!pool.length) fail('invalid_staff');
    const start = ms(p_start), min = sv.reduce((t, s) => t + s.minutes, 0), at = fromISO(p_start);
    if (start < Date.now() + 10 * 6e4) fail('past');
    if (start > Date.now() + 31 * 864e5) fail('too_far');
    if (at.min % 15) fail('invalid_time');
    const h = db.business_hours.find(x => x.weekday === dow(at.key)), end = at.min + min;
    if (!h || h.closed || at.min < h.open_min || end > h.close_min) fail('closed');
    if (h.break_start != null && at.min < h.break_end && end > h.break_start) fail('break');
    if (db.appointments.filter(a => a.customer_phone === phone && a.status === 'confirmed' && ms(a.starts_at) > Date.now()).length >= 3) fail('too_many');
    const slot = { starts_at: toISO(at.key, at.min), ends_at: toISO(at.key, end) };
    const who = pool.find(s => !db.time_off.some(o => (o.staff_id === s.id || o.staff_id == null) && overlaps(o, slot)) && !clash(db.appointments, { ...slot, staff_id: s.id }));
    if (!who) fail('slot_taken');
    const row = { id: uid(), code: newCode(), staff_id: who.id, service_ids: ids, ...slot, price: sv.reduce((t, s) => t + s.price, 0), customer_name: name, customer_phone: phone, note: String(p_note || '').trim().slice(0, 300), status: 'confirmed', source: 'web' };
    db.appointments.push(row); save(db);
    return { code: row.code, staff_id: row.staff_id, starts_at: row.starts_at, ends_at: row.ends_at, price: row.price };
  },
  cancel_appointment({ p_code, p_phone }) {
    const db = load(), code = String(p_code || '').trim().toUpperCase(), phone = normPhone(p_phone);
    const a = db.appointments.find(x => x.code === code && x.customer_phone === phone && x.status === 'confirmed' && ms(x.starts_at) > Date.now());
    if (!a) fail('not_found');
    if (ms(a.starts_at) < Date.now() + 2 * 36e5) fail('too_late');
    a.status = 'cancelled'; a.sample = false; save(db);
    return { code: a.code, starts_at: a.starts_at };
  },
};

export const demoClient = {
  from: t => new Query(t),
  rpc: async (n, a) => { try { return { data: RPC[n](a || {}), error: null }; } catch (e) { return { data: null, error: { message: e.message } }; } },
  auth: {
    getSession: async () => ({ data: { session: { user: { email: 'deneme' } } } }),
    signOut: async () => ({ error: null }),
    onAuthStateChange: () => {},
  },
};
