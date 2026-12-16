// Fatura (Faturalar sayfasi), Ihtiyac Listesi ve Sarf siparisleri tarafindan
// ORTAK kullanilan kucuk yardimcilar - ayni mantik birden fazla dosyada
// kopyalanmasin diye burada toplandi.

// Backend'deki ODEME_DURUMU_OPTIONS ile ayni sabit secenekler.
export const ODEME_DURUMU_OPTIONS = ['TeklifFiyat', 'Odenmedi', 'KismenOdendi', 'Odendi', 'Iade', 'Iptal'];

export function odemeDurumuLabel(key, lang) {
  const map = {
    TeklifFiyat: { tr: 'Teklif Fiyat', ru: 'Ценовое предложение', en: 'Price Quote' },
    Odenmedi: { tr: 'Ödenmedi', ru: 'Не оплачено', en: 'Not Paid' },
    KismenOdendi: { tr: 'Kısmen Ödendi', ru: 'Частично оплачено', en: 'Partially Paid' },
    Odendi: { tr: 'Ödendi', ru: 'Оплачено', en: 'Paid' },
    Iade: { tr: 'İade', ru: 'Возврат', en: 'Refunded' },
    Iptal: { tr: 'İptal', ru: 'Отменено', en: 'Cancelled' }
  };
  return map[key]?.[lang] || map[key]?.tr || key;
}

export function odemeBadgeClass(key) {
  if (key === 'Odendi') return 'badge-accent';
  if (key === 'KismenOdendi') return 'badge-amber';
  if (key === 'TeklifFiyat') return 'badge-blue';
  if (key === 'Iade') return 'badge-purple';
  if (key === 'Iptal') return 'badge-gray';
  return 'badge-red'; // Odenmedi (ve bilinmeyen) = kirmizi
}

export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// "url1, url2" -> ['url1', 'url2']
export function splitLinks(s) {
  return String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
}

// Birden fazla link listesini tekrarsiz birlestirir.
export function mergeLinks(lists) {
  const out = [];
  (lists || []).forEach((s) => splitLinks(s).forEach((l) => { if (out.indexOf(l) === -1) out.push(l); }));
  return out;
}

// { 'FTR-0001': fatura, ... }
export function buildFaturaMap(faturalar) {
  const map = {};
  (faturalar || []).forEach((f) => { map[f.ID] = f; });
  return map;
}

// Faturada gorunecek kisa ad: once Fatura No, yoksa kayit ID'si.
export function faturaLabel(f) {
  if (!f) return '';
  return f.FaturaNo ? String(f.FaturaNo) : f.ID;
}

// Bir ihtiyac/sarf satirinin gecerli belgeleri: bagli faturanin belgeleri +
// satirin kendi ProformaLink'i (tekrarsiz).
export function effectiveDocs(row, faturaMap) {
  const f = row.FaturaID ? faturaMap[row.FaturaID] : null;
  return mergeLinks([f?.BelgeLink, row.ProformaLink]);
}

// Drive link -> dosya kimligi (ayni belge farkli URL bicimlerinde olsa da ayni sayilsin).
export function fileKey(u) {
  const m = String(u).match(/\/d\/([^/?#]+)/) || String(u).match(/[?&]id=([^&]+)/);
  return m ? m[1] : String(u).trim();
}

// "Ortak Fatura" anahtari: ayni fatura kaydina (FaturaID) veya ayni fatura belgesine (FaturaLink) sahip
// cihazlar ayni gruptur. Fatura yoksa proforma belgesi gruplar. Hicbiri yoksa '' (grup yok).
function groupKey(a) {
  if (a.FaturaID) return 'id:' + a.FaturaID;
  const inv = splitLinks(a.FaturaLink)[0];
  if (inv) return 'f:' + fileKey(inv);
  const pro = splitLinks(a.ProformaLink)[0];
  if (pro) return 'p:' + fileKey(pro);
  return '';
}

// Cihaz listesinin fatura durumu: 'faturali' | 'proforma' (faturasiz ama proformasi var) | 'belgesiz' (hic belge yok)
// | 'diger' (sadece irsaliye/not var). 'faturasiz' filtresi = proforma + belgesiz + diger.
// Teklif Fiyat durumundaki fatura kaydi = proforma (fatura bekleniyor); gercek fatura sayilmaz.
export const isQuote = (f) => Boolean(f) && f.OdemeDurumu === 'TeklifFiyat';

// 2. parametre: cihazin bagli oldugu fatura kaydi (varsa). Teklif Fiyat kaydina bagli cihaz 'proforma' sayilir.
export function invoiceState(a, fatura) {
  if (splitLinks(a.FaturaLink).length) return 'faturali';
  if (a.FaturaID) return isQuote(fatura) ? 'proforma' : 'faturali';
  if (splitLinks(a.ProformaLink).length) return 'proforma';
  if (splitLinks(a.IrsaliyeLink).length || splitLinks(a.NotLink).length) return 'diger';
  return 'belgesiz';
}

// Bir faturaya bagli cihaz/ihtiyac satirlarinin DIGER belgeleri (proforma, irsaliye, not) - faturanin kendi
// belgelerinde olmayanlar, tekrarsiz. Donus: [{ kind: 'proforma'|'irsaliye'|'not', url, refs: ['IT-0001', ...] }]
export function extraDocsFor(assets, needs, belgeLink) {
  const have = new Set(splitLinks(belgeLink).map(fileKey));
  const out = []; const idx = {};
  const add = (kind, url, ref) => {
    const k = kind + '|' + fileKey(url);
    if (kind === 'proforma' && have.has(fileKey(url))) return;
    if (idx[k] === undefined) { idx[k] = out.length; out.push({ kind, url, refs: [] }); }
    if (ref && out[idx[k]].refs.indexOf(ref) === -1) out[idx[k]].refs.push(ref);
  };
  (assets || []).forEach((a) => {
    splitLinks(a.ProformaLink).forEach((u) => add('proforma', u, a.ID));
    splitLinks(a.IrsaliyeLink).forEach((u) => add('irsaliye', u, a.ID));
    splitLinks(a.NotLink).forEach((u) => add('not', u, a.ID));
  });
  (needs || []).forEach((n) => splitLinks(n.ProformaLink).forEach((u) => add('proforma', u, n.ID)));
  const order = { proforma: 0, irsaliye: 1, not: 2 };
  return out.sort((x, y) => order[x.kind] - order[y.kind]);
}

// Cihaz listesini Faturalar'daki baglantiyla zenginlestirir (export/rapor icin):
// FaturaLink = bagli faturanin belgeleri + cihazin kendi (eski) belgeleri, tekrarsiz.
// FaturaNo = bagli fatura numarasi (yoksa fatura kayit ID'si).
// OrtakFatura = "Fatura - N" (ayni faturayi paylasan cihazlar ayni N'i alir; ilk gorunme sirasina gore).
// Orijinal dizi degismez.
export function withInvoiceDocs(assets, faturalar) {
  const map = buildFaturaMap(faturalar);
  const order = [];
  return (assets || []).map((a) => {
    const f = a.FaturaID ? map[a.FaturaID] : null;
    const key = groupKey(a);
    if (key && order.indexOf(key) === -1) order.push(key);
    const quote = isQuote(f);
    return {
      ...a,
      // Teklif Fiyat kaydinin belgeleri PROFORMA'dir: fatura sutununa degil proforma sutununa gider.
      FaturaLink: mergeLinks([!quote && f && f.BelgeLink, a.FaturaLink]).join(', '),
      ProformaLink: mergeLinks([quote && f && f.BelgeLink, a.ProformaLink]).join(', '),
      FaturaDurum: invoiceState(a, f),
      FaturaNo: f && !quote ? faturaLabel(f) : '',
      OrtakFatura: key ? 'Fatura - ' + (order.indexOf(key) + 1) : ''
    };
  });
}
