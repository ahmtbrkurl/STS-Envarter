// Outlook Web e-posta imzasi uretici - STS-Web-Imzasi.html sablonunun calisan verisiyle dolan hali.
import { SIGNATURE_LOGO } from './signatureLogo.js';
import { toAsciiChars, splitNameParts } from './exportUtils.js';
import { validEmails } from './employeeScopes.js';

// Sirket alt blogu (sablondaki sabit bilgiler) - arayuzde duzenlenebilir.
export const DEFAULT_COMPANY = {
  name: 'Sovremenniye Truboprovodniye Sistemleri Ltd. Şti.',
  line1: 'Merkezi Rusya Federasyonu, Mersin Merkez Şubesi',
  line2: 'Pazarkaşı Mah. 348 Sk. Vizyon Plaza No: 1/20, Silifke / Mersin',
  phone: '+90 (555) 618-11-47',
  tax: 'Silifke V.D. 775 098 62 26'
};

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const hasCyr = (s) => /[\u0400-\u04FF]/.test(s);
const cap = (w) => (w ? w.charAt(0).toLocaleUpperCase('tr') + w.slice(1).toLocaleLowerCase('tr') : w);

// Turkce (Latin) ad -> Rusca yazim. Yaklasik bir cevirir; arayuzde duzeltilebilir.
const VOW = 'aeıioöuüAEIİOÖUÜ';
function trToRu(word) {
  const w = word.toLocaleLowerCase('tr');
  let out = '';
  for (let i = 0; i < w.length; i++) {
    const c = w[i], n = w[i + 1];
    const prevVowel = i > 0 && VOW.includes(w[i - 1]);
    if (c === 'y' && n && 'auoe'.includes(n)) { out += { a: 'я', u: 'ю', o: 'ё', e: 'е' }[n]; i++; continue; }
    switch (c) {
      case 'a': out += 'а'; break; case 'b': out += 'б'; break; case 'c': out += 'дж'; break; case 'ç': out += 'ч'; break;
      case 'd': out += 'д'; break; case 'e': out += (i === 0 || prevVowel) ? 'э' : 'е'; break; case 'f': out += 'ф'; break;
      case 'g': out += 'г'; break; case 'ğ': out += 'г'; break; case 'h': out += 'х'; break; case 'ı': out += 'ы'; break;
      case 'i': out += 'и'; break; case 'j': out += 'ж'; break; case 'k': out += 'к'; break; case 'l': out += 'л'; break;
      case 'm': out += 'м'; break; case 'n': out += 'н'; break; case 'o': out += 'о'; break; case 'ö': out += 'ё'; break;
      case 'p': out += 'п'; break; case 'r': out += 'р'; break; case 's': out += 'с'; break; case 'ş': out += 'ш'; break;
      case 't': out += 'т'; break; case 'u': out += 'у'; break; case 'ü': out += 'ю'; break; case 'v': out += 'в'; break;
      case 'y': out += 'й'; break; case 'z': out += 'з'; break; case 'x': out += 'кс'; break; case 'w': out += 'в'; break;
      case 'q': out += 'к'; break;
      default: out += c;
    }
  }
  return cap(out);
}

// Calisan kaydindan imza alanlarinin on degerleri.
export function signatureDefaults(emp) {
  const ad = String((emp && emp.AdSoyad) || '').trim();
  const { first, last } = splitNameParts(ad);
  let nameLat, nameRu;
  if (hasCyr(ad)) {
    // Kayit Rusca: Latin yazimi harf cevirisiyle, Rusca satir "Soyad Ad" sirasinda
    nameRu = [cap(last), ...first.split(/\s+/).map(cap)].filter(Boolean).join(' ');
    nameLat = [...first.split(/\s+/).map((x) => cap(toAsciiChars(x))), toAsciiChars(last).toUpperCase()].filter(Boolean).join(' ');
  } else {
    nameLat = [...first.split(/\s+/).map(cap), String(last).toLocaleUpperCase('tr')].filter(Boolean).join(' ');
    nameRu = [trToRu(last), ...first.split(/\s+/).filter(Boolean).map(trToRu)].filter(Boolean).join(' ');
  }
  return {
    nameLat,
    nameRu,
    title: String((emp && emp.Unvan) || '').trim(),
    phone: formatPhone((emp && emp.Telefon) || ''),
    email: (validEmails(emp && emp.Email)[0]) || ''
  };
}

const telHref = (p) => 'tel:' + String(p).replace(/[^\d+]/g, '');

// Unvan "TR / RU" ise sablondaki gibi yalnizca Turkce kisim kalin
function titleHtml(t, st) {
  const v = String(t || '').trim();
  if (!v) return '';
  const m = v.match(/^(.*?)\s*\/\s*(.+)$/);
  if (!m) return `<span style="${st}"><b>${esc(v)}</b></span><br>`;
  return `<span style="${st}"><b>${esc(m[1])}</b> / ${esc(m[2])}</span><br>`;
}

// Telefonu "+90 (5XX) XXX-XX-XX" bicimine getirir (yalnizca net Turkiye numaralarinda); digerlerine dokunmaz.
export function formatPhone(raw) {
  const v = String(raw || '').trim();
  const d = v.replace(/\D/g, '');
  let n = '';
  if (/^905\d{9}$/.test(d)) n = d.slice(2);
  else if (/^05\d{9}$/.test(d)) n = d.slice(1);
  else if (/^5\d{9}$/.test(d)) n = d;
  if (!n) return v;
  return `+90 (${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6, 8)}-${n.slice(8, 10)}`;
}

// Outlook'a yapistirilacak imza HTML'i (sablonla birebir ayni yapi ve stiller).
export function buildSignatureHtml(f, company = DEFAULT_COMPANY) {
  // Word tabanli istemciler (masaustu Outlook) td/div stillerini ve display:block'u her zaman uygulamaz:
  // bu yuzden her metin parcasi kendi font/renk/boyut stilini tasir, logo ayri bir satirda durur.
  const FF = 'font-family:Calibri,Arial,sans-serif;';
  const big = `${FF}font-size:10.5pt;line-height:1.35;color:#10263d;`;
  const small = `${FF}font-size:9pt;line-height:1.35;color:#5a6b7a;`;
  const sep = (st) => `<span style="${st}"><span style="color:#e64b12"><b>&nbsp;&nbsp;|&nbsp;&nbsp;</b></span></span>`;
  const link = (href, text, st) => `<a href="${esc(href)}" style="${st}text-decoration:none"><span style="${st}text-decoration:none">${esc(text)}</span></a>`;
  const nameRu = f.nameRu ? `<span style="${FF}font-size:11pt;color:#5a6b7a">&nbsp;&nbsp;/&nbsp;&nbsp;${esc(f.nameRu)}</span>` : '';
  const contact = [f.phone ? link(telHref(f.phone), f.phone, big) : '', f.email ? link('mailto:' + f.email, f.email, big) : ''].filter(Boolean).join(sep(big));
  const c = company;
  return `<div style="${FF}font-size:11pt;color:#10263d;margin:0 0 8px 0"><span style="${FF}font-size:11pt;color:#10263d">Saygılarımla / С уважением,</span></div>
<table cellpadding="0" cellspacing="0" border="0" width="480" style="width:480px;border-collapse:collapse"><tbody>
<tr><td style="${big}padding:0 0 9px 0"><span style="${FF}font-size:14pt;color:#10263d"><b>${esc(f.nameLat)}</b></span>${nameRu}<br>${titleHtml(f.title, big)}${contact}</td></tr>
<tr><td style="padding:10px 0 6px 0;border-top:2px solid #e64b12"><img src="${SIGNATURE_LOGO}" width="140" height="34" alt="STS" border="0" hspace="0" vspace="0" style="width:140px;height:34px;border:0;margin:0"></td></tr>
<tr><td style="${small}padding:0"><span style="${small}"><b style="color:#10263d">${esc(c.name)}</b><br>${esc(c.line1)}<br>${esc(c.line2)}<br>Tel. / Тел.: ${link(telHref(c.phone), c.phone, small)}</span>${sep(small)}<span style="${small}">${esc(c.tax)}</span></td></tr>
</tbody></table>`;
}

// Kisiye e-postayla gonderilecek tek dosyalik sayfa: kisi dosyayi acip "Imzayi kopyala"ya basar, Outlook Web'e yapistirir.
export function buildSignaturePage(f, company = DEFAULT_COMPANY) {
  const sig = buildSignatureHtml(f, company);
  return `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>STS Web İmzası</title><style>
body{margin:0;font:17px/1.5 Calibri,Arial,sans-serif;color:#10263d;background:#eaf1f6}main{max-width:640px;margin:0 auto;padding:36px 20px}h1{font-size:26px;margin:0 0 18px}
#kap{background:#fff;padding:26px;overflow-x:auto}button{font:inherit;font-weight:700;font-size:18px;margin:18px 0 6px;padding:13px 30px;border:0;background:#c8410f;color:#fff;cursor:pointer}button:hover{background:#a8330a}button:focus-visible{outline:3px solid #2f7fc4;outline-offset:2px}
#d{min-height:26px;font-weight:700;color:#157354;margin:0 0 14px}ol{padding-left:22px;margin:0}li{margin:6px 0}</style></head><body><main>
<h1>Outlook Web İmzası</h1><div id="kap">${sig}</div><button type="button" id="k">İmzayı kopyala</button><p id="d" role="status"></p>
<ol><li>“İmzayı kopyala” düğmesine basın.</li><li>Outlook Web’de E-posta imzası kutusuna tıklayın, Ctrl+A ve Delete ile eskisini silin.</li><li>Ctrl+V ile yapıştırın, “Oluşturduğum yeni iletilere imzamı otomatik olarak ekle” kutusunu işaretleyip Kaydet’e basın.</li></ol>
</main><script>
var K=document.getElementById('kap'),D=document.getElementById('d');
document.getElementById('k').onclick=function(){var ok=false;var r=document.createRange();r.selectNodeContents(K);var s=getSelection();s.removeAllRanges();s.addRange(r);try{ok=document.execCommand('copy')}catch(x){}
if(ok){D.textContent='Kopyalandı. Outlook Web’e yapıştırabilirsiniz.'}else{D.textContent='İmza seçildi, Ctrl+C ile kopyalayın.'}};
</script></body></html>`;
}

// Panoya kopyalar. node: imzayi iceren eleman (iframe icinde olabilir). Once tarayicinin KENDI kopyalamasi
// (secili alan - Ctrl+C ile ayni, stiller satir ici gelir); olmazsa ham HTML'i panoya yazar.
export function copySignatureRich(node, html) {
  const doc = node.ownerDocument;
  const win = doc.defaultView;
  try { win.focus(); } catch { /* sessizce gec */ }
  const sel = win.getSelection();
  const range = doc.createRange();
  range.selectNodeContents(node);
  sel.removeAllRanges();
  sel.addRange(range);
  let ok = false;
  try { ok = doc.execCommand('copy'); } catch { ok = false; }
  if (!ok) {
    const handler = (e) => { e.clipboardData.setData('text/html', html); e.clipboardData.setData('text/plain', node.innerText); e.preventDefault(); ok = true; };
    doc.addEventListener('copy', handler);
    try { doc.execCommand('copy'); } catch { /* sessizce gec */ }
    doc.removeEventListener('copy', handler);
  }
  return ok;
}
