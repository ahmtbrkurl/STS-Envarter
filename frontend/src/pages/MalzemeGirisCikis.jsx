import { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { api } from '../api';
import StatusBadge from '../components/StatusBadge.jsx';
import { useLang } from '../i18n.jsx';
import { timestampedFilename } from '../exportUtils.js';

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
      const key = r.url + '|' + r.no;
      if (seen.has(key)) return;
      seen.add(key);
      rows.push({ asset: a, ...r });
    };
    splitLinks(a.FaturaLink).forEach((url) => add({ type: 'device', no: '', supplier: a.Tedarikci || '', date: a.SatinAlmaTarihi || '', amount: a.Fiyat || '', cur: a.ParaBirimi || '', pay: '', url }));
    (needsByAsset[a.ID] || []).forEach((n) => {
      const f = faturaById[String(n.FaturaID || '')];
      if (f) {
        const urls = splitLinks(f.BelgeLink);
        const base = { type: 'invoice', no: f.FaturaNo || '', supplier: f.Tedarikci || n.Tedarikci || '', date: f.FaturaTarihi || '', amount: f.Tutar || '', cur: f.ParaBirimi || '', pay: f.OdemeDurumu || '' };
        if (urls.length === 0) add({ ...base, url: '' });
        urls.forEach((url) => add({ ...base, url }));
      }
      splitLinks(n.ProformaLink).forEach((url) => add({ type: 'proforma', no: '', supplier: n.Tedarikci || '', date: n.SiparisTarihi || '', amount: n.Fiyat || '', cur: n.ParaBirimi || '', pay: n.OdemeDurumu || '', url }));
    });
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
      const rows = chosen.map((a) => {
        const row = {};
        EXPORT_COLUMNS.forEach((c) => { row[exportLabels[c]] = a[c] || ''; });
        return row;
      });
      // Ilgili fatura / proforma belgeleri (yuklenemezse export yine de calisir)
      let invRows = [];
      let invWarn = '';
      try {
        const [needs, faturalar] = await Promise.all([api.getNeeds(), api.getFaturalar()]);
        invRows = buildInvoiceRows(chosen, needs, faturalar);
      } catch (e) {
        invWarn = ' (' + t('stock_inv_load_fail') + ')';
      }
      const byAsset = {};
      invRows.forEach((r) => { (byAsset[r.asset.ID] = byAsset[r.asset.ID] || []).push(r); });
      const invCols = [t('col_invoice') + ' No', t('col_invoice') + ' ' + t('col_date'), t('col_invoice_link')];
      chosen.forEach((a, i) => {
        const list = byAsset[a.ID] || [];
        rows[i][invCols[0]] = [...new Set(list.map((r) => r.no).filter(Boolean))].join(', ');
        rows[i][invCols[1]] = [...new Set(list.map((r) => r.date).filter(Boolean))].join(', ');
        const withUrl = list.filter((r) => r.url);
        rows[i][invCols[2]] = withUrl.length ? t('col_invoice_view') + (withUrl.length > 1 ? ' (+' + (withUrl.length - 1) + ' → ' + t('stock_inv_sheet') + ')' : '') : '';
      });
      const ws = XLSX.utils.json_to_sheet(rows);
      ws['!cols'] = [...EXPORT_COLUMNS, 'a', 'b', 'c'].map((_, i) => ({ wch: i >= EXPORT_COLUMNS.length ? 22 : 20 }));
      const linkCol = EXPORT_COLUMNS.length + 2;
      chosen.forEach((a, i) => {
        const first = (byAsset[a.ID] || []).find((r) => r.url);
        const cell = ws[XLSX.utils.encode_cell({ r: i + 1, c: linkCol })];
        if (first && cell) cell.l = { Target: first.url, Tooltip: first.url };
      });
      const wb = XLSX.utils.book_new();
      // Excel sayfa adlarinda : \ / ? * [ ] karakterleri yasaktir - "Malzeme Giris/Cikis"
      // gibi baslikta "/" oldugu icin export sessizce hata veriyordu, bu yuzden temizliyoruz.
      const safeSheetName = t('nav_stock').replace(/[\\/:*?"<>[\]]/g, '-').slice(0, 31) || 'Sayfa1';
      XLSX.utils.book_append_sheet(wb, ws, safeSheetName);
      if (invRows.length > 0) {
        const typeLabel = { device: t('stock_inv_type_device'), invoice: t('col_invoice'), proforma: 'Proforma' };
        const heads = [t('col_id'), t('col_brand') + ' / ' + t('col_model'), t('col_serial'), t('col_assigned'), t('stock_inv_type'), t('col_invoice') + ' No', t('col_supplier'), t('col_date'), t('col_amount'), t('col_currency'), t('needs_col_payment_status'), t('col_invoice_link')];
        const data = invRows.map((r) => [r.asset.ID, [r.asset.Marka, r.asset.Model].filter(Boolean).join(' '), r.asset.SeriNo || '', r.asset.AtananKisi || '', typeLabel[r.type], r.no, r.supplier, r.date, r.amount === '' ? '' : Number(r.amount) || r.amount, r.cur, r.pay, r.url ? t('col_invoice_view') : '']);
        const ws2 = XLSX.utils.aoa_to_sheet([heads, ...data]);
        ws2['!cols'] = heads.map((_, i) => ({ wch: i === 1 ? 28 : 18 }));
        invRows.forEach((r, i) => {
          const cell = ws2[XLSX.utils.encode_cell({ r: i + 1, c: heads.length - 1 })];
          if (r.url && cell) cell.l = { Target: r.url, Tooltip: r.url };
        });
        XLSX.utils.book_append_sheet(wb, ws2, t('nav_invoices').replace(/[\\/:*?"<>[\]]/g, '-').slice(0, 31));
      }
      if (invWarn) setExportError(t('stock_inv_load_fail'));
      XLSX.writeFile(wb, timestampedFilename(t('nav_stock'), 'xlsx'));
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
