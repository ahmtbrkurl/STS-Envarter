// Calisan listelerinin TEK kural kaynagi. Eskiden ayni filtre kosulu ~12 yerde elle kopyalanmisti;
// bir yerde degisince digerleri kaliyordu. Artik hepsi buradan okur.

// Akkuyu sahasi kadrosu: Firma bos, "STS-Akkuyu" veya alt grubu ("STS-Akkuyu-Formen" gibi).
// STS-Rusya / baska firmalar bu gruba girmez.
export const isAkkuyuFirma = (e) => !e.Firma || String(e.Firma).indexOf('STS-Akkuyu') === 0;

// 1) REHBER listeleri (Outlook CSV, yazici adres defterleri): Aktif olan herkes, firma fark etmez.
export const isDirectoryPerson = (e) => e.AktifMi === 'Aktif';

// 2) Personel SAYISI ve "eksik" hesaplari (panel, raporlar, yeni ihtiyac listesi, erisim eksikleri):
//    Aktif/Beklemede + IT muaf degil + Akkuyu sahasi.
export const isHeadcountPerson = (e) => (e.AktifMi === 'Aktif' || e.AktifMi === 'Beklemede') && !e.ITMuaf && isAkkuyuFirma(e);

// 3) Cihaz ZIMMETLENEBILIR kisiler: isten ayrilmis (Pasif) veya iptal olanlar secilemesin.
export const isAssignable = (e) => e.AktifMi !== 'Pasif' && e.AktifMi !== 'Iptal';

// E-postalari ayiklar: gecerli bicimde olanlar, tekrarsiz, kucuk-buyuk harf duyarsiz.
export function validEmails(raw) {
  const seen = new Set();
  return String(raw || '').split(/[,;\n]+/).map((s) => s.trim()).filter((s) => {
    if (!s || !/\S+@\S+\.\S+/.test(s)) return false;
    const k = s.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
