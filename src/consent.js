// Çerez bildirimi. Sitede analiz ya da pazarlama kodu yok; yalnız zorunlu tarayıcı kaydı var,
// bu yüzden onay istenmez, tek satırlık bilgi gösterilir.
// İleride analiz/pazarlama aracı eklenirse önce burada izin seçeneği (ve iki metin) geri gelmeli.
import './consent.css';

const KEY = 'kervan-consent';
export const CONSENT_VERSION = '2026-11-28';

function seen() {
  try { return JSON.parse(localStorage.getItem(KEY) || 'null')?.version === CONSENT_VERSION; }
  catch (e) { return false; /* depolama kapalı olabilir */ }
}

let panel;
function build() {
  panel = document.createElement('section');
  panel.className = 'cc';
  panel.setAttribute('aria-label', 'Çerez bildirimi');
  panel.innerHTML = `<div class="cc-in"><p>Yalnız zorunlu kayıt kullanılır. <a href="cerez-politikasi.html">Ayrıntı</a></p><button type="button" class="cc-btn">Tamam</button></div>`;
  document.body.appendChild(panel);
  panel.querySelector('button').onclick = () => {
    try { localStorage.setItem(KEY, JSON.stringify({ version: CONSENT_VERSION, necessary: true, at: new Date().toISOString() })); }
    catch (e) { /* yine de bu oturum için kapanır */ }
    panel.hidden = true; document.body.classList.remove('cc-open');
  };
}

function open() {
  if (!panel) build();
  panel.hidden = false;
  document.body.classList.add('cc-open');
}

export function initConsent() {
  if (!seen()) open();
  document.addEventListener('click', e => {
    if (e.target.closest('[data-consent-open]')) { e.preventDefault(); open(); }
  });
}
