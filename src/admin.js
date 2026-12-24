import './fonts.js';
import '@fontsource-variable/fraunces/opsz.css';
import { sb, DEMO } from './supabase.js';
import { resetDemo } from './demo-db.js';
import {
  hhmm, todayKey, nowMin, addDays, dow, toISO, fromISO,
  DAYS_LONG, dayText, tl, esc, fmtPhone, normPhone,
} from './time.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app');
const dlg = $('#dlg'), dlgBody = $('#dlgBody');

const STATUS = { confirmed: 'Onaylı', done: 'Geldi', no_show: 'Gelmedi', cancelled: 'İptal' };
const TABS = [['takvim', 'Takvim'], ['liste', 'Randevular'], ['izin', 'İzin ve kapanış'], ['hizmet', 'Hizmetler'], ['usta', 'Ustalar'], ['saat', 'Çalışma saatleri']];
const PX = 1.1; // takvimde dakika başına piksel

const D = { services: [], staff: [], hours: {} };
let user = null;
let tab = (location.hash.slice(1) || 'takvim');
if (!TABS.some(t => t[0] === tab)) tab = 'takvim';
let calDate = todayKey();
let listRange = 'upcoming', listStatus = 'active', listQuery = '';
let refreshTimer = null;

// ---------- yardımcılar ----------
let tt;
function toast(msg, err) { const t = $('#toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), 3200); }
const svcName = id => D.services.find(s => s.id === id)?.name ?? id;
const staffName = id => id ? (D.staff.find(s => s.id === id)?.name ?? id) : 'Tüm salon';
const activeStaff = () => D.staff.filter(s => s.active);
const slug = s => s.toLocaleLowerCase('tr').replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
const timeOpts = (from, to, step, sel) => { let o = ''; for (let m = from; m <= to; m += step) o += `<option value="${m}" ${m === sel ? 'selected' : ''}>${m === 1440 ? '24:00' : hhmm(m)}</option>`; return o; };
const dbErr = e => {
  if (!e) return '';
  if (e.code === '23P01') return 'Bu ustanın bu saatte başka randevusu var.';
  if (e.code === '23505') return 'Bu kimlikle bir kayıt zaten var.';
  if (e.code === '42501') return 'Bu işlem için yetkiniz yok.';
  return 'İşlem kaydedilemedi: ' + (e.message || 'bilinmeyen hata');
};
function openDlg(html) { dlgBody.innerHTML = html; dlg.setAttribute('aria-label', dlgBody.querySelector('h3')?.textContent || 'Pencere'); if (!dlg.open) dlg.showModal(); }
function closeDlg() { if (dlg.open) dlg.close(); }
dlg.addEventListener('click', e => { if (e.target === dlg) closeDlg(); });

async function loadRef() {
  const [s, p, h] = await Promise.all([
    sb.from('services').select('*').order('sort'),
    sb.from('staff').select('*').order('sort'),
    sb.from('business_hours').select('*'),
  ]);
  if (s.error || p.error || h.error) throw s.error || p.error || h.error;
  D.services = s.data; D.staff = p.data;
  D.hours = Object.fromEntries(h.data.map(r => [r.weekday, r]));
}

// ---------- giriş ----------
function renderLogin(msg = '') {
  clearInterval(refreshTimer);
  app.innerHTML = `<div class="login"><form id="loginForm" novalidate>
    <div class="brand"><svg><use href="#logo"/></svg><span><b>PERDAH</b><small>Yönetim paneli</small></span></div>
    <label class="f"><span>E-posta</span><input id="lEmail" type="email" autocomplete="username" required></label>
    <label class="f"><span>Şifre</span><input id="lPass" type="password" autocomplete="current-password" required></label>
    <p class="err" id="lErr" aria-live="polite">${esc(msg)}</p>
    <button class="btn btn-brass" type="submit" id="lGo">Giriş yap</button>
  </form></div>`;
  $('#loginForm').onsubmit = async e => {
    e.preventDefault();
    const email = $('#lEmail').value.trim(), password = $('#lPass').value;
    if (!email || !password) { $('#lErr').textContent = 'E-posta ve şifreyi yazın.'; return; }
    $('#lGo').disabled = true; $('#lErr').textContent = '';
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    $('#lGo').disabled = false;
    if (error) { $('#lErr').textContent = 'E-posta veya şifre hatalı.'; return; }
    user = data.user; enter();
  };
  $('#lEmail').focus();
}

async function enter() {
  const { data: ok, error } = await sb.rpc('is_admin');
  if (error || !ok) { await sb.auth.signOut(); renderLogin('Bu hesabın yönetici yetkisi yok.'); return; }
  try { await loadRef(); } catch (e) { renderLogin('Veriler yüklenemedi. Bağlantınızı kontrol edin.'); return; }
  renderShell(); show(tab);
  clearInterval(refreshTimer);
  refreshTimer = setInterval(() => { if (document.visibilityState === 'visible' && !dlg.open && (tab === 'takvim' || tab === 'liste')) show(tab, true); }, 60e3);
}

function renderShell() {
  app.innerHTML = `${DEMO ? '<div class="demo-note"><b>Deneme paneli</b> · Müşteriler örnektir; değişiklikler yalnız bu cihazda kalır ve sitede görünür.</div>' : ''}<header class="top"><div class="bar">
      <a class="brand" href="./" target="_blank" rel="noopener"><svg><use href="#logo"/></svg><span><b>PERDAH</b><small>Yönetim</small></span></a>
      <div class="who">${DEMO ? '<button class="btn btn-ghost btn-sm" id="demoReset" type="button">Örneği sıfırla</button>' : `<span>${esc(user?.email || '')}</span><button class="btn btn-ghost btn-sm" id="logout" type="button">Çıkış</button>`}</div>
    </div>
    <nav class="tabs" aria-label="Bölümler">${TABS.map(([k, t]) => `<button type="button" data-tab="${k}">${t}</button>`).join('')}</nav>
  </header><main id="view"></main>`;
  if (DEMO) $('#demoReset').onclick = async () => {
    if (!confirm('Bu cihazdaki deneme randevuları ve değişiklikler silinsin, örnek veriye dönülsün mü?')) return;
    resetDemo(); await loadRef(); calDate = todayKey(); show(tab); toast('Örnek veriye dönüldü.');
  };
  else $('#logout').onclick = async () => { await sb.auth.signOut(); renderLogin(); };
  $$('.tabs button').forEach(b => b.onclick = () => show(b.dataset.tab));
}

function show(t, silent) {
  tab = t; history.replaceState(null, '', '#' + t);
  $$('.tabs button').forEach(b => { if (b.dataset.tab === t) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  const v = $('#view');
  if (!silent) v.innerHTML = '<p class="muted">Yükleniyor…</p>';
  ({ takvim: viewCal, liste: viewList, izin: viewOff, hizmet: viewServices, usta: viewStaff, saat: viewHours })[t](v);
}

// ---------- takvim ----------
async function fetchDay(key) {
  const from = toISO(key, 0), to = toISO(addDays(key, 1), 0);
  const [a, o] = await Promise.all([
    sb.from('appointments').select('*').gte('starts_at', from).lt('starts_at', to).order('starts_at'),
    sb.from('time_off').select('*').lt('starts_at', to).gt('ends_at', from),
  ]);
  if (a.error || o.error) throw a.error || o.error;
  return { appts: a.data, offs: o.data };
}

async function viewCal(v) {
  let data;
  try { data = await fetchDay(calDate); } catch (e) { v.innerHTML = `<div class="empty">${esc(dbErr(e))}</div>`; return; }
  const { appts, offs } = data;
  const live = appts.filter(a => a.status !== 'cancelled');
  const cancelled = appts.filter(a => a.status === 'cancelled');
  const h = D.hours[dow(calDate)];
  const cols = activeStaff().map(s => s.id);
  live.forEach(a => { if (!cols.includes(a.staff_id)) cols.push(a.staff_id); });

  let from = h && !h.closed ? h.open_min : 480, to = h && !h.closed ? h.close_min : 1200;
  live.forEach(a => { const s = fromISO(a.starts_at).min, e = s + (Date.parse(a.ends_at) - Date.parse(a.starts_at)) / 6e4; from = Math.min(from, Math.floor(s / 60) * 60); to = Math.max(to, Math.min(1440, Math.ceil(e / 60) * 60)); });
  const H = (to - from) * PX;
  const revenue = live.filter(a => a.status !== 'no_show').reduce((t, a) => t + a.price, 0);

  const toolbar = `<div class="toolbar">
      <h2>${dayText(calDate, true)}${calDate === todayKey() ? '' : ''}<span class="muted" style="font-size:.9rem;font-family:var(--font-body);margin-left:.6rem">${calDate === todayKey() || calDate === addDays(todayKey(), 1) ? dayText(calDate) : ''}</span></h2>
      <div class="date-nav"><button class="icon-btn" type="button" id="prevD" aria-label="Önceki gün">‹</button><input type="date" id="pickD" value="${calDate}"><button class="icon-btn" type="button" id="nextD" aria-label="Sonraki gün">›</button></div>
      <button class="btn btn-ghost" type="button" id="todayD">Bugün</button>
      <button class="btn btn-brass" type="button" id="newA">+ Randevu</button>
    </div>
    <div class="stats"><span class="stat">Randevu<b>${live.length}</b></span><span class="stat">Gelen<b>${live.filter(a => a.status === 'done').length}</b></span><span class="stat">Beklenen ciro<b>${tl(revenue)}</b></span>${h?.closed ? '<span class="stat">Salon bugün kapalı</span>' : ''}</div>`;

  let lines = '';
  for (let m = Math.ceil(from / 30) * 30; m < to; m += 30) lines += `<div class="cal-line ${m % 60 ? 'half' : ''}" style="top:${(m - from) * PX}px"></div>`;
  let times = '';
  for (let m = Math.ceil(from / 60) * 60; m < to; m += 60) if (m > from) times += `<span style="top:${(m - from) * PX}px">${hhmm(m)}</span>`;

  const nowLine = calDate === todayKey() && nowMin() >= from && nowMin() <= to ? `<div class="cal-now" style="top:${(nowMin() - from) * PX}px"></div>` : '';
  const brk = h && !h.closed && h.break_start != null ? `<div class="cal-off" style="top:${(h.break_start - from) * PX}px;height:${(h.break_end - h.break_start) * PX}px">Mola</div>` : '';

  const colHtml = cols.map(id => {
    const offBlocks = offs.filter(o => o.staff_id === id || o.staff_id === null).map(o => {
      const s = Math.max(from, Date.parse(o.starts_at) <= Date.parse(toISO(calDate, 0)) ? from : fromISO(o.starts_at).min);
      const e = Math.min(to, Date.parse(o.ends_at) >= Date.parse(toISO(addDays(calDate, 1), 0)) ? to : fromISO(o.ends_at).min);
      return e > s ? `<div class="cal-off" style="top:${(s - from) * PX}px;height:${(e - s) * PX}px">${esc(o.reason || 'İzin')}</div>` : '';
    }).join('');
    const blocks = live.filter(a => a.staff_id === id).map(a => {
      const s = fromISO(a.starts_at).min, len = (Date.parse(a.ends_at) - Date.parse(a.starts_at)) / 6e4;
      const size = len < 45 ? ' short' : len < 60 ? ' mid' : '';
      return `<button type="button" class="cal-block ${a.status}${size}" title="${hhmm(s)}–${hhmm(s + len)} · ${esc(a.customer_name)} · ${a.service_ids.map(svcName).map(esc).join(', ')}" data-id="${a.id}" style="top:${(s - from) * PX + 1}px;height:${Math.max(20, len * PX - 2)}px"><span class="t">${size === ' short' ? hhmm(s) : `${hhmm(s)}–${hhmm(s + len)}`}</span><b>${esc(a.customer_name)}</b><span class="s">${a.service_ids.map(svcName).map(esc).join(', ')}</span></button>`;
    }).join('');
    return `<div class="cal-col" data-staff="${esc(id)}" style="height:${H}px">${lines}${brk}${offBlocks}${blocks}${nowLine}</div>`;
  }).join('');

  const cal = cols.length ? `<div class="cal-wrap" id="calWrap"><div class="cal" style="grid-template-columns:56px repeat(${cols.length},minmax(150px,1fr))">
      <div class="cal-head corner"></div>${cols.map(id => `<div class="cal-head">${esc(staffName(id))}</div>`).join('')}
      <div class="cal-times" style="height:${H}px">${times}</div>${colHtml}
    </div></div>` : '<div class="empty">Aktif usta yok. Ustalar sekmesinden ekleyin.</div>';

  const canc = cancelled.length ? `<details class="cancelled-list"><summary>İptal edilenler (${cancelled.length})</summary>${cancelled.map(a => `<div>${hhmm(fromISO(a.starts_at).min)} · ${esc(a.customer_name)} · ${esc(staffName(a.staff_id))} <button class="btn btn-ghost btn-sm" type="button" data-id="${a.id}">Aç</button></div>`).join('')}</details>` : '';

  const keepScroll = $('#calWrap')?.scrollTop;
  v.innerHTML = toolbar + cal + canc;
  const wrap = $('#calWrap');
  if (wrap) {
    if (keepScroll != null) wrap.scrollTop = keepScroll;
    else if (calDate === todayKey()) wrap.scrollTop = Math.max(0, (nowMin() - from - 60) * PX);
  }

  const go = k => { calDate = k; viewCal(v); };
  $('#prevD').onclick = () => go(addDays(calDate, -1));
  $('#nextD').onclick = () => go(addDays(calDate, 1));
  $('#todayD').onclick = () => go(todayKey());
  $('#pickD').onchange = e => { if (e.target.value) go(e.target.value); };
  $('#newA').onclick = () => openForm({ date: calDate });
  const byId = Object.fromEntries(appts.map(a => [a.id, a]));
  $$('[data-id]', v).forEach(b => b.onclick = e => { e.stopPropagation(); openDetail(byId[b.dataset.id]); });
  $$('.cal-col', v).forEach(c => c.onclick = e => {
    if (e.target.closest('.cal-block')) return;
    const r = c.getBoundingClientRect();
    const m = Math.floor((from + (e.clientY - r.top) / PX) / 15) * 15;
    openForm({ date: calDate, start: m, staff: c.dataset.staff });
  });
}

// ---------- randevu detayı ----------
function openDetail(a) {
  const s = fromISO(a.starts_at), len = (Date.parse(a.ends_at) - Date.parse(a.starts_at)) / 6e4;
  const act = st => `<button class="btn ${st === 'cancelled' ? 'btn-danger' : 'btn-ghost'}" type="button" data-st="${st}">${{ done: 'Geldi', no_show: 'Gelmedi', cancelled: 'İptal et', confirmed: 'Onaylıya geri al' }[st]}</button>`;
  const actions = a.status === 'confirmed' ? ['done', 'no_show', 'cancelled'] : ['confirmed'];
  openDlg(`<div class="dlg-in">
    <h3>${esc(a.customer_name)}</h3>
    <dl class="kv">
      <dt>Durum</dt><dd><span class="badge ${a.status}">${STATUS[a.status]}</span></dd>
      <dt>Zaman</dt><dd>${dayText(s.key)} · <span class="mono">${hhmm(s.min)}–${hhmm(s.min + len)}</span></dd>
      <dt>Usta</dt><dd>${esc(staffName(a.staff_id))}</dd>
      <dt>Hizmet</dt><dd>${a.service_ids.map(svcName).map(esc).join(', ')}</dd>
      <dt>Ücret</dt><dd class="mono">${tl(a.price)}</dd>
      <dt>Telefon</dt><dd>${a.customer_phone ? `<a class="demo-link mono" href="#iletisim" data-what="Arama">${esc(fmtPhone(a.customer_phone))}</a>` : '—'}</dd>
      ${a.note ? `<dt>Not</dt><dd>${esc(a.note)}</dd>` : ''}
      <dt>Kod</dt><dd class="mono">${esc(a.code)}</dd>
      <dt>Kaynak</dt><dd>${a.source === 'web' ? 'Web sitesi' : 'Panel'}</dd>
    </dl>
    <div class="dlg-actions"><button class="btn btn-ghost left" type="button" id="dClose">Kapat</button>${a.status === 'confirmed' ? '<button class="btn btn-ghost" type="button" id="dEdit">Düzenle</button>' : ''}${actions.map(act).join('')}</div>
  </div>`);
  $('#dClose').onclick = closeDlg;
  if ($('#dEdit')) $('#dEdit').onclick = () => openForm({ appt: a });
  $$('[data-st]', dlgBody).forEach(b => b.onclick = async () => {
    const st = b.dataset.st;
    if (st === 'cancelled' && !confirm(`${a.customer_name} adlı müşterinin randevusu iptal edilsin mi?`)) return;
    b.disabled = true;
    const { error } = await sb.from('appointments').update({ status: st }).eq('id', a.id);
    if (error) { b.disabled = false; toast(dbErr(error), true); return; }
    closeDlg(); toast('Randevu güncellendi.'); show(tab, true);
  });
}

// ---------- randevu formu ----------
function openForm({ appt, date, start, staff }) {
  const e = appt ? fromISO(appt.starts_at) : null;
  const F = {
    date: e?.key ?? date ?? todayKey(),
    start: e?.min ?? start ?? null,
    staff: appt?.staff_id ?? staff ?? activeStaff()[0]?.id,
    services: new Set(appt?.service_ids ?? []),
  };
  if (F.start == null) { const h = D.hours[dow(F.date)]; F.start = F.date === todayKey() ? Math.max(h?.open_min ?? 480, Math.ceil(nowMin() / 15) * 15) : (h?.open_min ?? 480); }
  const svcs = D.services.filter(s => s.active || F.services.has(s.id));
  openDlg(`<form class="dlg-in" id="aForm" novalidate>
    <h3>${appt ? 'Randevuyu düzenle' : 'Yeni randevu'}</h3>
    <div class="two">
      <label class="f"><span>Tarih</span><input type="date" id="aDate" value="${F.date}" required></label>
      <label class="f"><span>Saat</span><select id="aTime">${timeOpts(360, 1425, 15, F.start)}</select></label>
    </div>
    <label class="f"><span>Usta</span><select id="aStaff">${D.staff.filter(s => s.active || s.id === F.staff).map(s => `<option value="${esc(s.id)}" ${s.id === F.staff ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
    <div class="f"><span class="muted" style="font-size:.8rem;font-weight:600">Hizmetler</span><div class="svc-picks">${svcs.map(s => `<label><input type="checkbox" value="${esc(s.id)}" ${F.services.has(s.id) ? 'checked' : ''}>${esc(s.name)} <span class="muted mono" style="margin-left:auto;font-size:.75rem">${s.minutes} dk</span></label>`).join('')}</div></div>
    <p class="calc" id="aCalc"></p>
    <div class="two">
      <label class="f"><span>Müşteri adı</span><input id="aName" maxlength="80" value="${esc(appt?.customer_name ?? '')}" required></label>
      <label class="f"><span>Telefon (isteğe bağlı)</span><input id="aPhone" type="tel" inputmode="tel" value="${esc(fmtPhone(appt?.customer_phone ?? ''))}" placeholder="05xx xxx xx xx ya da +ülke kodu"></label>
    </div>
    <label class="f"><span>Not</span><textarea id="aNote" rows="2" maxlength="300">${esc(appt?.note ?? '')}</textarea></label>
    <p class="form-err" id="aErr"></p>
    <div class="dlg-actions"><button class="btn btn-ghost left" type="button" id="aCancel">Vazgeç</button><button class="btn btn-brass" type="submit" id="aSave">Kaydet</button></div>
  </form>`);
  const calc = () => {
    const picked = $$('.svc-picks input:checked', dlgBody).map(i => D.services.find(s => s.id === i.value));
    const min = picked.reduce((t, s) => t + s.minutes, 0), price = picked.reduce((t, s) => t + s.price, 0), st = +$('#aTime').value;
    $('#aCalc').innerHTML = picked.length ? `Süre <b>${min} dk</b> · Bitiş <b>${hhmm(st + min)}</b> · Ücret <b>${tl(price)}</b>` : 'En az bir hizmet seçin.';
    return { picked, min, price, st };
  };
  calc();
  $$('.svc-picks input, #aTime', dlgBody).forEach(i => i.onchange = calc);
  $('#aPhone').oninput = ev => { ev.target.value = fmtPhone(ev.target.value); };
  $('#aCancel').onclick = closeDlg;
  $('#aForm').onsubmit = async ev => {
    ev.preventDefault();
    const { picked, min, price, st } = calc();
    const date = $('#aDate').value, name = $('#aName').value.trim(), phone = normPhone($('#aPhone').value);
    const err = m => { $('#aErr').textContent = m; };
    if (!date) return err('Tarih seçin.');
    if (!picked.length) return err('En az bir hizmet seçin.');
    if (name.length < 2) return err('Müşteri adını yazın.');
    if (phone && !/^(0\d{10}|\+[1-9]\d{7,14})$/.test(phone)) return err('Telefonu 0 ile başlayan 11 hane ya da +ülke kodu ile yazın.');
    if (st + min > 1440) return err('Randevu gece yarısını geçemez.');
    const h = D.hours[dow(date)];
    const outside = !h || h.closed || st < h.open_min || st + min > h.close_min || (h.break_start != null && st < h.break_end && st + min > h.break_start);
    if (outside && !confirm('Bu saat çalışma saatleri ya da mola dışında. Yine de kaydedilsin mi?')) return;
    const row = { staff_id: $('#aStaff').value, service_ids: picked.map(s => s.id), starts_at: toISO(date, st), ends_at: toISO(date, st + min), price, customer_name: name, customer_phone: phone, note: $('#aNote').value.trim() };
    // izin / kapanış çakışması uyarısı
    const { data: offs } = await sb.from('time_off').select('staff_id,reason').lt('starts_at', row.ends_at).gt('ends_at', row.starts_at).or(`staff_id.is.null,staff_id.eq.${row.staff_id}`).limit(1);
    if (offs?.length) {
      const o = offs[0], who = o.staff_id ? `${staffName(o.staff_id)} bu saatte izinli` : 'Salon bu saatte kapalı';
      if (!confirm(`${who}${o.reason ? ` (${o.reason})` : ''}. Yine de kaydedilsin mi?`)) return;
    }
    $('#aSave').disabled = true;
    const q = appt ? sb.from('appointments').update(row).eq('id', appt.id) : sb.from('appointments').insert({ ...row, source: 'admin' });
    const { error } = await q;
    $('#aSave').disabled = false;
    if (error) return err(dbErr(error));
    closeDlg(); toast(appt ? 'Randevu güncellendi.' : 'Randevu eklendi.');
    if (tab === 'takvim') calDate = date;
    show(tab, true);
  };
}

// ---------- liste ----------
async function viewList(v) {
  const t = todayKey();
  const ranges = { today: [t, addDays(t, 1)], week: [t, addDays(t, 7)], upcoming: [t, addDays(t, 32)], past: [addDays(t, -30), addDays(t, 1)] };
  const [a, b] = ranges[listRange];
  let q = sb.from('appointments').select('*').gte('starts_at', toISO(a, 0)).lt('starts_at', toISO(b, 0)).order('starts_at', { ascending: listRange !== 'past' }).limit(500);
  if (listStatus === 'active') q = q.neq('status', 'cancelled');
  const { data, error } = await q;
  if (error) { v.innerHTML = `<div class="empty">${esc(dbErr(error))}</div>`; return; }
  const ql = listQuery.toLocaleLowerCase('tr').replace(/\s/g, '');
  const rows = data.filter(r => !ql || (r.customer_name + r.customer_phone + r.code).toLocaleLowerCase('tr').replace(/\s/g, '').includes(ql));
  let lastDay = '', html = '';
  rows.forEach(r => {
    const s = fromISO(r.starts_at), len = (Date.parse(r.ends_at) - Date.parse(r.starts_at)) / 6e4;
    if (s.key !== lastDay) { lastDay = s.key; html += `<div class="day-sep">${dayText(s.key, true)}${s.key === t || s.key === addDays(t, 1) ? ' · ' + dayText(s.key) : ''}</div>`; }
    html += `<div class="row" data-id="${r.id}">
      <div class="when">${hhmm(s.min)}<small>${len} dk</small></div>
      <div class="who"><button type="button" class="row-open" aria-haspopup="dialog"><b>${esc(r.customer_name)}</b></button>${r.customer_phone ? `<a class="demo-link" href="#iletisim" data-what="Arama">${esc(fmtPhone(r.customer_phone))}</a>` : ''}</div>
      <div class="what"><b>${esc(staffName(r.staff_id))}</b> · ${r.service_ids.map(svcName).map(esc).join(', ')} · <span class="mono">${tl(r.price)}</span></div>
      <div class="st"><span class="badge ${r.status}">${STATUS[r.status]}</span></div>
      <div class="act"><button class="btn btn-ghost btn-sm" type="button">Aç</button></div>
    </div>`;
  });
  v.innerHTML = `<div class="toolbar"><h2>Randevular</h2>
      <select id="lRange" style="width:auto"><option value="today">Bugün</option><option value="week">7 gün</option><option value="upcoming">Gelecek 30 gün</option><option value="past">Son 30 gün</option></select>
      <select id="lStatus" style="width:auto"><option value="active">İptaller hariç</option><option value="all">Tümü</option></select>
      <input id="lQuery" type="search" placeholder="Ad, telefon ya da kod" style="width:min(240px,100%)" value="${esc(listQuery)}">
      <button class="btn btn-brass" type="button" id="newA">+ Randevu</button>
    </div>
    <div class="stats"><span class="stat">Kayıt<b>${rows.length}</b></span><span class="stat">Toplam<b>${tl(rows.filter(r => r.status !== 'cancelled' && r.status !== 'no_show').reduce((t, r) => t + r.price, 0))}</b></span></div>
    <div class="list">${html || '<div class="empty">Bu aralıkta randevu yok.</div>'}</div>`;
  $('#lRange').value = listRange; $('#lStatus').value = listStatus;
  $('#lRange').onchange = e => { listRange = e.target.value; viewList(v); };
  $('#lStatus').onchange = e => { listStatus = e.target.value; viewList(v); };
  let qt; $('#lQuery').oninput = e => { clearTimeout(qt); qt = setTimeout(() => { listQuery = e.target.value; viewList(v).then(() => { const i = $('#lQuery'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 250); };
  $('#newA').onclick = () => openForm({});
  const byId = Object.fromEntries(rows.map(r => [r.id, r]));
  $$('.row', v).forEach(r => r.onclick = e => { if (e.target.closest('a')) return; openDetail(byId[r.dataset.id]); });
}

// ---------- izin ve kapanış ----------
async function viewOff(v) {
  const { data, error } = await sb.from('time_off').select('*').gt('ends_at', new Date().toISOString()).order('starts_at');
  if (error) { v.innerHTML = `<div class="empty">${esc(dbErr(error))}</div>`; return; }
  const fmt = iso => { const x = fromISO(iso); return `${dayText(x.key)} <span class="mono">${x.min === 0 ? '00:00' : hhmm(x.min)}</span>`; };
  v.innerHTML = `<div class="toolbar"><h2>İzin ve kapanış</h2><button class="btn btn-brass" type="button" id="newOff">+ Ekle</button></div>
    <p class="hint">Bir ustanın izinli olduğu ya da salonun kapalı olduğu zamanlar. Bu aralıklarda sitede randevu alınamaz.</p>
    <div class="list">${data.length ? data.map(o => `<div class="row" style="grid-template-columns:minmax(0,1fr) minmax(0,1.4fr) auto"><div class="who"><b>${esc(staffName(o.staff_id))}</b><span class="muted" style="font-size:.85rem">${esc(o.reason || '')}</span></div><div class="what">${fmt(o.starts_at)} → ${fmt(o.ends_at)}</div><div><button class="btn btn-danger btn-sm" type="button" data-del="${o.id}">Sil</button></div></div>`).join('') : '<div class="empty">Planlanmış izin ya da kapanış yok.</div>'}</div>`;
  $$('[data-del]', v).forEach(b => b.onclick = async () => {
    if (!confirm('Bu kayıt silinsin mi?')) return;
    const { error } = await sb.from('time_off').delete().eq('id', b.dataset.del);
    if (error) return toast(dbErr(error), true);
    toast('Silindi.'); viewOff(v);
  });
  $('#newOff').onclick = () => {
    const t = todayKey();
    openDlg(`<form class="dlg-in" id="oForm" novalidate><h3>İzin ya da kapanış ekle</h3>
      <label class="f"><span>Kim</span><select id="oWho"><option value="">Tüm salon (kapalı)</option>${activeStaff().map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select></label>
      <label class="chk"><input type="checkbox" id="oAll" checked> Tüm gün</label>
      <div class="two"><label class="f"><span>Başlangıç günü</span><input type="date" id="oD1" value="${t}"></label><label class="f"><span>Bitiş günü</span><input type="date" id="oD2" value="${t}"></label></div>
      <div class="two" id="oTimes" hidden><label class="f"><span>Başlangıç saati</span><select id="oT1">${timeOpts(0, 1425, 15, 720)}</select></label><label class="f"><span>Bitiş saati</span><select id="oT2">${timeOpts(15, 1440, 15, 840)}</select></label></div>
      <label class="f"><span>Açıklama (isteğe bağlı)</span><input id="oReason" maxlength="80" placeholder="Örn. Yıllık izin, bayram"></label>
      <p class="form-err" id="oErr"></p>
      <div class="dlg-actions"><button class="btn btn-ghost left" type="button" id="oCancel">Vazgeç</button><button class="btn btn-brass" type="submit" id="oSave">Kaydet</button></div></form>`);
    $('#oAll').onchange = e => { $('#oTimes').hidden = e.target.checked; };
    $('#oD1').onchange = e => { if ($('#oD2').value < e.target.value) $('#oD2').value = e.target.value; };
    $('#oCancel').onclick = closeDlg;
    $('#oForm').onsubmit = async ev => {
      ev.preventDefault();
      const all = $('#oAll').checked, d1 = $('#oD1').value, d2 = $('#oD2').value;
      const s = toISO(d1, all ? 0 : +$('#oT1').value), e = toISO(d2, all ? 1440 : +$('#oT2').value);
      if (!d1 || !d2 || Date.parse(e) <= Date.parse(s)) { $('#oErr').textContent = 'Bitiş, başlangıçtan sonra olmalı.'; return; }
      const who = $('#oWho').value || null;
      $('#oSave').disabled = true;
      const { error } = await sb.from('time_off').insert({ staff_id: who, starts_at: s, ends_at: e, reason: $('#oReason').value.trim() });
      $('#oSave').disabled = false;
      if (error) { $('#oErr').textContent = dbErr(error); return; }
      let cq = sb.from('appointments').select('id', { count: 'exact', head: true }).eq('status', 'confirmed').lt('starts_at', e).gt('ends_at', s);
      if (who) cq = cq.eq('staff_id', who);
      const { count } = await cq;
      closeDlg();
      toast(count ? `Kaydedildi. Bu aralıkta ${count} onaylı randevu var; onları ayrıca iptal edin ya da taşıyın.` : 'Kaydedildi.', !!count);
      viewOff(v);
    };
  };
}

// ---------- hizmetler ----------
function viewServices(v) {
  const card = s => `<form class="card ${s.active ? '' : 'off'}" data-id="${esc(s.id || '')}" novalidate>
    <div class="grid">
      <label class="f wide"><span>Ad</span><input name="name" value="${esc(s.name || '')}" maxlength="60" required></label>
      <label class="f"><span>Süre (dk)</span><input name="minutes" type="number" min="15" step="15" value="${s.minutes || 30}"></label>
      <label class="f"><span>Fiyat (₺)</span><input name="price" type="number" min="0" step="10" value="${s.price ?? 0}"></label>
      <label class="f"><span>Sıra</span><input name="sort" type="number" value="${s.sort ?? 0}"></label>
      <label class="f wide"><span>Açıklama</span><input name="description" value="${esc(s.description || '')}" maxlength="120"></label>
    </div>
    <div class="card-foot"><div style="display:flex;gap:1.2rem;flex-wrap:wrap"><label class="chk"><input type="checkbox" name="active" ${s.active !== false ? 'checked' : ''}> Sitede göster</label><label class="chk"><input type="checkbox" name="featured" ${s.featured ? 'checked' : ''}> "Paket" etiketi</label></div><button class="btn btn-brass btn-sm" type="submit">Kaydet</button></div>
  </form>`;
  v.innerHTML = `<div class="toolbar"><h2>Hizmetler</h2><button class="btn btn-brass" type="button" id="newS">+ Yeni hizmet</button></div>
    <p class="hint">Süreler 15 dakikanın katı olmalı. Kaldırmak yerine "Sitede göster" işaretini kaldırın; eski randevular bozulmaz.</p>
    <div class="cards" id="sCards">${D.services.map(card).join('')}</div>`;
  const bind = f => f.onsubmit = async ev => {
    ev.preventDefault();
    const g = n => f.elements[n];
    const row = { name: g('name').value.trim(), description: g('description').value.trim(), minutes: +g('minutes').value, price: +g('price').value, sort: +g('sort').value, active: g('active').checked, featured: g('featured').checked };
    if (row.name.length < 2) return toast('Hizmet adını yazın.', true);
    if (!(row.minutes > 0) || row.minutes % 15) return toast('Süre 15 dakikanın katı olmalı.', true);
    if (!(row.price >= 0)) return toast('Fiyatı kontrol edin.', true);
    const id = f.dataset.id;
    const { error } = id ? await sb.from('services').update(row).eq('id', id) : await sb.from('services').insert({ id: slug(row.name) || 'hizmet-' + Date.now(), ...row });
    if (error) return toast(dbErr(error), true);
    await loadRef(); toast('Kaydedildi.'); viewServices(v);
  };
  $$('#sCards form', v).forEach(bind);
  $('#newS').onclick = () => { const w = document.createElement('div'); w.innerHTML = card({ active: true, sort: D.services.length + 1 }); const f = w.firstElementChild; $('#sCards').prepend(f); bind(f); f.elements.name.focus(); };
}

// ---------- ustalar ----------
function viewStaff(v) {
  const card = s => `<form class="card ${s.active === false ? 'off' : ''}" data-id="${esc(s.id || '')}" novalidate>
    <div class="grid">
      <label class="f wide"><span>Ad soyad</span><input name="name" value="${esc(s.name || '')}" maxlength="60" required></label>
      <label class="f"><span>Unvan</span><input name="role" value="${esc(s.role || 'Usta')}" maxlength="40"></label>
      <label class="f"><span>Deneyim (yıl)</span><input name="years" type="number" min="0" value="${s.years ?? 0}"></label>
      <label class="f"><span>Sıra</span><input name="sort" type="number" value="${s.sort ?? 0}"></label>
      <label class="f wide"><span>Kısa tanıtım</span><input name="bio" value="${esc(s.bio || '')}" maxlength="140"></label>
      <label class="f wide"><span>Uzmanlıklar (virgülle)</span><input name="tags" value="${esc((s.tags || []).join(', '))}" maxlength="120"></label>
    </div>
    <div class="card-foot"><label class="chk"><input type="checkbox" name="active" ${s.active !== false ? 'checked' : ''}> Randevu alıyor</label><button class="btn btn-brass btn-sm" type="submit">Kaydet</button></div>
  </form>`;
  v.innerHTML = `<div class="toolbar"><h2>Ustalar</h2><button class="btn btn-brass" type="button" id="newU">+ Yeni usta</button></div>
    <p class="hint">Ayrılan bir ustayı silmek yerine "Randevu alıyor" işaretini kaldırın.</p>
    <div class="cards" id="uCards">${D.staff.map(card).join('')}</div>`;
  const bind = f => f.onsubmit = async ev => {
    ev.preventDefault();
    const g = n => f.elements[n];
    const row = { name: g('name').value.trim(), role: g('role').value.trim() || 'Usta', years: +g('years').value || 0, sort: +g('sort').value || 0, bio: g('bio').value.trim(), tags: g('tags').value.split(',').map(x => x.trim()).filter(Boolean).slice(0, 6), active: g('active').checked };
    if (row.name.length < 2) return toast('Ustanın adını yazın.', true);
    const id = f.dataset.id;
    const { error } = id ? await sb.from('staff').update(row).eq('id', id) : await sb.from('staff').insert({ id: slug(row.name.split(' ')[0]) + '-' + Math.random().toString(36).slice(2, 5), ...row });
    if (error) return toast(dbErr(error), true);
    await loadRef(); toast('Kaydedildi.'); viewStaff(v);
  };
  $$('#uCards form', v).forEach(bind);
  $('#newU').onclick = () => { const w = document.createElement('div'); w.innerHTML = card({ active: true, sort: D.staff.length + 1 }); const f = w.firstElementChild; $('#uCards').prepend(f); bind(f); f.elements.name.focus(); };
}

// ---------- çalışma saatleri ----------
function viewHours(v) {
  const row = d => {
    const h = D.hours[d] || { weekday: d, closed: true, open_min: 480, close_min: 1440 };
    return `<div class="hours-row" data-d="${d}">
      <div class="day">${DAYS_LONG[d]}</div>
      <label class="chk"><input type="checkbox" name="closed" ${h.closed ? 'checked' : ''}> Kapalı</label>
      <label class="f"><span>Açılış</span><select name="open">${timeOpts(0, 1410, 30, h.open_min)}</select></label>
      <label class="f"><span>Kapanış</span><select name="close">${timeOpts(30, 1440, 30, h.close_min)}</select></label>
      <label class="f"><span>Mola başı</span><select name="bs"><option value="">Yok</option>${timeOpts(0, 1425, 15, h.break_start)}</select></label>
      <label class="f"><span>Mola sonu</span><select name="be"><option value="">Yok</option>${timeOpts(15, 1440, 15, h.break_end)}</select></label>
    </div>`;
  };
  v.innerHTML = `<div class="toolbar"><h2>Çalışma saatleri</h2><button class="btn btn-brass" type="button" id="saveH">Kaydet</button></div>
    <p class="hint">Sitedeki boş saatler bu ayarlara göre hesaplanır. Tek seferlik kapanışlar için "İzin ve kapanış" sekmesini kullanın.</p>
    ${[1, 2, 3, 4, 5, 6, 0].map(row).join('')}`;
  $('#saveH').onclick = async () => {
    const rows = $$('.hours-row', v).map(r => {
      const g = n => r.querySelector(`[name=${n}]`);
      const bs = g('bs').value === '' ? null : +g('bs').value, be = g('be').value === '' ? null : +g('be').value;
      return { weekday: +r.dataset.d, closed: g('closed').checked, open_min: +g('open').value, close_min: +g('close').value, break_start: bs, break_end: be };
    });
    for (const r of rows) {
      if (r.closed) continue;
      if (r.open_min >= r.close_min) return toast(`${DAYS_LONG[r.weekday]}: kapanış açılıştan sonra olmalı.`, true);
      if ((r.break_start == null) !== (r.break_end == null)) return toast(`${DAYS_LONG[r.weekday]}: mola başı ve sonunu birlikte seçin.`, true);
      if (r.break_start != null && r.break_start >= r.break_end) return toast(`${DAYS_LONG[r.weekday]}: mola sonu başından sonra olmalı.`, true);
    }
    $('#saveH').disabled = true;
    const results = await Promise.all(rows.map(({ weekday, ...rest }) => sb.from('business_hours').update(rest).eq('weekday', weekday)));
    $('#saveH').disabled = false;
    const bad = results.find(r => r.error);
    if (bad) return toast(dbErr(bad.error), true);
    await loadRef(); toast('Çalışma saatleri kaydedildi.');
  };
}

// ---------- başlat ----------
(async function boot() {
  const { data } = await sb.auth.getSession();
  if (!data.session) return renderLogin();
  user = data.session.user;
  enter();
})();
sb.auth.onAuthStateChange((ev, s) => { if (ev === 'SIGNED_OUT' && $('#view')) renderLogin(); if (s) user = s.user; });
