// Masaustu Outlook icin Word (.docx) imza dosyasi: kullanicinin hazirladigi STS-E-posta-Imzasi-2.docx
// sablonunun calisan bilgileriyle doldurulmus hali. Word'den kopyalanan imza Outlook imza kutusuna
// dogru bicimle yapisir (tarayici HTML'inin aksine).
import JSZip from 'jszip';
import { DOCX_TEMPLATE_B64 } from './signatureDocxTemplate.js';
import { DEFAULT_COMPANY } from './signature.js';

const X = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const telDigits = (p) => String(p || '').replace(/[^\d+]/g, '');

// Sablondaki sabit metinler (degistirilecek yerler)
const T = {
  nameBoth: 'Ahmet Burak URAL / Урал Ахмет Бурак',
  nameRuRun: '  /  Урал Ахмет Бурак',
  nameLat: 'Ahmet Burak URAL',
  titleBoth: 'Kıdemli Sistem Yöneticisi / Ведущий системный администратор',
  titleTr: 'Kıdemli Sistem Yöneticisi',
  titleRu: ' / Ведущий системный администратор',
  phone: '+90 (555) 866-48-25',
  telRel: 'tel:+905558664825',
  email: 'bb_ahmet@sts-org.com',
  mailRel: 'mailto:bb_ahmet@sts-org.com',
  cName: 'Sovremenniye Truboprovodniye Sistemleri Ltd. Şti.',
  cL1: 'Merkezi Rusya Federasyonu, Mersin Merkez Şubesi',
  cL2: 'Pazarkaşı Mah. 348 Sk. Vizyon Plaza No: 1/20, Silifke / Mersin',
  cPhone: '+90 (555) 618-11-47',
  cTelRel: 'tel:+905556181147',
  cTax: 'Silifke V.D. 775 098 62 26'
};
const SEP = '   |   ';

const rep = (s, a, b) => s.split(a).join(b);

// literal'i iceren paragrafi (<w:p>...</w:p>) siler
function removeParagraphsWith(xml, lit) {
  let i;
  while ((i = xml.indexOf(lit)) !== -1) {
    const st = xml.lastIndexOf('<w:p>', i);
    const en = xml.indexOf('</w:p>', i) + 6;
    xml = xml.slice(0, st) + xml.slice(en);
  }
  return xml;
}

// Telefon (veya e-posta) bos ise onun baglantisini ve yanindaki ayraci cikarir
function removeContact(xml, lit, kind) {
  let from = 0, i;
  while ((i = xml.indexOf(lit, from)) !== -1) {
    const hs = xml.lastIndexOf('<w:hyperlink', i);
    const he = xml.indexOf('</w:hyperlink>', i) + '</w:hyperlink>'.length;
    let s = hs, e = he;
    if (kind === 'phone') { // sonraki ayrac kosusunu da al
      const m = xml.slice(he).match(/^<w:r>(?:(?!<\/w:r>).)*?<w:t xml:space="preserve">   \|   <\/w:t><\/w:r>/s);
      if (m) e = he + m[0].length;
    } else { // e-posta: onceki ayrac kosusunu da al
      const before = xml.slice(0, hs);
      const k = before.lastIndexOf('<w:r>');
      if (k !== -1 && before.slice(k).includes('   |   </w:t>')) s = k;
    }
    xml = xml.slice(0, s) + xml.slice(e);
    from = s;
  }
  return xml;
}

export async function buildSignatureDocx(f, company = DEFAULT_COMPANY, outType = 'blob') {
  const zip = await JSZip.loadAsync(DOCX_TEMPLATE_B64, { base64: true });
  let doc = await zip.file('word/document.xml').async('string');
  let rels = await zip.file('word/_rels/document.xml.rels').async('string');

  // Ad
  const nameLat = X(f.nameLat), nameRu = X(f.nameRu);
  doc = rep(doc, T.nameBoth, nameRu ? `${nameLat} / ${nameRu}` : nameLat);
  doc = rep(doc, T.nameRuRun, nameRu ? `  /  ${nameRu}` : '');
  doc = rep(doc, T.nameLat, nameLat);

  // Unvan: "TR / RU" ya da tek parca
  const title = String(f.title || '').trim();
  if (!title) {
    doc = removeParagraphsWith(doc, T.titleTr);
  } else {
    const m = title.match(/^(.*?)\s*\/\s*(.+)$/);
    const tr = X(m ? m[1] : title), ru = m ? X(m[2]) : '';
    doc = rep(doc, T.titleBoth, ru ? `${tr} / ${ru}` : tr);
    doc = rep(doc, T.titleTr, tr);
    doc = rep(doc, T.titleRu, ru ? ` / ${ru}` : '');
  }

  // Telefon / e-posta
  if (!String(f.phone || '').trim()) doc = removeContact(doc, T.phone, 'phone');
  else {
    doc = rep(doc, T.phone, X(f.phone));
    rels = rep(rels, T.telRel, 'tel:' + X(telDigits(f.phone)));
  }
  if (!String(f.email || '').trim()) doc = removeContact(doc, T.email, 'email');
  else {
    doc = rep(doc, T.email, X(f.email));
    rels = rep(rels, T.mailRel, 'mailto:' + X(f.email));
  }

  // Sirket blogu
  const c = company || DEFAULT_COMPANY;
  doc = rep(doc, T.cName, X(c.name));
  doc = rep(doc, T.cL1, X(c.line1));
  doc = rep(doc, T.cL2, X(c.line2));
  doc = rep(doc, T.cPhone, X(c.phone));
  rels = rep(rels, T.cTelRel, 'tel:' + X(telDigits(c.phone)));
  doc = rep(doc, T.cTax, X(c.tax));

  zip.file('word/document.xml', doc);
  zip.file('word/_rels/document.xml.rels', rels);
  return zip.generateAsync({ type: outType, mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', compression: 'DEFLATE' });
}
