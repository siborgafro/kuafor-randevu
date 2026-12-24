import './fonts-site.js';
import './booking.css';
import { sb, DEMO } from './supabase.js';
import { initConsent } from './consent.js';
import {
  hhmm, todayKey, nowMin, addDays, dow, dateParts, toISO, toMs, fromISO,
  DAYS, DAYS_LONG, MONTHS, dayText, tl, esc, fmtPhone, normPhone, phoneValid,
} from './time.js';

const $ = s => document.querySelector(s);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const STEPS = ['Hizmet', 'Usta', 'Zaman', 'Bilgiler'];
const SLOT_STEP = 30;      // başlangıç saatleri arası (dk)
const LEAD_MIN = 30;       // bugünkü randevular için en az bu kadar sonrası
const RANGE_DAYS = 14;     // takvimde gösterilen gün sayısı
const PRIVACY_VERSION = '2026-12-24'; // kvkk.html sürümü; metin değişince güncelleyin

let SERVICES = [], STAFF = [], HOURS = {};
let BUSY = [];             // { staff_id|null, s(ms), e(ms) }
let busyLoadedAt = 0;

// ---------- yardımcılar ----------
let tt;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), 3200); }
const staffName = id => id === 'any' ? 'Fark etmez' : id ? (STAFF.find(p => p.id === id)?.name ?? '—') : '—';

const ERRORS = {
  invalid_name: 'Lütfen adınızı ve soyadınızı yazın.',
  invalid_phone: 'Geçerli bir cep telefonu yazın: 05xx xxx xx xx ya da yurt dışı numaralar için +ülke kodu.',
  invalid_services: 'Seçtiğiniz hizmetlerden biri artık sunulmuyor. Lütfen yeniden seçin.',
  invalid_staff: 'Seçtiğiniz usta şu an randevu almıyor.',
  invalid_time: 'Geçersiz saat seçildi.',
  past: 'Bu saat geçti, lütfen daha ileri bir saat seçin.',
  too_far: 'En fazla 30 gün sonrası için randevu alınabilir.',
  closed: 'Salon bu saatte kapalı.',
  break: 'Bu saat öğle arasına denk geliyor.',
  too_many: 'Bu numarayla zaten 3 aktif randevu var. Yeni randevu için birini iptal edin ya da salonu arayın.',
  slot_taken: 'Bu saat az önce doldu, lütfen başka bir saat seçin.',
  not_found: 'Bu kod ve numarayla aktif bir randevu bulunamadı.',
  too_late: 'Randevuya 2 saatten az kaldığı için çevrim içi iptal edilemiyor. Lütfen salonu arayın.',
};
const errText = e => { const m = String(e?.message || ''); const k = Object.keys(ERRORS).find(k => m.includes(k)); return k ? ERRORS[k] : 'Bağlantı sorunu oluştu. Lütfen tekrar deneyin.'; };

// ---------- veri ----------
async function loadCatalog() {
  const [s, p, h] = await Promise.all([
    sb.from('services').select('*').eq('active', true).order('sort'),
    sb.from('staff').select('*').eq('active', true).order('sort'),
    sb.from('business_hours').select('*'),
  ]);
  if (s.error || p.error || h.error) throw s.error || p.error || h.error;
  SERVICES = s.data; STAFF = p.data;
  HOURS = Object.fromEntries(h.data.map(r => [r.weekday, r]));
}

async function loadBusy(force) {
  if (!force && Date.now() - busyLoadedAt < 30e3) return;
  const from = todayKey(), to = addDays(from, RANGE_DAYS);
  const { data, error } = await sb.rpc('get_busy', { p_from: from, p_to: to });
  if (error) throw error;
  BUSY = data.map(r => ({ staff_id: r.staff_id, s: Date.parse(r.starts_at), e: Date.parse(r.ends_at) }));
  busyLoadedAt = Date.now();
}

// ---------- uygunluk ----------
const hoursFor = key => HOURS[dow(key)];
const isClosed = key => { const h = hoursFor(key); return !h || h.closed; };

function fitsHours(key, start, len) {
  const h = hoursFor(key);
  if (!h || h.closed) return false;
  const end = start + len;
  if (start < h.open_min || end > h.close_min) return false;
  if (h.break_start != null && start < h.break_end && end > h.break_start) return false;
  return true;
}
function freeFor(staffId, key, start, len) {
  const s = toMs(key, start), e = toMs(key, start + len);
  return !BUSY.some(b => (b.staff_id === staffId || b.staff_id === null) && b.s < e && b.e > s);
}
const staffPool = sel => sel === 'any' || !sel ? STAFF.map(p => p.id) : [sel];
function freeStaff(key, start, len, sel) {
  if (!fitsHours(key, start, len)) return undefined;
  return staffPool(sel).find(id => freeFor(id, key, start, len));
}
function cutoff(key) {
  if (key !== todayKey()) return 0;
  return Math.ceil((nowMin() + LEAD_MIN) / SLOT_STEP) * SLOT_STEP;
}
function dayKeys() { const t = todayKey(); return Array.from({ length: RANGE_DAYS }, (_, i) => addDays(t, i)); }
function slotStarts(key) {
  const h = hoursFor(key); if (!h || h.closed) return [];
  const out = []; for (let m = h.open_min; m < h.close_min; m += SLOT_STEP) out.push(m); return out;
}

// ---------- durum ----------
const blank = () => ({ step: 0, services: new Set(), staff: null, date: null, datePicked: false, start: null, name: '', phone: '', note: '', ack: false, done: null, sending: false });
const S = blank();
const svcList = () => [...S.services].map(id => SERVICES.find(s => s.id === id)).filter(Boolean);
const totalMin = () => svcList().reduce((t, s) => t + s.minutes, 0);
const totalPrice = () => svcList().reduce((t, s) => t + s.price, 0);
const phoneOk = () => phoneValid(S.phone);
const valid = [() => S.services.size > 0, () => !!S.staff, () => S.date !== null && S.start !== null, () => S.name.trim().length >= 2 && phoneOk() && S.ack];

/** Seçili süre ve usta için boş başlangıç saati olan ilk gün (yoksa undefined). */
const hasFree = key => { const cut = cutoff(key), len = totalMin(); return slotStarts(key).some(m => m >= cut && !!freeStaff(key, m, len, S.staff)); };
function defaultDate(ds) {
  if (S.datePicked && ds.includes(S.date)) return S.date;
  return ds.find(hasFree) ?? ds.find(k => !isClosed(k)) ?? ds[0];
}

// ---------- sabit bölümler ----------
function renderStatic() {
  $('#menu').innerHTML = SERVICES.map(s => `<li class="svc${s.featured ? ' feat' : ''}"><div class="svc-row"><h3>${esc(s.name)}</h3><span class="leader" aria-hidden="true"></span><span class="price">${tl(s.price)}</span></div><p>${esc(s.description)} <span class="dur">· ${s.minutes} dk</span></p></li>`).join('');
  $('#team').innerHTML = STAFF.map((p, i) => `<article class="barber${i === 0 ? ' lead' : ''}">${p.photo ? `<figure class="b-media"><img class="b-photo" src="${esc(p.photo)}" alt="${esc(p.name)}, salonda" width="896" height="1120" loading="lazy">${DEMO ? '<figcaption>Temsili görsel</figcaption>' : ''}</figure>` : `<div class="b-mono" aria-hidden="true">${esc(p.name[0] || '')}</div>`}<div class="b-info"><span class="role">${esc(p.role)}</span><h3>${esc(p.name)}</h3><p>${esc(p.bio)}</p><ul class="chips">${(p.tags || []).map(t => `<li>${esc(t)}</li>`).join('')}</ul><button class="btn btn-line btn-sm" type="button" data-book="${esc(p.id)}">${esc(p.name.split(' ')[0])} ile randevu</button></div></article>`).join('');
  const today = dow(todayKey());
  $('#hours').innerHTML = [1, 2, 3, 4, 5, 6, 0].map(d => {
    const h = HOURS[d];
    const txt = !h || h.closed ? 'Kapalı' : `${hhmm(h.open_min)} – ${h.close_min >= 1440 ? '24:00' : hhmm(h.close_min)}`;
    return `<tr class="${d === today ? 'today' : ''}"><td>${DAYS_LONG[d]}${d === today ? ' · bugün' : ''}</td><td>${txt}</td></tr>`;
  }).join('');
}

// ---------- randevu paneli ----------
function renderStepper() {
  $('#stepper').innerHTML = STEPS.map((t, i) => {
    const reachable = i <= S.step || valid.slice(0, i).every(f => f());
    const cls = i === S.step ? 'active' : (i < S.step ? 'done' : '');
    return `<button type="button" ${i === S.step ? 'aria-current="step"' : ''} class="${cls}" data-go="${i}" ${reachable && !S.done ? '' : 'disabled'}><span class="n">${i < S.step ? '✓' : '0' + (i + 1)}</span><span class="t">${t}</span></button>`;
  }).join('');
}

function reviewRows() {
  const s = svcList();
  return `<div class="sum-row"><span>Hizmet</span><span>${s.map(x => esc(x.name)).join(', ') || '—'}</span></div>
    <div class="sum-row"><span>Usta</span><span>${esc(staffName(S.staff))}</span></div>
    <div class="sum-row"><span>Zaman</span><span>${S.date && S.start !== null ? `${dayText(S.date)} · <span class="mono">${hhmm(S.start)}</span>` : '—'}</span></div>
    <div class="sum-row"><span>Toplam</span><span class="mono" style="color:var(--brass)">${s.length ? tl(totalPrice()) : '—'}</span></div>`;
}

function renderStep() {
  const b = $('#stepBody');
  if (S.done) {
    const d = S.done;
    b.innerHTML = `<div class="success"><div class="seal"><svg width="30" height="30"><use href="#ic-check"/></svg></div><h3>Randevunuz alındı</h3><span class="code">${esc(d.code)}</span><p>${d.dayText}, saat ${d.time} · ${esc(d.staffName)}.<br>Randevu kodunuzu not alın. Gelemeyecekseniz bu kod ve telefon numaranızla 2 saat öncesine kadar iptal edebilirsiniz.</p>${DEMO ? '<p><b>Deneme sürümü:</b> Randevu salona gönderilmedi, yalnız bu cihazda duruyor. <a href="admin.html">Panelde görün</a></p>' : ''}<div style="display:flex;gap:.6rem;flex-wrap:wrap;justify-content:center;margin-top:.6rem"><button class="btn btn-ghost" id="again" type="button">Yeni randevu oluştur</button><button class="btn btn-ghost" type="button" data-open-cancel>İptal et</button></div></div>`;
    $('#again').onclick = () => { Object.assign(S, blank()); render(); };
    $('#stepNav').hidden = true;
    return;
  }
  $('#stepNav').hidden = false;
  if (S.step === 0) {
    const pre = S.staff && S.staff !== 'any' ? ` Ustanız: <b style="color:var(--fg)">${esc(staffName(S.staff))}</b>.` : '';
    b.innerHTML = `<div class="step"><h3>Hangi hizmetleri istersiniz?</h3><p class="hint">Birden fazla seçebilirsiniz.${pre}</p><div class="opts">${SERVICES.map(s => `<label class="opt"><input type="checkbox" id="svc-${esc(s.id)}" value="${esc(s.id)}" ${S.services.has(s.id) ? 'checked' : ''}><span class="box"></span><span class="body"><span class="name">${esc(s.name)}<span class="mono">${tl(s.price)}</span></span><span class="sub">${s.minutes} dk · ${esc(s.description)}</span></span></label>`).join('')}</div></div>`;
    b.querySelectorAll('input').forEach(i => i.onchange = () => { i.checked ? S.services.add(i.value) : S.services.delete(i.value); S.start = null; soft(); });
  }
  if (S.step === 1) {
    const opts = [{ id: 'any', name: 'Fark etmez', sub: 'Seçtiğiniz saatte boş olan usta atanır' }].concat(STAFF.map(p => ({ id: p.id, name: p.name, sub: (p.tags || []).join(' · ') })));
    b.innerHTML = `<div class="step"><h3>Ustanızı seçin</h3><p class="hint">Belirli bir usta seçmezseniz daha fazla boş saat görürsünüz.</p><div class="opts">${opts.map(o => `<label class="opt radio"><input type="radio" name="staff" id="staff-${esc(o.id)}" value="${esc(o.id)}" ${S.staff === o.id ? 'checked' : ''}><span class="box"></span><span class="body"><span class="name">${esc(o.name)}</span><span class="sub">${esc(o.sub)}</span></span></label>`).join('')}</div></div>`;
    b.querySelectorAll('input').forEach(i => i.onchange = () => { S.staff = i.value; S.start = null; soft(); });
  }
  if (S.step === 2) {
    const ds = dayKeys();
    const day = defaultDate(ds);
    if (day !== S.date) { S.date = day; S.start = null; }
    const closedNames = [0, 1, 2, 3, 4, 5, 6].filter(d => HOURS[d]?.closed).map(d => DAYS_LONG[d]);
    b.innerHTML = `<div class="step"><h3>Gün ve saat</h3><p class="hint"><span class="mono">${totalMin()} dk</span>lık randevu için uygun başlangıç saatleri.${closedNames.length ? ' ' + closedNames.join(', ') + ' kapalıyız.' : ''}</p><div class="dates" id="dates">${ds.map(k => { const closed = isClosed(k), { m, d } = dateParts(k); return `<button type="button" class="date ${S.date === k ? 'sel' : ''}" data-date="${k}" ${closed ? 'disabled' : ''} aria-label="${dayText(k)}${closed ? ' kapalı' : ''}"><span class="d">${closed ? 'Kapalı' : DAYS[dow(k)]}</span><span class="num">${d}</span><span class="m">${MONTHS[m - 1]}</span></button>`; }).join('')}</div><div id="slots"><div class="slots-loading">Boş saatler yükleniyor…</div></div></div>`;
    b.querySelectorAll('.date').forEach(x => x.onclick = () => { S.datePicked = true; S.date = x.dataset.date; S.start = null; b.querySelectorAll('.date.sel').forEach(y => y.classList.remove('sel')); x.classList.add('sel'); renderSlots(); soft(); });
    const sel = b.querySelector('.date.sel');
    if (sel) { const box = $('#dates'); if (box.scrollWidth > box.clientWidth) box.scrollLeft = sel.offsetLeft - box.offsetLeft - 20; }
    loadBusy().then(() => { if (S.step !== 2 || S.done) return; if (defaultDate(ds) !== S.date) { renderStep(); soft(); } else renderSlots(); }).catch(() => { $('#slots').innerHTML = '<div class="empty">Boş saatler yüklenemedi. Sayfayı yenileyip tekrar deneyin.</div>'; });
  }
  if (S.step === 3) {
    b.innerHTML = `<div class="step"><div class="m-review">${reviewRows()}</div><h3>İletişim bilgileriniz</h3><p class="hint">Yalnızca randevunuz için kullanılır, başka bir amaçla paylaşılmaz.</p><form class="form" id="infoForm" novalidate>
      <div class="field"><label for="f-name">Ad soyad</label><input id="f-name" autocomplete="name" maxlength="80" value="${esc(S.name)}" placeholder="Örn. Ali Kaya" enterkeyhint="next" aria-describedby="e-name"><span class="err" id="e-name" aria-live="polite"></span></div>
      <div class="field"><label for="f-phone">Cep telefonu</label><input id="f-phone" type="tel" inputmode="tel" autocomplete="tel" value="${esc(S.phone)}" placeholder="05xx xxx xx xx" aria-describedby="h-phone e-phone"><small id="h-phone">Randevunuzla ilgili bir değişiklik olursa bu numaradan ulaşırız. Yurt dışı numaralar için +ülke kodu ile yazın.</small><span class="err" id="e-phone" aria-live="polite"></span></div>
      <div class="field"><label for="f-note">Not (isteğe bağlı)</label><textarea id="f-note" rows="2" maxlength="300" placeholder="Örn. Sakal kısa kalsın">${esc(S.note)}</textarea><small>Lütfen sağlık bilgisi gibi özel nitelikli bilgi yazmayın.</small></div>
      <label class="ack"><input type="checkbox" id="f-ack" ${S.ack ? 'checked' : ''}><span>Kişisel verilerimin randevu için işlenmesine ilişkin <a href="kvkk.html" target="_blank" rel="noopener">KVKK Aydınlatma Metni</a>’ni okudum.</span></label>
      <span class="ack-err" id="e-ack" aria-live="polite"></span>
      <button type="submit" hidden></button>
    </form></div>`;
    const fn = $('#f-name'), fp = $('#f-phone'), fo = $('#f-note');
    fn.oninput = () => { S.name = fn.value; mark('name', ''); soft(); };
    fp.oninput = () => { fp.value = fmtPhone(fp.value); S.phone = fp.value; mark('phone', ''); soft(); };
    fp.onblur = () => { if (S.phone && !phoneOk()) mark('phone', ERRORS.invalid_phone); };
    fn.onblur = () => { if (S.name && S.name.trim().length < 2) mark('name', 'Adınızı yazın.'); };
    fo.oninput = () => { S.note = fo.value; };
    $('#f-ack').onchange = e => { S.ack = e.target.checked; mark('ack', ''); soft(); };
    $('#infoForm').onsubmit = e => { e.preventDefault(); next(); };
  }
}

/** Alan hatasını yazar ya da temizler. */
function mark(field, msg) {
  const input = $('#f-' + field), out = $('#e-' + field);
  if (!input || !out) return;
  out.textContent = msg;
  if (msg) { input.setAttribute('aria-invalid', 'true'); input.setAttribute('aria-errormessage', 'e-' + field); }
  else { input.removeAttribute('aria-invalid'); input.removeAttribute('aria-errormessage'); }
}
/** Eksikleri işaretler, ilk eksik alana gider. */
function showErrors() {
  const bad = [
    ['name', S.name.trim().length >= 2, 'Adınızı yazın.'],
    ['phone', phoneOk(), ERRORS.invalid_phone],
    ['ack', S.ack, 'Devam etmek için aydınlatma metnini okuduğunuzu işaretleyin.'],
  ].filter(([field, ok, msg]) => { mark(field, ok ? '' : msg); return !ok; });
  if (!bad.length) return;
  const el = $('#f-' + bad[0][0]);
  el.focus({ preventScroll: true });
  el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
}
/** Yeni adımda odağı başlığa taşır (klavye ve ekran okuyucu). */
function focusStep() {
  const h = $('#stepBody h3'); if (!h) return;
  h.tabIndex = -1; h.focus({ preventScroll: true });
}

function renderSlots() {
  const box = $('#slots'); if (!box) return;
  const len = totalMin(), cut = cutoff(S.date);
  const starts = slotStarts(S.date);
  const groups = [['Sabah', 0, 720], ['Öğleden sonra', 720, 1080], ['Akşam', 1080, 1440]];
  let any = false;
  const html = groups.map(([label, a, z]) => {
    const list = starts.filter(m => m >= a && m < z);
    if (!list.length) return '';
    let n = 0;
    const btns = list.map(m => {
      const ok = m >= cut && !!freeStaff(S.date, m, len, S.staff);
      if (ok) { any = true; n++; }
      return `<button type="button" class="slot ${S.start === m ? 'sel' : ''}" data-m="${m}" ${ok ? '' : 'disabled'} aria-label="${hhmm(m)}${ok ? '' : ' dolu'}">${hhmm(m)}</button>`;
    }).join('');
    return `<div class="slot-group"><h4>${label}<span>${n ? n + ' boş' : 'dolu'}</span></h4><div class="slots">${btns}</div></div>`;
  }).join('');
  box.innerHTML = any ? html : `<div class="empty">Bu gün için uygun saat kalmadı. Başka bir gün seçin${S.staff !== 'any' ? ' ya da ustayı "Fark etmez" yapın' : ''}.</div>`;
  box.querySelectorAll('.slot:not([disabled])').forEach(x => x.onclick = () => { S.datePicked = true; S.start = +x.dataset.m; box.querySelectorAll('.slot.sel').forEach(y => y.classList.remove('sel')); x.classList.add('sel'); soft(); });
}

function renderSummary() {
  const s = svcList();
  const when = S.date && S.start !== null ? `${dayText(S.date)}<br><span class="mono">${hhmm(S.start)} – ${hhmm(S.start + totalMin())}</span>` : '—';
  $('#summary').innerHTML = `<h3>Randevu özeti</h3>
    <div class="sum-row"><span>Hizmet</span><span>${s.length ? `<ul class="sum-list">${s.map(x => `<li>${esc(x.name)}</li>`).join('')}</ul>` : '—'}</span></div>
    <div class="sum-row"><span>Süre</span><span class="mono">${s.length ? totalMin() + ' dk' : '—'}</span></div>
    <div class="sum-row"><span>Usta</span><span>${esc(staffName(S.staff))}</span></div>
    <div class="sum-row"><span>Zaman</span><span>${when}</span></div>
    <div class="sum-total"><span>Toplam</span><span class="mono">${s.length ? tl(totalPrice()) : '—'}</span></div>
    <p class="policy">Ödeme salonda yapılır. Randevunuzu 2 saat öncesine kadar ücretsiz iptal edebilirsiniz.</p>`;
  const s2 = S.step === 2 && S.start !== null ? `${dayText(S.date, true)} ${hhmm(S.start)}` : s.length ? `${s.length} hizmet · ${totalMin()} dk` : 'Hizmet seçin';
  $('#navSum').innerHTML = s.length ? `<b>${tl(totalPrice())}</b>${s2}` : `<span style="color:var(--muted)">${s2}</span>`;
}

function renderNav() {
  $('#backBtn').style.visibility = S.step === 0 ? 'hidden' : 'visible';
  const nb = $('#nextBtn');
  nb.textContent = S.sending ? 'Gönderiliyor…' : S.step === 3 ? 'Onayla' : 'Devam';
  nb.disabled = S.sending || (S.step < 3 && !valid[S.step]()); // son adımda basılınca eksik alan söylenir
}
function soft() { renderSummary(); renderNav(); renderStepper(); }
function render() { renderStepper(); renderStep(); renderSummary(); renderNav(); }

function toPanel() {
  const p = $('#panel'), r = p.getBoundingClientRect();
  if (r.top < 0 || r.top > innerHeight * .4) p.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
}

async function next() {
  if (S.sending) return;
  if (!valid[S.step]()) { if (S.step === 3) showErrors(); return; }
  if (S.step < 3) { S.step++; render(); toPanel(); focusStep(); return; }
  S.sending = true; renderNav();
  const { data, error } = await sb.rpc('book_appointment', {
    p_staff: S.staff,
    p_services: [...S.services],
    p_start: toISO(S.date, S.start),
    p_name: S.name.trim(),
    p_phone: normPhone(S.phone),
    p_note: S.note.trim(),
    p_privacy_version: PRIVACY_VERSION,
  });
  S.sending = false;
  if (error) {
    const msg = errText(error);
    toast(msg);
    if (/slot_taken|past|closed|break/.test(error.message || '')) {
      S.start = null; S.step = 2;
      await loadBusy(true).catch(() => {});
      render(); toPanel();
    } else if (/invalid_services/.test(error.message || '')) {
      await loadCatalog().catch(() => {}); renderStatic(); S.services.clear(); S.step = 0; render();
    } else {
      renderNav();
      if (/invalid_phone/.test(error.message || '')) mark('phone', msg);
      if (/invalid_name/.test(error.message || '')) mark('name', msg);
    }
    return;
  }
  const at = fromISO(data.starts_at);
  S.done = { code: data.code, dayText: dayText(at.key), time: hhmm(at.min), staffName: staffName(data.staff_id) };
  render(); toPanel(); focusStep();
  loadBusy(true).then(updateNextSlot).catch(() => {});
}

$('#nextBtn').onclick = next;
$('#backBtn').onclick = () => { if (S.step > 0 && !S.sending) { S.step--; render(); focusStep(); } };
$('#stepper').addEventListener('click', e => { const t = e.target.closest('[data-go]'); if (t && !t.disabled) { S.step = +t.dataset.go; render(); focusStep(); } });

// ustadan randevu
$('#team').addEventListener('click', e => {
  const t = e.target.closest('[data-book]'); if (!t) return;
  Object.assign(S, blank(), { staff: t.dataset.book });
  render(); focusStep(); $('#panel').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
});

// en yakın boş saat (saç kesimi ya da ilk hizmet)
let quick = null;
function updateNextSlot() {
  const svc = SERVICES.find(s => s.id === 'kesim') || SERVICES[0];
  quick = null;
  if (svc) {
    $('#nextSlot .lbl').textContent = 'En yakın boş saat · ' + svc.name;
    for (const k of dayKeys()) {
      if (isClosed(k)) continue;
      const cut = cutoff(k);
      for (const m of slotStarts(k)) {
        if (m < cut) continue;
        const id = freeStaff(k, m, svc.minutes, 'any');
        if (id) { quick = { svc: svc.id, date: k, start: m, staff: id }; break; }
      }
      if (quick) break;
    }
  }
  $('#nextSlotVal').innerHTML = quick ? `${dayText(quick.date, true)} <span class="mono">${hhmm(quick.start)}</span> · ${esc(staffName(quick.staff))}` : svc ? 'Önümüzdeki iki hafta dolu' : 'Şu an hesaplanamadı';
  $('#nextSlotBtn').disabled = !quick;
}
$('#nextSlotBtn').onclick = () => {
  if (!quick) return;
  Object.assign(S, blank(), { services: new Set([quick.svc]), staff: quick.staff, date: quick.date, start: quick.start, step: 3 });
  render(); $('#panel').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  setTimeout(() => { const f = $('#f-name'); if (f) f.focus({ preventScroll: true }); }, reduce ? 0 : 500);
};

// mobil menü
const mb = $('#menuBtn'), mn = $('#mNav');
function setMenu(open) { mb.setAttribute('aria-expanded', open); mb.setAttribute('aria-label', open ? 'Menüyü kapat' : 'Menüyü aç'); mn.hidden = !open; document.body.classList.toggle('menu-open', open); }
mb.onclick = () => setMenu(mn.hidden);
mn.addEventListener('click', e => { if (e.target.closest('a')) setMenu(false); });
addEventListener('keydown', e => { if (e.key === 'Escape' && !mn.hidden) { setMenu(false); mb.focus(); } });
matchMedia('(min-width: 1025px)').addEventListener('change', e => { if (e.matches) setMenu(false); });

// randevu bölümündeyken alt çubuğu gizle
if ('IntersectionObserver' in window) {
  new IntersectionObserver(es => es.forEach(en => document.body.classList.toggle('in-booking', en.isIntersecting)), { rootMargin: '-20% 0px -20% 0px' }).observe($('#randevu'));
}

// örnek salon: telefon, WhatsApp, Instagram ve harita gerçek bir yere gitmez
document.addEventListener('click', e => { const a = e.target.closest('.demo-link'); if (!a) return; e.preventDefault(); toast('Örnek sitede ' + a.dataset.what + ' kapalı.'); });

// ---------- randevu iptali ----------
const dlg = $('#cancelDlg'), cMsg = $('#c-msg');
document.addEventListener('click', e => {
  if (!e.target.closest('[data-open-cancel]')) return;
  cMsg.textContent = ''; cMsg.className = 'msg';
  if (S.done) $('#c-code').value = S.done.code;
  if (S.phone) $('#c-phone').value = S.phone;
  dlg.showModal();
});
$('#cancelClose').onclick = () => dlg.close();
$('#c-phone').oninput = e => { e.target.value = fmtPhone(e.target.value); };
$('#cancelForm').onsubmit = async e => {
  e.preventDefault();
  const code = $('#c-code').value.trim(), phone = normPhone($('#c-phone').value);
  if (!code || !phoneValid(phone)) { cMsg.className = 'msg err'; cMsg.textContent = 'Randevu kodunu ve randevuyu aldığınız telefon numarasını yazın.'; return; }
  const btn = $('#cancelGo'); btn.disabled = true;
  const { data, error } = await sb.rpc('cancel_appointment', { p_code: code, p_phone: phone });
  btn.disabled = false;
  if (error) { cMsg.className = 'msg err'; cMsg.textContent = errText(error); return; }
  const at = fromISO(data.starts_at);
  cMsg.className = 'msg ok';
  cMsg.textContent = `${data.code} kodlu ${dayText(at.key)} ${hhmm(at.min)} randevunuz iptal edildi.`;
  if (S.done && S.done.code === data.code) { Object.assign(S, blank()); render(); }
  loadBusy(true).then(() => { updateNextSlot(); if (S.step === 2) renderSlots(); }).catch(() => {});
};

// ---------- ortaya çıkış (hareket azaltma açıksa hiç çalışmaz) ----------
function initMotion() {
  if (!document.documentElement.classList.contains('motion')) return;
  const els = document.querySelectorAll('.reveal');
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
  els.forEach(el => io.observe(el));
}

// veritabanına ulaşılamazsa randevu alanı boş kalmasın
function renderOffline() {
  $('#stepper').innerHTML = ''; $('#stepNav').hidden = true; $('#summary').hidden = true;
  $('#stepBody').innerHTML = `<div class="step"><h3>Online randevu şu an açılamıyor</h3><p class="hint">Randevunuzu WhatsApp'tan ya da telefonla alabilirsiniz.</p><div class="actions"><a class="demo-link btn btn-gold" href="#iletisim" data-what="WhatsApp"><svg aria-hidden="true"><use href="#ic-wa"/></svg>WhatsApp'tan yaz</a><a class="demo-link btn btn-line" href="#iletisim" data-what="Arama">0500 000 00 00</a><button class="btn btn-line" id="retryBtn" type="button">Yeniden dene</button></div></div>`;
  $('#retryBtn').onclick = () => location.reload();
}

// ---------- başlat ----------
(async function init() {
  if (!DEMO) $('.demo-bar').innerHTML = '<b>Taslak</b> · Fiyatlar örnektir, site deneme aşamasında.'; // deneme metni index.html'de: sonradan uzayıp sayfayı kaydırmasın
  initConsent();
  $('#nextSlotVal').textContent = 'Hesaplanıyor…';
  $('#nextSlotBtn').disabled = true;
  try {
    await loadCatalog();
    renderStatic();
    render();
  } catch (e) {
    console.error(e);
    renderOffline();
    toast('Bilgiler yüklenemedi. İnternet bağlantınızı kontrol edip sayfayı yenileyin.');
  }
  initMotion();
  try { await loadBusy(true); updateNextSlot(); }
  catch (e) { console.error(e); $('#nextSlotVal').textContent = 'Şu an hesaplanamadı'; }
  // takvim sekmede açık kalırsa doluluğu tazele
  setInterval(() => { if (document.visibilityState === 'visible') loadBusy(true).then(() => { updateNextSlot(); if (S.step === 2 && !S.done) renderSlots(); }).catch(() => {}); }, 60e3);
})();
