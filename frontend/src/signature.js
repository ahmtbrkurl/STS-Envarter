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
function titleHtml(t) {
  const v = String(t || '').trim();
  if (!v) return '';
  const m = v.match(/^(.*?)\s*\/\s*(.+)$/);
  return m ? `<b>${esc(m[1])}</b> / ${esc(m[2])}<br>` : `<b>${esc(v)}</b><br>`;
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
  const sep = '<span style="color:#e64b12"><b>&nbsp;&nbsp;|&nbsp;&nbsp;</b></span>';
  const link = (href, text, pt) => `<a href="${esc(href)}" style="font-family:Calibri,Arial,sans-serif;font-size:${pt}pt;color:#10263d;text-decoration:none"><span style="color:#10263d;text-decoration:none">${esc(text)}</span></a>`;
  const nameRu = f.nameRu ? `<span style="font-size:11pt;color:#5a6b7a">&nbsp;&nbsp;/&nbsp;&nbsp;${esc(f.nameRu)}</span>` : '';
  const contact = [f.phone ? link(telHref(f.phone), f.phone, 10.5) : '', f.email ? link('mailto:' + f.email, f.email, 10.5) : ''].filter(Boolean).join(sep);
  const c = company;
  const compPhone = `<a href="${esc(telHref(c.phone))}" style="font-family:Calibri,Arial,sans-serif;font-size:9pt;color:#5a6b7a;text-decoration:none"><span style="color:#5a6b7a;text-decoration:none">${esc(c.phone)}</span></a>`;
  return `<div style="font-family:Calibri,Arial,sans-serif;font-size:11pt;color:#10263d;margin:0 0 8px 0">Saygılarımla / С уважением,</div>
<table cellpadding="0" cellspacing="0" border="0" width="480" style="width:480px;border-collapse:collapse"><tbody>
<tr><td style="font-family:Calibri,Arial,sans-serif;padding:0 0 9px 0;font-size:10.5pt;line-height:1.35;color:#10263d"><span style="font-size:14pt;color:#10263d"><b>${esc(f.nameLat)}</b></span>${nameRu}<br>${titleHtml(f.title)}${contact}</td></tr>
<tr><td style="font-family:Calibri,Arial,sans-serif;padding:10px 0 0 0;border-top:2px solid #e64b12;font-size:9pt;line-height:1.35;color:#5a6b7a"><img src="${SIGNATURE_LOGO}" width="140" height="34" alt="STS" style="width:140px;height:34px;display:block;border:0;margin:0 0 6px 0"><b style="color:#10263d">${esc(c.name)}</b><br>${esc(c.line1)}<br>${esc(c.line2)}<br>Tel. / Тел.: ${compPhone}${sep}${esc(c.tax)}</td></tr>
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
document.getElementById('k').onclick=function(){var ok=false,f=function(e){e.clipboardData.setData('text/html',K.innerHTML);e.clipboardData.setData('text/plain',K.innerText);e.preventDefault();ok=true};document.addEventListener('copy',f);try{document.execCommand('copy')}catch(x){}document.removeEventListener('copy',f);
if(ok){D.textContent='Kopyalandı. Outlook Web’e yapıştırabilirsiniz.'}else{var r=document.createRange();r.selectNodeContents(K);var s=getSelection();s.removeAllRanges();s.addRange(r);D.textContent='İmza seçildi, Ctrl+C ile kopyalayın.'}};
</script></body></html>`;
}

// ---- Masaustu Outlook / Word'e yapistirmak icin HTML (panoya kopyalanir) ----
// Word, tarayici HTML'indeki miras alinan font/boyut/renk ve display:block'u uygulamaz. Bu yuzden burada her satir
// ayri <p>, her metin parcasi kendi Calibri/boyut/renk stilini tasir, logo kendi paragrafindadir (Word'un kendi
// urettigi imza duzenine yakin: bkz. STS-E-posta-Imzasi-2.docx).
const W = 'font-family:Calibri,sans-serif;mso-ascii-font-family:Calibri;mso-hansi-font-family:Calibri;mso-bidi-font-family:Calibri';
const wspan = (txt, pt, color, bold) => `<span style="${W};font-size:${pt}pt;color:${color};${bold ? 'font-weight:bold;' : ''}text-decoration:none;text-underline:none">${txt}</span>`;
const wp = (inner, after = 0) => `<p class="MsoNormal" style="margin:0cm 0cm ${after}pt 0cm;line-height:normal">${inner}</p>`;

export function buildSignatureWordHtml(f, company = DEFAULT_COMPANY) {
  const NAVY = '#10263D', GRAY = '#5A6B7A', ORG = '#E64B12';
  const sep = wspan('&nbsp;&nbsp;&nbsp;|&nbsp;&nbsp;&nbsp;', 10.5, ORG, true);
  const sepS = wspan('&nbsp;&nbsp;&nbsp;|&nbsp;&nbsp;&nbsp;', 9, ORG, true);
  const lnk = (href, txt, pt, color) => `<a href="${esc(href)}" style="text-decoration:none;text-underline:none">${wspan(esc(txt), pt, color)}</a>`;
  const c = company;

  let nameLine = wspan(esc(f.nameLat), 14, NAVY, true);
  if (f.nameRu) nameLine += wspan(`&nbsp;&nbsp;/&nbsp;&nbsp;${esc(f.nameRu)}`, 11, GRAY);

  let title = '';
  const tv = String(f.title || '').trim();
  if (tv) {
    const m = tv.match(/^(.*?)\s*\/\s*(.+)$/);
    title = m ? wspan(esc(m[1]), 10.5, NAVY, true) + wspan(` / ${esc(m[2])}`, 10.5, NAVY) : wspan(esc(tv), 10.5, NAVY, true);
  }
  const contact = [f.phone ? lnk(telHref(f.phone), f.phone, 10.5, NAVY) : '', f.email ? lnk('mailto:' + f.email, f.email, 10.5, NAVY) : ''].filter(Boolean).join(sep);

  const top = wp(nameLine) + (title ? wp(title) : '') + (contact ? wp(contact) : '');
  const bottom =
    wp(`<img src="${SIGNATURE_LOGO}" width="140" height="34" alt="STS" style="width:140px;height:34px;border:0">`, 4) +
    wp(wspan(esc(c.name), 9, NAVY, true)) +
    wp(wspan(esc(c.line1), 9, GRAY)) +
    wp(wspan(esc(c.line2), 9, GRAY)) +
    wp(wspan('Tel. / Тел.: ', 9, GRAY) + lnk(telHref(c.phone), c.phone, 9, GRAY) + sepS + wspan(esc(c.tax), 9, GRAY));

  return `<p class="MsoNormal" style="margin:0cm 0cm 7pt 0cm;line-height:normal">${wspan('Saygılarımla / С уважением,', 10.5, NAVY)}</p>` +
    `<table class="MsoNormalTable" border="0" cellspacing="0" cellpadding="0" width="467" style="width:350pt;border-collapse:collapse;mso-table-lspace:0;mso-table-rspace:0"><tbody>` +
    `<tr><td width="467" valign="top" style="width:350pt;padding:0cm 0cm 6pt 0cm">${top}</td></tr>` +
    `<tr><td width="467" valign="top" style="width:350pt;padding:7pt 0cm 0cm 0cm;border:none;border-top:solid ${ORG} 1.5pt">${bottom}</td></tr>` +
    `</tbody></table>`;
}

export function buildSignatureText(f, company = DEFAULT_COMPANY) {
  const c = company;
  return [
    'Saygılarımla / С уважением,',
    f.nameLat + (f.nameRu ? '  /  ' + f.nameRu : ''),
    String(f.title || '').trim(),
    [f.phone, f.email].filter(Boolean).join('   |   '),
    '', c.name, c.line1, c.line2, 'Tel. / Тел.: ' + c.phone + '   |   ' + c.tax
  ].filter((x, i, a) => x !== '' || a[i - 1] !== '').join('\n');
}
