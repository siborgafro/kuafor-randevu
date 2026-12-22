// Çerez ve gizlilik tercihi. İlk ziyarette alt panel olarak görünür; seçim yapılana kadar kapanmaz.
// "Yalnızca zorunlu" ve "Tümünü kabul et" eşit ağırlıkta sunulur (KVKK Çerez Rehberi).
// İleride eklenecek analiz/pazarlama kodları yalnızca onay varsa çalışmalıdır:
//   onConsent(c => { if (c.analytics) loadAnalytics(); });
import './consent.css';

const KEY = 'kervan-consent';
export const CONSENT_VERSION = '2026-11-28';

export function getConsent() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (v && v.version === CONSENT_VERSION) return v;
  } catch (e) { /* depolama kapalı olabilir */ }
  return null;
}

const listeners = [];
export function onConsent(fn) {
  listeners.push(fn);
  const c = getConsent(); if (c) fn(c);
}

function save({ analytics = false, marketing = false }) {
  const v = { version: CONSENT_VERSION, necessary: true, analytics: !!analytics, marketing: !!marketing, at: new Date().toISOString() };
  try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { /* yine de bu oturum için geçerli */ }
  window.kervanConsent = v;
  listeners.forEach(fn => { try { fn(v); } catch (e) { console.error(e); } });
  return v;
}

let panel;
function build() {
  panel = document.createElement('section');
  panel.className = 'cc';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-labelledby', 'ccTitle');
  panel.setAttribute('aria-describedby', 'ccText');
  panel.hidden = true;
  panel.innerHTML = `
    <div class="cc-in">
      <div class="cc-main">
        <h2 id="ccTitle">Gizliliğiniz</h2>
        <p id="ccText">Sitemizde yalnızca sitenin çalışması için gerekli kayıtları kullanıyoruz. İzin verirseniz ziyaret istatistikleri ve kampanya ölçümü için ek çerezler de kullanabiliriz; izin vermezseniz site aynı şekilde çalışır. Randevu alırken paylaştığınız bilgiler <a href="kvkk.html">KVKK Aydınlatma Metni</a>'ne göre işlenir. Ayrıntılar için <a href="cerez-politikasi.html">Çerez Politikası</a>.</p>
      </div>
      <div class="cc-prefs" id="ccPrefs" hidden>
        <label class="cc-row"><span><b>Zorunlu</b><small>Sitenin çalışması ve tercihinizin hatırlanması için gerekir.</small></span><input type="checkbox" checked disabled aria-label="Zorunlu çerezler her zaman açık"></label>
        <label class="cc-row"><span><b>Analiz</b><small>Sayfaların nasıl kullanıldığını anonim olarak ölçer.</small></span><input type="checkbox" id="ccAnalytics"></label>
        <label class="cc-row"><span><b>Pazarlama</b><small>Reklam ve kampanyaların etkisini ölçer.</small></span><input type="checkbox" id="ccMarketing"></label>
      </div>
      <div class="cc-actions">
        <button type="button" class="cc-link" id="ccMore" aria-expanded="false" aria-controls="ccPrefs">Tercihleri yönet</button>
        <button type="button" class="cc-btn" id="ccSave" hidden>Seçimimi kaydet</button>
        <button type="button" class="cc-btn" id="ccReject">Yalnızca zorunlu</button>
        <button type="button" class="cc-btn" id="ccAccept">Tümünü kabul et</button>
      </div>
    </div>`;
  document.body.appendChild(panel);
  const $ = s => panel.querySelector(s);
  const close = v => { panel.hidden = true; document.body.classList.remove('cc-open'); return v; };
  $('#ccAccept').onclick = () => close(save({ analytics: true, marketing: true }));
  $('#ccReject').onclick = () => close(save({}));
  $('#ccSave').onclick = () => close(save({ analytics: $('#ccAnalytics').checked, marketing: $('#ccMarketing').checked }));
  $('#ccMore').onclick = () => {
    const open = $('#ccPrefs').hidden;
    $('#ccPrefs').hidden = !open; $('#ccSave').hidden = !open;
    $('#ccMore').setAttribute('aria-expanded', open);
    $('#ccMore').textContent = open ? 'Tercihleri gizle' : 'Tercihleri yönet';
  };
}

export function openConsent(withPrefs) {
  if (!panel) build();
  const c = getConsent();
  panel.querySelector('#ccAnalytics').checked = !!c?.analytics;
  panel.querySelector('#ccMarketing').checked = !!c?.marketing;
  const prefsOpen = !panel.querySelector('#ccPrefs').hidden;
  if (withPrefs !== prefsOpen) panel.querySelector('#ccMore').click();
  panel.hidden = false;
  document.body.classList.add('cc-open');
}

export function initConsent() {
  const c = getConsent();
  if (c) window.kervanConsent = c;
  else openConsent(false);
  document.addEventListener('click', e => {
    if (e.target.closest('[data-consent-open]')) { e.preventDefault(); openConsent(true); }
  });
}
