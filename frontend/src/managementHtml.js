// Yonetim Raporu (HTML) uretici: canli verilerden (Calisanlar, Envanter, Ihtiyaclar,
// Faturalar) tek dosyalik, PIN ile SIFRELI bir HTML rapor olusturur.
//  - Veri AES-GCM ile sifrelenir; anahtar PIN'den PBKDF2(SHA-256) ile turetilir.
//  - Sunucuya YALNIZCA PIN'den turetilen ikinci bir anahtarin (auth) SHA-256 hash'i
//    kaydedilir; PIN'in kendisi hicbir yerde saklanmaz.
//  - Rapordaki "IT'ye gonder" bu auth anahtariyla Apps Script'e istek yollar.
// reportTemplate.html icindeki acma kodu ile BIREBIR ayni sema kullanilir (iter/salt/iv).

import { amountsOf, isQuote } from './faturaUtils.js';

export const PBKDF2_ITER = 300000;

const MONTHS_TR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const MONTHS_RU = ['ЯНВАРЬ', 'ФЕВРАЛЬ', 'МАРТ', 'АПРЕЛЬ', 'МАЙ', 'ИЮНЬ', 'ИЮЛЬ', 'АВГУСТ', 'СЕНТЯБРЬ', 'ОКТЯБРЬ', 'НОЯБРЬ', 'ДЕКАБРЬ'];

function b64e(bytes) {
  let s = '';
  const arr = new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i += 0x8000) s += String.fromCharCode.apply(null, arr.subarray(i, i + 0x8000));
  return btoa(s);
}
const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');

export async function sha256Hex(text) {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

// 8 haneli, kriptografik rastgele PIN ("1234-5678" bicimi gosterim icin).
export function generatePin() {
  const buf = new Uint32Array(2);
  crypto.getRandomValues(buf);
  const digits = String(buf[0] % 10000).padStart(4, '0') + String(buf[1] % 10000).padStart(4, '0');
  return digits;
}
export const formatPin = (d) => d.slice(0, 4) + '-' + d.slice(4);

export function generateRaporId() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return 'RPR-' + [...b].map((x) => alphabet[x % alphabet.length]).join('');
}

async function kdf(pin, salt, bits) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITER }, k, bits);
}

// Raporun sonraki 12 ayi (planlanan ay secimi icin).
export function buildMonths(from = new Date()) {
  const out = [];
  for (let i = 0; i < 12; i++) {
    const d = new Date(from.getFullYear(), from.getMonth() + i, 1);
    const y = d.getFullYear(), m = d.getMonth();
    out.push({ v: `${y}-${String(m + 1).padStart(2, '0')}`, t: `${y} ${MONTHS_TR[m]}`, l: `${y} ${MONTHS_TR[m].toLocaleUpperCase('tr-TR')} / ${MONTHS_RU[m]} ${y}` });
  }
  return out;
}

// ---- Veri donusumu (yonetim raporunun PEOPLE/ASSETS/NEEDS yapisi) ----
const s = (x) => (x === undefined || x === null ? '' : String(x)).trim();
const trPart = (d) => { const v = s(d); return v.includes('/') ? v.split('/').pop().trim() : v; };
const links = (x) => s(x).split(/[,\n]/).map((u) => u.trim()).filter((u) => /^https?:\/\//.test(u));
const numv = (x) => { const n = Number(x); return Number.isFinite(n) ? n : 0; };
const isoDate = (x) => { const m = s(x).match(/^(\d{4}-\d{2}-\d{2})/); return m ? m[1] : s(x); };
const PC = ['Dizustu Bilgisayar', 'Masaustu Bilgisayar'];
const truthy = (v) => !!v && String(v).toLowerCase() !== 'false';

export function buildReportData({ employees, inventory, needs, faturalar, sarf }) {
  const faturaById = {};
  (faturalar || []).forEach((f) => { faturaById[f.ID] = f; });
  const people = {};
  employees.forEach((e) => {
    if (!e.AdSoyad) return;
    people[e.AdSoyad] = {
      n: e.AdSoyad, dept: trPart(e.Departman), title: trPart(e.Unvan), firma: s(e.Firma) || 'STS-Akkuyu', durum: s(e.AktifMi),
      muaf: truthy(e.ITMuaf), muafcat: s(e.MuafKategoriler).split(',').map((x) => x.trim()).filter(Boolean), frm: links(e.TeslimFormLink),
      dev: [], locs: [], sicil: s(e.SicilNo)
    };
  });
  const assets = inventory.map((e) => {
    const who = s(e.AtananKisi);
    const price = numv(e.Fiyat), cur = s(e.ParaBirimi) || 'TRY';
    const a = {
      id: e.ID, cat: s(e.Kategori), m: (s(e.Marka) + ' ' + s(e.Model)).trim(), sn: s(e.SeriNo), st: s(e.Durum), loc: s(e.Lokasyon) || 'Belirsiz', who,
      sup: s(e.Tedarikci), buy: isoDate(e.SatinAlmaTarihi), war: isoDate(e.GarantiBitisTarihi), price, cur, usd: Math.round(numv(e.FiyatUSD)),
      inv: links(e.FaturaLink), pro: links(e.ProformaLink), irs: links(e.IrsaliyeLink), nt: links(e.NotLink), fid: s(e.FaturaID), frm: people[who] ? people[who].frm : []
    };
    if (people[who]) {
      people[who].dev.push({ id: a.id, cat: a.cat, m: a.m });
      if (!people[who].locs.includes(a.loc)) people[who].locs.push(a.loc);
    }
    return a;
  });
  Object.values(people).forEach((p) => {
    const cnt = {};
    p.dev.forEach((d) => { cnt[d.cat] = (cnt[d.cat] || 0) + 1; });
    p.pc = PC.reduce((x, c) => x + (cnt[c] || 0), 0);
    p.mon = cnt.Monitor || 0;
    // Eksik ekipman kapsami: uygulamadaki yonetim raporu / pano ile AYNI kural.
    const scope = (p.durum === 'Aktif' || p.durum === 'Beklemede') && !p.muaf && (!p.firma || p.firma.indexOf('STS-Akkuyu') === 0);
    if (p.pc === 0 && (!scope || p.muafcat.includes('Bilgisayar'))) p.pc = -1;
    if (p.mon === 0 && (!scope || p.muafcat.includes('Monitor'))) p.mon = -1;
    p.loc = p.locs[0] || '';
    p.forms = p.frm.length;
    delete p.muafcat; delete p.muaf;
  });
  const assetFid = {};
  inventory.forEach((e) => { if (s(e.FaturaID)) assetFid[s(e.ID)] = s(e.FaturaID); });
  const needRows = needs.map((n) => {
    // Satirin kendi faturasi yoksa karsilandigi cihazin faturasi gecerli.
    const cur = s(n.ParaBirimi) || 'TRY', f = faturaById[s(n.FaturaID) || assetFid[s(n.BaglantiliVarlikID)] || ''];
    return {
      id: n.ID, who: s(n.PersonelAdi), dep: trPart(n.Departman) || 'Belirtilmemiş', cat: s(n.Kategori),
      item: [s(n.Marka), s(n.MalzemeAdi)].filter(Boolean).join(' ') || s(n.Aciklama), price: numv(n.Fiyat), cur,
      try: Math.round(numv(n.FiyatTRY) || (cur === 'TRY' ? numv(n.Fiyat) : 0)), st: s(n.Durum), plan: isoDate(n.PlanlananTarih), ord: isoDate(n.SiparisTarihi),
      sup: s(n.Tedarikci), pri: s(n.Oncelik), pay: f ? (s(f.OdemeDurumu) || s(n.OdemeDurumu)) : s(n.OdemeDurumu), cargo: s(n.KargoFirmasi), asset: s(n.BaglantiliVarlikID),
      // Teklif Fiyat kaydi = proforma: belgesi proforma listesine gider, fatura/fatura no bos kalir.
      prof: links(n.ProformaLink).concat(f && isQuote(f) ? links(f.BelgeLink) : []), inv: f && !isQuote(f) ? links(f.BelgeLink) : [], invno: f && !isQuote(f) ? s(f.FaturaNo) : '', doc: []
    };
  });
  // Faturalar sayfasindaki kayitlar (Tutar KDV haric; KDV dahil ayrica hesaplanir)
  const cnt = {};
  assets.forEach((a) => { if (a.fid) cnt[a.fid] = (cnt[a.fid] || 0) + 1; });
  needs.forEach((n) => { const k = s(n.FaturaID); if (k) cnt[k] = (cnt[k] || 0) + 1; });
  (sarf || []).forEach((x) => { const k = s(x.FaturaID); if (k) cnt[k] = (cnt[k] || 0) + 1; });
  const FAT = (faturalar || []).map((f) => {
    const am = amountsOf(f);
    return {
      id: s(f.ID), no: s(f.FaturaNo), sup: s(f.Tedarikci), date: isoDate(f.FaturaTarihi), cur: s(f.ParaBirimi) || 'TRY',
      net: am ? am.net : 0, rate: am ? am.rate : 0, gross: am ? am.gross : 0, has: !!am,
      pay: s(f.OdemeDurumu) || 'Odenmedi', pdate: isoDate(f.OdemeTarihi), docs: links(f.BelgeLink), n: cnt[s(f.ID)] || 0
    };
  }).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return { PEOPLE: Object.values(people), ASSETS: assets, NEEDS: needRows, FAT };
}

function jsonForScript(obj) {
  // </script> kapanisini ve JS satir ayiricilarini (U+2028/2029) kacirir.
  return JSON.stringify(obj).replace(/</g, '\\u003c').replace(new RegExp('[' + String.fromCharCode(0x2028) + String.fromCharCode(0x2029) + ']', 'g'), (c) => '\\u' + c.charCodeAt(0).toString(16));
}

// template: reportTemplate.html metni. encrypted=true: PIN ile AES-GCM sifreli; false: sifresiz
// (veri duz, gonderme anahtari dosyada gomulu - kontrol sure/iptal/hiz siniri ile yapilir).
// rates: { USD: <TRY karsiligi> } - taslaktaki yaklasik butce hesabi icin (yoksa kurlar gosterilmez).
// Doner: { html, raporId, authHash, pin ('' sifresizde), expires, encrypted }
export async function buildManagementHtml({ template, data, endpoint, validDays = 30, encrypted = true, rates = null, now = new Date() }) {
  if (!endpoint || !/^https:\/\/script\.google\.com\//.test(endpoint)) {
    throw new Error('Gecerli bir Apps Script Web App adresi (https://script.google.com/...) gerekli.');
  }
  const raporId = generateRaporId();
  const expires = new Date(now.getTime() + validDays * 86400000);
  const expStr = `${expires.getFullYear()}-${String(expires.getMonth() + 1).padStart(2, '0')}-${String(expires.getDate()).padStart(2, '0')}`;
  const genStr = `${String(now.getDate()).padStart(2, '0')}.${String(now.getMonth() + 1).padStart(2, '0')}.${now.getFullYear()}`;
  const usd = rates && Number(rates.USD) > 0 ? Number(rates.USD) : 0;
  const payload = { PEOPLE: data.PEOPLE, ASSETS: data.ASSETS, NEEDS: data.NEEDS, FAT: data.FAT || [], months: buildMonths(now), rates: usd ? { USD: usd } : {} };
  const plain = new TextEncoder().encode(JSON.stringify(payload));
  let meta, cipher, pin = '', authHash;
  if (encrypted) {
    pin = generatePin();
    const saltEnc = crypto.getRandomValues(new Uint8Array(16));
    const saltAuth = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await crypto.subtle.importKey('raw', await kdf(pin, saltEnc, 256), 'AES-GCM', false, ['encrypt']);
    cipher = b64e(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
    const auth = hex(await kdf(pin, saltAuth, 256));
    authHash = await sha256Hex(auth);
    meta = { v: 1, enc: true, raporId, endpoint, expires: expStr, generated: genStr, iter: PBKDF2_ITER, saltEnc: b64e(saltEnc), saltAuth: b64e(saltAuth), iv: b64e(iv) };
  } else {
    const authToken = hex(crypto.getRandomValues(new Uint8Array(32)));
    cipher = b64e(plain);
    authHash = await sha256Hex(authToken);
    meta = { v: 1, enc: false, raporId, endpoint, expires: expStr, generated: genStr, authToken };
  }
  const html = template.replace('__META_JSON__', () => jsonForScript(meta)).replace('__CIPHER_B64__', () => cipher);
  return { html, raporId, authHash, pin, expires: expStr, encrypted };
}
