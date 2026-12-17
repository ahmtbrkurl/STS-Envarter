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

// ---- KDV: Faturalar'daki Tutar KDV HARIC (net) tutardir. KDVOrani (%) bossa varsayilan oran kullanilir. ----
export const DEFAULT_KDV = 20;
export function kdvRate(f) {
  const r = f ? f.KDVOrani : '';
  if (r === '' || r == null || Number.isNaN(parseAmount(r))) return DEFAULT_KDV;
  return parseAmount(r);
}
// { net, rate, kdv, gross } veya tutar yoksa null
// '1.234,56' / '1234,56' / '1234.56' / 1234.56 -> sayi (gecersizse NaN). Virgul varsa noktalar binlik ayracidir.
export function parseAmount(v) {
  if (typeof v === 'number') return v;
  const s = String(v == null ? '' : v).trim().replace(/\s/g, '');
  if (!s) return NaN;
  return Number(s.indexOf(',') !== -1 ? s.replace(/\./g, '').replace(',', '.') : s);
}
export function amountsOf(f) {
  if (!f || f.Tutar === '' || f.Tutar == null) return null;
  const net = parseAmount(f.Tutar);
  if (Number.isNaN(net)) return null;
  const rate = kdvRate(f);
  const gross = Math.round(net * (1 + rate / 100) * 100) / 100;
  return { net, rate, gross, kdv: Math.round((gross - net) * 100) / 100 };
}
export const fmtMoney = (n) => Number(n).toLocaleString('tr-TR', { maximumFractionDigits: 2 });

// Birden fazla link listesini tekrarsiz birlestirir.
export function mergeLinks(lists) {
  const out = [];
  const seen = new Set();
  // Ayni Drive dosyasi farkli URL bicimlerinde (/d/ID/view, open?id=ID) tek sayilir.
  (lists || []).forEach((s) => splitLinks(s).forEach((l) => { const k = fileKey(l); if (!seen.has(k)) { seen.add(k); out.push(l); } }));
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

// Bir ihtiyac satirinin GECERLI faturasi: satirin kendi FaturaID'si, yoksa karsilandigi cihazin (BaglantiliVarlikID) FaturaID'si.
// Doner: { fatura, via: 'need' | 'asset', assetId } veya null.
export function needInvoice(need, assetById, faturaMap) {
  if (!need) return null;
  if (need.FaturaID) return { fatura: faturaMap[need.FaturaID] || null, id: need.FaturaID, via: 'need' };
  const a = need.BaglantiliVarlikID && assetById ? assetById[need.BaglantiliVarlikID] : null;
  if (a && a.FaturaID) return { fatura: faturaMap[a.FaturaID] || null, id: a.FaturaID, via: 'asset', assetId: a.ID };
  return null;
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
  // Teklif Fiyat kaydinin belgesi cihazin eski FaturaLink'inde de duruyorsa o belge PROFORMA'dir.
  const qkeys = isQuote(fatura) ? new Set(splitLinks(fatura.BelgeLink).map(fileKey)) : null;
  const ownInv = splitLinks(a.FaturaLink).filter((u) => !qkeys || !qkeys.has(fileKey(u)));
  if (ownInv.length) return 'faturali';
  // FaturaID var ama kayit bulunamadiysa (silinmis/yuklenemedi) 'faturali' sayma: belgelere bak.
  if (a.FaturaID && fatura) return isQuote(fatura) ? 'proforma' : 'faturali';
  if (splitLinks(a.ProformaLink).length || (qkeys && qkeys.size)) return 'proforma';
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
    const qkeys = quote ? new Set(splitLinks(f.BelgeLink).map(fileKey)) : null;
    // Teklif Fiyat kaydinin belgeleri PROFORMA'dir: fatura sutununa degil proforma sutununa gider.
    const inv = mergeLinks([!quote && f && f.BelgeLink, splitLinks(a.FaturaLink).filter((u) => !qkeys || !qkeys.has(fileKey(u)))]);
    // Ayni dosya tek turde gorunsun: Fatura > Proforma > Irsaliye > Not onceligi.
    const used = new Set(inv.map(fileKey));
    const take = (list) => mergeLinks(list).filter((u) => { const k = fileKey(u); if (used.has(k)) return false; used.add(k); return true; });
    const pro = take([quote && f && f.BelgeLink, a.ProformaLink]);
    const irs = take([a.IrsaliyeLink]);
    const nt = take([a.NotLink]);
    return {
      ...a,
      FaturaLink: inv.join(', '),
      ProformaLink: pro.join(', '),
      IrsaliyeLink: irs.join(', '),
      NotLink: nt.join(', '),
      FaturaDurum: invoiceState(a, f),
      FaturaNo: f && !quote ? faturaLabel(f) : '',
      OrtakFatura: key ? 'Fatura - ' + (order.indexOf(key) + 1) : ''
    };
  });
}
