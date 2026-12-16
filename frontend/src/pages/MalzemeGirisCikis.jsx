import { useEffect, useMemo, useState } from 'react';
import ExcelJS from 'exceljs';
import { api } from '../api';
import StatusBadge from '../components/StatusBadge.jsx';
import { useLang } from '../i18n.jsx';
import { timestampedFilename } from '../exportUtils.js';
import { fileKey } from '../faturaUtils.js';

const EXPORT_COLUMNS = ['ID', 'Kategori', 'Marka', 'Model', 'SeriNo', 'Renk', 'AtananKisi'];

const splitLinks = (v) => String(v || '').split(/[\s,;]+/).map((x) => x.trim()).filter((x) => /^https?:\/\//i.test(x));

// Bir cihaza ait fatura/proforma belgeleri: (1) cihaz kaydindaki FaturaLink,
// (2) cihaza bagli ihtiyac satirlarinin (BaglantiliVarlikID) faturasi (Faturalar sayfasi) ve proforma linkleri.
function buildInvoiceRows(chosen, needs, faturalar) {
  const faturaById = {};
  faturalar.forEach((f) => { faturaById[String(f.ID)] = f; });
  const needsByAsset = {};
  needs.forEach((n) => {
    const id = String(n.BaglantiliVarlikID || '').trim();
    if (id) (needsByAsset[id] = needsByAsset[id] || []).push(n);
  });
  const rows = [];
  chosen.forEach((a) => {
    const seen = new Set();
    const add = (r) => {
      // Ayni belge (URL) tek kez: fatura kaydi bilgisi (no/tutar) olan satir once eklendigi icin o kalir.
      const key = r.url ? fileKey(r.url) : (r.type + '|' + r.no);
      if (seen.has(key)) return;
      seen.add(key);
      rows.push({ asset: a, ...r });
    };
    // Faturalar sayfasindan dogrudan cihaza baglanmis fatura (Envanter.FaturaID)
    const direct = faturaById[String(a.FaturaID || '')];
    if (direct) {
      const urls = splitLinks(direct.BelgeLink);
      const base = { type: direct.OdemeDurumu === 'TeklifFiyat' ? 'proforma' : 'invoice', no: direct.OdemeDurumu === 'TeklifFiyat' ? '' : (direct.FaturaNo || ''), supplier: direct.Tedarikci || a.Tedarikci || '', date: direct.FaturaTarihi || '', amount: direct.Tutar || '', cur: direct.ParaBirimi || '', pay: direct.OdemeDurumu || '' };
      if (urls.length === 0) add({ ...base, url: '' });
      urls.forEach((url) => add({ ...base, url }));
    }
    // Cihazin KENDI belge alanlari (FaturaID/FaturaLink/Proforma/Irsaliye/Not) doluysa tek dogru kaynak onlardir.
    // Bagli ihtiyac satirlarinin fatura/proforma belgeleri yalnizca cihazin hic belgesi yoksa yedek olarak eklenir
    // (yoksa ayni cihaz icin fazladan Fatura-N / Proforma-N sutunlari cikiyordu).
    const hasOwnDocs = Boolean(a.FaturaID) || [a.FaturaLink, a.ProformaLink, a.IrsaliyeLink, a.NotLink].some((v) => splitLinks(v).length);
    (hasOwnDocs ? [] : (needsByAsset[a.ID] || [])).forEach((n) => {
      const f = faturaById[String(n.FaturaID || '')];
      if (f) {
        const urls = splitLinks(f.BelgeLink);
        const q = f.OdemeDurumu === 'TeklifFiyat';
        const base = { type: q ? 'proforma' : 'invoice', no: q ? '' : (f.FaturaNo || ''), supplier: f.Tedarikci || n.Tedarikci || '', date: f.FaturaTarihi || '', amount: f.Tutar || '', cur: f.ParaBirimi || '', pay: f.OdemeDurumu || '' };
        if (urls.length === 0) add({ ...base, url: '' });
        urls.forEach((url) => add({ ...base, url }));
      }
      splitLinks(n.ProformaLink).forEach((url) => add({ type: 'proforma', no: '', supplier: n.Tedarikci || '', date: n.SiparisTarihi || '', amount: n.Fiyat || '', cur: n.ParaBirimi || '', pay: n.OdemeDurumu || '', url }));
    });
    // Cihaz kartindaki Proforma / Irsaliye / Not belgeleri (ayri belge turleri)
    splitLinks(a.ProformaLink).forEach((url) => add({ type: 'proforma', no: '', supplier: a.Tedarikci || '', date: a.SatinAlmaTarihi || '', amount: '', cur: '', pay: '', url }));
    splitLinks(a.IrsaliyeLink).forEach((url) => add({ type: 'irsaliye', no: '', supplier: a.Tedarikci || '', date: '', amount: '', cur: '', pay: '', url }));
    splitLinks(a.NotLink).forEach((url) => add({ type: 'not', no: '', supplier: '', date: '', amount: '', cur: '', pay: '', url }));
    // Eski cihaz belgeleri (FaturaLink) EN SON: ayni URL fatura kaydinda varsa tekrar eklenmez.
    splitLinks(a.FaturaLink).forEach((url) => add({ type: 'device', no: '', supplier: a.Tedarikci || '', date: a.SatinAlmaTarihi || '', amount: a.Fiyat || '', cur: a.ParaBirimi || '', pay: '', url }));
  });
  return rows;
}

export default function MalzemeGirisCikis() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [visibleCount, setVisibleCount] = useState(10);
  const { t } = useLang();

  useEffect(() => {
    api.getInventory().then(setItems).finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    if (!search) return items;
    const s = search.toLowerCase();
    return items.filter((a) => [a.ID, a.Marka, a.Model, a.SeriNo, a.AtananKisi].join(' ').toLowerCase().includes(s));
  }, [items, search]);

  useEffect(() => { setVisibleCount(10); }, [search]);
  const visible = filtered.slice(0, visibleCount);

  function toggle(id) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected((prev) => (prev.size === visible.length ? new Set() : new Set(visible.map((a) => a.ID))));
  }

  const [exportError, setExportError] = useState('');

  async function exportExcel() {
    setExportError('');
    try {
      const chosen = items.filter((a) => selected.has(a.ID));
      const exportLabels = {
        ID: t('col_id'), Kategori: t('col_category'), Marka: t('col_brand'), Model: t('col_model'),
        SeriNo: t('col_serial'), Renk: t('col_color'), AtananKisi: t('col_assigned')
      };
      // Ilgili fatura / proforma belgeleri (yuklenemezse export yine de calisir)
      let invRows = [];
      let invWarn = '';
      try {
        const [needs, faturalar] = await Promise.all([api.getNeeds(), api.getFaturalar()]);
        invRows = buildInvoiceRows(chosen, needs, faturalar);
      } catch (e) {
        invWarn = t('stock_inv_load_fail');
      }
      // Cihaz basina belgeler: Fatura (fatura + cihaz kaydi linki) ve Proforma ayri sutun gruplari.
      const isInv = (r) => r.type === 'device' || r.type === 'invoice';
      const docsOf = (a, kind) => invRows.filter((r) => r.asset.ID === a.ID && r.url && (kind === 'inv' ? isInv(r) : r.type === kind));
      const invDocs = chosen.map((a) => docsOf(a, 'inv'));
      const proDocs = chosen.map((a) => docsOf(a, 'proforma'));
      const irsDocs = chosen.map((a) => docsOf(a, 'irsaliye'));
      const notDocs = chosen.map((a) => docsOf(a, 'not'));
      const maxInv = Math.max(0, ...invDocs.map((d) => d.length));
      const maxPro = Math.max(0, ...proDocs.map((d) => d.length));
      const maxIrs = Math.max(0, ...irsDocs.map((d) => d.length));
      const maxNot = Math.max(0, ...notDocs.map((d) => d.length));
      const noOf = (a) => [...new Set(invRows.filter((r) => r.asset.ID === a.ID && isInv(r) && r.no).map((r) => r.no))].join(', ');
      const dateOf = (a) => [...new Set(invRows.filter((r) => r.asset.ID === a.ID && isInv(r) && r.date).map((r) => r.date))].join(', ');
      const heads = [
        ...EXPORT_COLUMNS.map((c) => exportLabels[c]),
        t('col_invoice') + ' No', t('col_invoice') + ' ' + t('col_date'),
        ...Array.from({ length: maxInv }, (_, i) => t('col_invoice') + '-' + (i + 1)),
        ...Array.from({ length: maxPro }, (_, i) => t('doc_proforma') + '-' + (i + 1)),
        ...Array.from({ length: maxIrs }, (_, i) => t('doc_irsaliye') + '-' + (i + 1)),
        ...Array.from({ length: maxNot }, (_, i) => t('doc_not') + '-' + (i + 1))
      ];
      const dataRows = [];
      const links = []; // { r (0-tabanli veri satiri), c (0-tabanli sutun), url }
      chosen.forEach((a, ri) => {
        const row = EXPORT_COLUMNS.map((c) => a[c] || '');
        row.push(noOf(a), dateOf(a));
        const put = (docs, count) => {
          for (let i = 0; i < count; i++) {
            const d = docs[i];
            if (!d) { row.push(''); continue; }
            links.push({ r: ri, c: row.length, url: d.url });
            const same = docs.filter((x) => x.no === d.no);
            const label = d.no || t('col_invoice_view');
            row.push(d.no && same.length > 1 ? label + ' (' + (same.indexOf(d) + 1) + '/' + same.length + ')' : label);
          }
        };
        put(invDocs[ri], maxInv);
        put(proDocs[ri], maxPro);
        put(irsDocs[ri], maxIrs);
        put(notDocs[ri], maxNot);
        dataRows.push(row);
      });

      // Gercek Excel TABLOSU (basliklar renkli, satirlar seritli, filtre/siralama acik)
      const wb = new ExcelJS.Workbook();
      // Excel sayfa adlarinda : \\ / ? * [ ] karakterleri yasaktir - "Malzeme Giris/Cikis"
      // gibi baslikta "/" oldugu icin export sessizce hata veriyordu, bu yuzden temizliyoruz.
      const safeSheetName = t('nav_stock').replace(/[\\/:*?"<>[\]]/g, '-').slice(0, 31) || 'Sayfa1';
      const ws = wb.addWorksheet(safeSheetName, { views: [{ state: 'frozen', ySplit: 1 }] });
      ws.addTable({
        name: 'Malzemeler', ref: 'A1', headerRow: true, totalsRow: false,
        style: { theme: 'TableStyleMedium2', showRowStripes: true },
        columns: heads.map((h) => ({ name: h, filterButton: true })),
        rows: dataRows.length ? dataRows : [heads.map(() => '')]
      });
      heads.forEach((h, i) => { ws.getColumn(i + 1).width = i < EXPORT_COLUMNS.length ? 18 : 24; });
      ws.getColumn(1).width = 22;
      const linkFont = { color: { argb: 'FF0563C1' }, underline: true };
      links.forEach(({ r, c, url }) => {
        const cell = ws.getCell(r + 2, c + 1);
        cell.value = { text: String(cell.value || t('col_invoice_view')), hyperlink: url, tooltip: url };
        cell.font = linkFont;
      });

      // Alt ozet (ayni sayfada): toplam kalem + kategoriye gore adet tablosu
      const byCat = {};
      chosen.forEach((a) => { const k = a.Kategori || '-'; byCat[k] = (byCat[k] || 0) + 1; });
      const cats = Object.keys(byCat).sort((x, y) => byCat[y] - byCat[x] || x.localeCompare(y));
      const startRow = dataRows.length + 1; // veri bitisi; 1 bos satir birakilip ozet tablosu baslar
      ws.addTable({
        name: 'KategoriOzet', ref: 'A' + (startRow + 2), headerRow: true, totalsRow: true,
        style: { theme: 'TableStyleMedium9', showRowStripes: true },
        columns: [
          { name: t('col_category'), totalsRowLabel: t('stock_total_items') },
          { name: t('stock_count'), totalsRowFunction: 'sum' }
        ],
        rows: cats.map((k) => [k, byCat[k]])
      });
      // Acik bicimlendirme (Excel tablo stiline ek olarak; Google Sheets / LibreOffice gibi tablo stilini
      // gostermeyen programlarda da ayni gorunum cikar)
      const thin = { style: 'thin', color: { argb: 'FFB7C3D0' } };
      const border = { top: thin, left: thin, bottom: thin, right: thin };
      const styleRange = (r1, r2, c2, headFill) => {
        for (let r = r1; r <= r2; r++) {
          for (let c = 1; c <= c2; c++) {
            const cell = ws.getCell(r, c);
            cell.border = border;
            if (r === r1) {
              cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: headFill } };
              cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
              cell.alignment = { vertical: 'middle', wrapText: true };
            } else if ((r - r1) % 2 === 0 && !cell.font?.underline) {
              cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF1F8' } };
            }
          }
        }
      };
      styleRange(1, dataRows.length + 1, heads.length, 'FF1F4E79');
      ws.getRow(1).height = 22;
      const sumHead = startRow + 2;
      styleRange(sumHead, sumHead + cats.length + 1, 2, 'FF2E7D5B');
      const lastSum = sumHead + cats.length + 1;
      [1, 2].forEach((c) => { ws.getCell(lastSum, c).font = { bold: true }; ws.getCell(lastSum, c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9EAD3' } }; });
      ws.getColumn(2).width = Math.max(ws.getColumn(2).width || 0, 18);
      links.forEach(({ r, c }) => { ws.getCell(r + 2, c + 1).font = linkFont; });
      // Toplam satirinin degeri onbellege yazilsin (bazi goruntuleyiciler formulu hesaplamaz)
      const totRow = startRow + 2 + cats.length + 1;
      ws.getCell(totRow, 2).value = { formula: 'SUBTOTAL(109,KategoriOzet[' + t('stock_count') + '])', result: chosen.length };

      if (invWarn) setExportError(invWarn);
      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = timestampedFilename(t('nav_stock'), 'xlsx');
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setExportError('Export hatasi: ' + err.message);
    }
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <div className="page-title">{t('stock_title')}</div>
          <div className="page-sub">{t('stock_sub')}</div>
        </div>
        <button className="btn btn-primary" onClick={exportExcel} disabled={selected.size === 0}>
          {t('btn_export_excel')} ({selected.size})
        </button>
      </div>

      {exportError && <div className="error-text" style={{ marginBottom: 12 }}>{exportError}</div>}

      <div className="toolbar">
        <input className="search" placeholder={t('search_placeholder')} value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="toolbar-spacer" />
        <span className="page-sub">{selected.size} {t('stock_selected')} / {filtered.length} {t('stock_results')}</span>
      </div>

      {loading && <div className="spinner" />}

      {!loading && (
        <>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th style={{ width: 32 }}>
                  <input type="checkbox" checked={visible.length > 0 && selected.size === visible.length} onChange={toggleAll} />
                </th>
                <th>{t('col_id')}</th>
                <th>{t('col_brand')}</th>
                <th>{t('col_model')}</th>
                <th>{t('col_serial')}</th>
                <th>{t('col_color')}</th>
                <th>{t('col_status')}</th>
                <th>{t('col_assigned')}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((a) => (
                <tr key={a.ID} onClick={() => toggle(a.ID)}>
                  <td onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={selected.has(a.ID)} onChange={() => toggle(a.ID)} />
                  </td>
                  <td className="mono">{a.ID}</td>
                  <td>{a.Marka}</td>
                  <td>{a.Model}</td>
                  <td className="mono">{a.SeriNo || '—'}</td>
                  <td>{a.Renk || '—'}</td>
                  <td><StatusBadge status={a.Durum} /></td>
                  <td>{a.AtananKisi || '—'}</td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan={8}><div className="empty-state">{t('no_results')}</div></td></tr>
              )}
            </tbody>
          </table>
        </div>

        {visibleCount < filtered.length && (
          <div style={{ textAlign: 'center', marginTop: 16 }}>
            <button className="btn btn-ghost" onClick={() => setVisibleCount((c) => c + 10)}>
              {t('btn_load_more')} ({filtered.length - visibleCount})
            </button>
          </div>
        )}
        </>
      )}
    </div>
  );
}
