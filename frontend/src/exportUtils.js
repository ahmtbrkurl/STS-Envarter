// Export dosyalari icin: <menu-adi>-<tarih>-<saat>.<uzanti>
export function timestampedFilename(base, ext) {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const date = `${pad(now.getDate())}-${pad(now.getMonth() + 1)}-${now.getFullYear()}`;
  const time = `${pad(now.getHours())}-${pad(now.getMinutes())}`;
  const safeBase = base.replace(/[\\/:*?"<>|]/g, '').trim();
  return `${safeBase}-${date}-${time}.${ext}`;
}

export function downloadCsv(csvContent, filename) {
  // Basinda UTF-8 BOM olmadan Excel, Kiril/Turkce karakterleri (Ц, Ğ, İ vb.) bozuk
  // gosteriyor ("Ð´Ð¼Ð¸Ð½..." gibi). BOM eklemek Excel'e "bu dosya UTF-8" demenin
  // standart yoludur.
  const BOM = '\uFEFF';
  const blob = new Blob([BOM + csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// Seri No, MAC, Telefon gibi alanlar rakamdan olusuyorsa (orn. "00001234" veya
// cok uzun bir sayi) Excel CSV'yi actiginda bunlari otomatik olarak sayiya
// cevirip basindaki sifirlari siler veya "2.25E+12" gibi bilimsel gosterime
// donusturur. ="deger" formulu Excel'e (ve Google Sheets'e) bu hucrenin KESINLIKLE
// metin oldugunu, oldugu gibi gosterilmesi gerektigini soyler.
// Turkce ve Kiril (Rusca) karakterleri sade Ingilizce harflere cevirir -
// backend'deki (helpers.js) ayni haritalamanin frontend kopyasi. Outlook
// gibi bazi sistemler ozel karakterleri dogru okuyamiyor, bu yuzden
// gerektiginde (orn. Outlook kisi listesi export'unda) kullaniliyor.
export function toAsciiChars(s) {
  const trMap = { 'ç': 'c', 'Ç': 'C', 'ğ': 'g', 'Ğ': 'G', 'ı': 'i', 'İ': 'I', 'ö': 'o', 'Ö': 'O', 'ş': 's', 'Ş': 'S', 'ü': 'u', 'Ü': 'U' };
  const cyrMap = {
    'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'e', 'ж': 'zh', 'з': 'z', 'и': 'i', 'й': 'y',
    'к': 'k', 'л': 'l', 'м': 'm', 'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'у': 'u', 'ф': 'f',
    'х': 'h', 'ц': 'ts', 'ч': 'ch', 'ш': 'sh', 'щ': 'sch', 'ъ': '', 'ы': 'y', 'ь': '', 'э': 'e', 'ю': 'yu', 'я': 'ya',
    'А': 'A', 'Б': 'B', 'В': 'V', 'Г': 'G', 'Д': 'D', 'Е': 'E', 'Ё': 'E', 'Ж': 'Zh', 'З': 'Z', 'И': 'I', 'Й': 'Y',
    'К': 'K', 'Л': 'L', 'М': 'M', 'Н': 'N', 'О': 'O', 'П': 'P', 'Р': 'R', 'С': 'S', 'Т': 'T', 'У': 'U', 'Ф': 'F',
    'Х': 'H', 'Ц': 'Ts', 'Ч': 'Ch', 'Ш': 'Sh', 'Щ': 'Sch', 'Ъ': '', 'Ы': 'Y', 'Ь': '', 'Э': 'E', 'Ю': 'Yu', 'Я': 'Ya'
  };
  return String(s || '')
    .split('')
    .map((ch) => cyrMap[ch] !== undefined ? cyrMap[ch] : (trMap[ch] || ch))
    .join('');
}

// "Ahmet Burak URAL" -> { first: 'Ahmet Burak', last: 'URAL' } - son kelime
// soyad, geri kalani ad sayilir (Rusca kayitlarda isimler zaten TAMAMI
// BUYUK harfle geldigi icin bu kural onlarda da dogru calisir).
export function splitNameParts(adSoyad) {
  const parts = String(adSoyad || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: '', last: '' };
  if (parts.length === 1) return { first: parts[0], last: '' };
  return { first: parts.slice(0, -1).join(' '), last: parts[parts.length - 1] };
}

// Envanter/Rapor CSV'leri icin ORTAK tablo: ayni sutunlar, ayni sira, ayni etiketler.
// exportItems = withInvoiceDocs(...) ile zenginlestirilmis cihaz listesi.
// Belge sutunlari sabit sirada: Fatura No, Fatura Link, Ortak Fatura, Proforma, Irsaliye, Not, Belge durumu.
export function assetExportTable(exportItems, { t, lang, translateStatus, translateCategory, allItems }) {
  const DOC_KEYS = ['FaturaNo', 'FaturaLink', 'OrtakFatura', 'ProformaLink', 'IrsaliyeLink', 'NotLink', 'FaturaDurum'];
  const HIDE = ['FaturaID'];
  const first = exportItems[0] || (allItems && allItems[0]) || {};
  const baseKeys = Object.keys(first).filter((k) => !DOC_KEYS.includes(k) && !HIDE.includes(k));
  // Notlar en sona: belge sutunlari Notlar'dan ONCE gelir
  const notesIdx = baseKeys.indexOf('Notlar');
  const keys = notesIdx >= 0
    ? [...baseKeys.slice(0, notesIdx), ...baseKeys.slice(notesIdx + 1), ...DOC_KEYS, 'Notlar']
    : [...baseKeys, ...DOC_KEYS];
  const labelMap = {
    ID: t('col_id'), Kategori: t('col_category'), Marka: t('col_brand'), Model: t('col_model'),
    SeriNo: t('col_serial'), Renk: t('col_color'), Hostname: t('col_hostname'), MAC: t('col_mac'),
    IPAdresi: t('col_ip'), Durum: t('col_status'), Lokasyon: t('col_location'), AtananKisi: t('col_assigned'),
    Tedarikci: t('col_supplier'), Fiyat: t('col_price'), ParaBirimi: t('col_currency'), FiyatUSD: t('col_price_usd'),
    GarantiBitisTarihi: t('col_warranty'), Notlar: t('col_notes'), FaturaNo: t('inv_fatura_no_col'), FaturaLink: t('col_invoice_link'),
    OrtakFatura: t('col_common_invoice'), ProformaLink: t('doc_proforma'), IrsaliyeLink: t('doc_irsaliye'), NotLink: t('doc_not'),
    FaturaDurum: t('inv_state_col')
  };
  const stateLabel = { faturali: t('inv_st_faturali'), proforma: t('inv_st_proforma'), diger: t('inv_st_diger'), belgesiz: t('inv_st_belgesiz') };
  const TEXT_SAFE = ['SeriNo', 'MAC', 'IPAdresi', 'Hostname', 'ID'];
  const headers = keys.map((k) => labelMap[k] || k);
  const rows = exportItems.map((row) => keys.map((k) => {
    if (k === 'Durum') return translateStatus(row[k], lang);
    if (k === 'Kategori') return translateCategory(row[k], lang);
    if (k === 'FaturaDurum') return stateLabel[row[k]] || '';
    if (TEXT_SAFE.includes(k) && row[k]) return excelSafeText(row[k]);
    return row[k] ?? '';
  }));
  return { headers, rows };
}

export function excelSafeText(value) {
  const s = value === null || value === undefined ? '' : String(value);
  if (!s) return '';
  return '="' + s.replace(/"/g, '""') + '"';
}
