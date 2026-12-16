import { useEffect, useMemo, useRef, useState } from 'react';
import ExcelJS from 'exceljs';
import { api } from '../api';
import Modal from '../components/Modal.jsx';
import { MonthlyPlanExportModal } from './Ihtiyaclar.jsx';
import { useLang, translateCategory } from '../i18n.jsx';
import {
  ODEME_DURUMU_OPTIONS, odemeDurumuLabel, odemeBadgeClass, fileToBase64, splitLinks, faturaLabel, fileKey, extraDocsFor, amountsOf, fmtMoney, kdvRate, DEFAULT_KDV, parseAmount
} from '../faturaUtils.js';

const STATUS_FILTERS = ['Hepsi', ...ODEME_DURUMU_OPTIONS];
const MAX_PICKER_ROWS = 150;

// ---- Excel/CSV'den cihaz belge sutunlarini iceri aktarma (ID ile eslesir; kayma olmaz) ----
const DOC_COLS = ['NotLink', 'IrsaliyeLink', 'ProformaLink', 'FaturaLink'];
const HEAD_MAP = { id: 'ID', notlink: 'NotLink', irsaliyelink: 'IrsaliyeLink', proformalink: 'ProformaLink', faturalink: 'FaturaLink' };
const normHead = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
function cellText(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map((x) => x.text).join('').trim();
    if (v.text !== undefined || v.hyperlink !== undefined) {
      const t = v.text && typeof v.text === 'object' && v.text.richText ? v.text.richText.map((x) => x.text).join('') : v.text;
      return t ? String(v.hyperlink || t).trim() : ''; // bos hucredeki artik kopru kaydi yok sayilir
    }
    if (v.result !== undefined) return String(v.result || '').trim();
  }
  return String(v).trim();
}
const linkList = (s) => String(s || '').split(/[,\s;]+/).map((x) => x.trim()).filter((x) => /^https?:\/\//i.test(x));
async function parseDocFile(file) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  let best = null;
  wb.worksheets.forEach((ws) => {
    const head = {};
    ws.getRow(1).eachCell((c, n) => { const k = HEAD_MAP[normHead(cellText(c.value))]; if (k) head[k] = n; });
    const score = head.ID ? DOC_COLS.filter((c) => head[c]).length : 0;
    if (score > 0 && (!best || score > best.score)) best = { ws, head, score };
  });
  if (!best) throw new Error('ID ve NotLink / IrsaliyeLink / ProformaLink / FaturaLink basliklari bulunamadi.');
  const rows = [];
  best.ws.eachRow((row, n) => {
    if (n === 1) return;
    const id = cellText(row.getCell(best.head.ID).value);
    if (!/^IT-/i.test(id)) return;
    const r = { ID: id };
    DOC_COLS.forEach((c) => { if (best.head[c]) r[c] = linkList(cellText(row.getCell(best.head[c]).value)).join(', '); });
    rows.push(r);
  });
  return { rows, sheet: best.ws.name, cols: DOC_COLS.filter((c) => best.head[c]) };
}

function needText(n, lang) {
  const what = n.MalzemeAdi || n.Aciklama;
  return `${n.PersonelAdi || '📦'} · ${translateCategory(n.Kategori, lang)}${what ? ' · ' + what : ''}`;
}
function sarfText(s, t) {
  return `${t('inv_sarf_order')}: ${s.MalzemeAdi || s.MalzemeID}${s.Miktar ? ' ×' + s.Miktar : ''}`;
}
function rowDate(r) {
  return String(r.SiparisTarihi || r.PlanlananTarih || r.SatinAlmaTarihi || r.OlusturmaTarihi || '').slice(0, 10);
}
// Envanter cihazi: "🖥 IT-0006 · Marka Model · SN ..."
function assetText(a) {
  return `🖥 ${a.ID} · ${[a.Marka, a.Model].filter(Boolean).join(' ') || a.Kategori}${a.SeriNo ? ' · SN ' + a.SeriNo : ''}${a.AtananKisi ? ' · ' + a.AtananKisi : ''}`;
}

export default function Faturalar() {
  const { t, lang } = useLang();
  const [faturalar, setFaturalar] = useState([]);
  const [needs, setNeeds] = useState([]);
  const [siparisler, setSiparisler] = useState([]);
  const [assets, setAssets] = useState([]);
  const [lists, setLists] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('Hepsi');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState(null); // null (varsayilan: tarih yeni->eski) | { key, dir: 'asc'|'desc' }
  const [modal, setModal] = useState(null); // null | { mode: 'new' } | { id: <fatura ID> }
  const [showAuto, setShowAuto] = useState(false);
  const [showPlan, setShowPlan] = useState(false);

  const loadedOnce = useRef(false);
  function load() {
    // Spinner (tablonun yok olmasi) yalniz ILK yuklemede; sonraki tazelemelerde liste yerinde kalir.
    if (!loadedOnce.current) setLoading(true);
    setError('');
    return Promise.all([api.getFaturalar(), api.getNeeds(), api.getSarfSiparisleri(), api.getLists(), api.getInventory()])
      .then(([f, n, s, l, a]) => { setFaturalar(f); setNeeds(n); setSiparisler(s); setLists(l); setAssets(a); loadedOnce.current = true; })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }
  useEffect(() => { load(); }, []);

  // Pencere acilmadan once veriyi tazele: bayat listeyle kaydedip baska birinin yaptigi
  // cihaz/satir baglantisini yanlislikla dusurmeyelim. (Onbellekten degil, canli veri)
  const [opening, setOpening] = useState(false);
  async function openModal(m) {
    if (opening) return;
    setOpening(true);
    let ok = true;
    try { await load(); ok = loadedOnce.current; } finally { setOpening(false); }
    if (ok) setModal(m);
  }

  // Envanter kartlarindaki ESKI belge linkleri (FaturaLink) olup faturaya bagli olmayan cihazlar:
  // ayni belge setini paylasanlar tek fatura kaydinda toplanir.
  const legacyGroups = useMemo(() => {
    const groups = {};
    assets.forEach((a) => {
      if (a.FaturaID) return;
      // Fatura belgesi varsa fatura grubu; yoksa ama proforma varsa PROFORMA grubu (fatura bekleniyor = Teklif Fiyat).
      const inv = splitLinks(a.FaturaLink);
      const links = inv.length ? inv : splitLinks(a.ProformaLink);
      if (!links.length) return;
      const kind = inv.length ? 'invoice' : 'proforma';
      const key = kind + ':' + links.slice().sort().join('|');
      (groups[key] = groups[key] || { links, kind, assets: [] }).assets.push(a);
    });
    // Belgesi ZATEN bir fatura kaydinda olan gruplar o faturaya baglanir (mukerrer fatura acilmaz).
    const fileId = (u) => { const m = String(u).match(/\/d\/([^/?#]+)/) || String(u).match(/[?&]id=([^&]+)/); return m ? m[1] : u; };
    return Object.values(groups).map((g) => {
      const mine = new Set(g.links.map(fileId));
      let best = null; let bestN = 0;
      faturalar.forEach((f) => {
        const n = splitLinks(f.BelgeLink).filter((u) => mine.has(fileId(u))).length;
        if (n > bestN) { best = f; bestN = n; }
      });
      return { ...g, existing: best };
    });
  }, [assets, faturalar]);
  const [migrating, setMigrating] = useState(false);

  // ---- Belge dosyasindan (xlsx) iceri aktarma: onizleme -> onay -> uygula ----
  const [docImport, setDocImport] = useState(null); // { rows, sheet, cols, changes[], unknown[], clearing }
  const [docBusy, setDocBusy] = useState(false);
  async function onDocFile(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    try {
      const parsed = await parseDocFile(file);
      const live = {};
      assets.forEach((a) => { live[a.ID] = a; });
      const keySet = (s) => new Set(splitLinks(s).map(fileKey));
      const same = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));
      const changes = []; const unknown = []; let clearing = 0;
      parsed.rows.forEach((r) => {
        const a = live[r.ID];
        if (!a) { unknown.push(r.ID); return; }
        const diff = parsed.cols.filter((c) => !same(keySet(a[c]), keySet(r[c])));
        if (!diff.length) return;
        diff.forEach((c) => { if ([...keySet(a[c])].some((x) => !keySet(r[c]).has(x))) clearing++; });
        changes.push({ id: r.ID, cols: diff, row: r });
      });
      setDocImport({ ...parsed, changes, unknown, clearing });
    } catch (err) {
      setError(err.message);
    }
  }
  async function applyDocImport() {
    setDocBusy(true);
    try {
      await api.importAssetDocs(docImport.changes.map((c) => c.row));
      alert(t('doc_import_done').replace('{n}', docImport.changes.length));
      setDocImport(null);
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setDocBusy(false);
    }
  }
  async function migrateLegacy() {
    const n = legacyGroups.reduce((s, g) => s + g.assets.length, 0);
    const q = legacyGroups.filter((g) => g.kind === 'proforma' && !g.existing).length;
    if (!confirm(t('inv_migrate_confirm').replace('{n}', n).replace('{m}', legacyGroups.filter((g) => !g.existing).length) + '\n' + t('inv_migrate_existing').replace('{k}', legacyGroups.filter((g) => g.existing).length) + (q ? '\n' + t('inv_migrate_quote').replace('{q}', q) : ''))) return;
    setMigrating(true);
    setError('');
    let done = 0;
    let failMsg = '';
    try {
      for (const g of legacyGroups) {
        if (g.existing) {
          await api.linkFatura(g.existing.ID, [], [], g.assets.map((a) => a.ID));
          done++;
          continue;
        }
        const sup = [...new Set(g.assets.map((a) => a.Tedarikci).filter(Boolean))];
        await api.createFatura({
          Tedarikci: sup.length === 1 ? sup[0] : '',
          FaturaTarihi: g.assets[0].SatinAlmaTarihi || '',
          BelgeLink: g.links.join(', '),
          OdemeDurumu: g.kind === 'proforma' ? 'TeklifFiyat' : 'Odenmedi',
          Notlar: (g.kind === 'proforma' ? 'Proforma - fatura bekleniyor. ' : '') + 'Envanter belgelerinden otomatik aktarildi (fatura no/tutar eksik olabilir): ' + g.assets.map((a) => a.ID).join(', ')
        }, [], [], g.assets.map((a) => a.ID));
        done++;
      }
      alert(t('inv_migrate_done').replace('{m}', done));
    } catch (e) {
      failMsg = e.message + ' (' + done + '/' + legacyGroups.length + ')';
    } finally {
      setMigrating(false);
      await load();
      if (failMsg) setError(failMsg);
    }
  }

  const linkedByFatura = useMemo(() => {
    const map = {};
    const slot = (id) => (map[id] = map[id] || { needs: [], sarf: [], assets: [] });
    needs.forEach((n) => { if (n.FaturaID) slot(n.FaturaID).needs.push(n); });
    siparisler.forEach((s) => { if (s.FaturaID) slot(s.FaturaID).sarf.push(s); });
    assets.forEach((a) => { if (a.FaturaID) slot(a.FaturaID).assets.push(a); });
    return map;
  }, [needs, siparisler, assets]);

  const counts = useMemo(() => {
    const c = { TeklifFiyat: 0, Odenmedi: 0, KismenOdendi: 0, Odendi: 0, Iade: 0, Iptal: 0 };
    faturalar.forEach((f) => { c[f.OdemeDurumu || 'Odenmedi'] = (c[f.OdemeDurumu || 'Odenmedi'] || 0) + 1; });
    return c;
  }, [faturalar]);

  // Durum bazinda tutar toplamlari (para birimine gore ayri) - tum faturalar uzerinden
  const totals = useMemo(() => {
    const tt = {};
    faturalar.forEach((f) => {
      const am = amountsOf(f);
      const st = f.OdemeDurumu || 'Odenmedi';
      if (!am) { tt[st] = tt[st] || {}; tt[st].__missing = (tt[st].__missing || 0) + 1; return; }
      const cur = f.ParaBirimi || 'TRY';
      tt[st] = tt[st] || {};
      const c = (tt[st][cur] = tt[st][cur] || { net: 0, gross: 0 });
      c.net += am.net; c.gross += am.gross;
    });
    return tt;
  }, [faturalar]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = faturalar
      .filter((f) => (filter === 'Hepsi' || (f.OdemeDurumu || 'Odenmedi') === filter))
      .filter((f) => !q || [f.FaturaNo, f.ID, f.Tedarikci, f.Notlar].some((v) => String(v || '').toLowerCase().includes(q)));
    if (!sort) {
      return list.sort((a, b) => String(b.FaturaTarihi || b.OlusturmaTarihi || '').localeCompare(String(a.FaturaTarihi || a.OlusturmaTarihi || '')));
    }
    const cnt = (f) => { const l = linkedByFatura[f.ID]; return l ? l.needs.length + l.sarf.length + l.assets.length : 0; };
    const val = {
      no: (f) => String(f.FaturaNo || f.ID || ''),
      supplier: (f) => String(f.Tedarikci || ''),
      date: (f) => String(f.FaturaTarihi || f.OlusturmaTarihi || ''),
      amount: (f) => { const am = amountsOf(f); return am ? am.net : null; },
      linked: cnt,
      status: (f) => String(f.OdemeDurumu || 'Odenmedi'),
      docs: (f) => splitLinks(f.BelgeLink).length,
    }[sort.key];
    const dir = sort.dir === 'asc' ? 1 : -1;
    return list.sort((a, b) => {
      const x = val(a), y = val(b);
      const ex = x === '' || x == null || Number.isNaN(x), ey = y === '' || y == null || Number.isNaN(y);
      if (ex || ey) return ex && ey ? 0 : ex ? 1 : -1; // bos degerler hep sonda
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'tr', { numeric: true, sensitivity: 'base' });
      return c * dir;
    });
  }, [faturalar, filter, search, sort, linkedByFatura]);

  function toggleSort(key) {
    setSort((cur) => (!cur || cur.key !== key ? { key, dir: 'asc' } : cur.dir === 'asc' ? { key, dir: 'desc' } : null));
  }
  const sortTh = (key, label) => (
    <th onClick={() => toggleSort(key)} style={{ cursor: 'pointer', userSelect: 'none' }} title="↕">
      {label}{sort && sort.key === key ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : <span style={{ opacity: 0.3 }}> ↕</span>}
    </th>
  );

  // Kaydettikten sonra listeyi tazele; "Kaydet ve belge yukle" ise fatura
  // artik KAYITLI (ID'si var) oldugundan, belge yukleyebilmek icin duzenleme
  // modunda yeniden ac.
  async function handleSaved(id, openAgain) {
    await load();
    setModal(openAgain && id ? { id } : null);
  }

  const modalFatura = modal && modal.id ? faturalar.find((f) => f.ID === modal.id) || null : null;

  return (
    <div>
      <div className="page-header">
        <div>
          <div className="page-title">{t('inv_title')}</div>
          <div className="page-sub">{t('inv_sub')}</div>
        </div>
        <div className="no-print" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <label className="btn btn-ghost" style={{ display: 'inline-flex', cursor: 'pointer' }}>
            📤 {t('doc_import_btn')}
            <input type="file" accept=".xlsx" hidden onChange={onDocFile} />
          </label>
          {legacyGroups.length > 0 && (
            <button className="btn btn-ghost" onClick={migrateLegacy} disabled={migrating}>{migrating ? '...' : `📥 ${t('inv_migrate_btn')} (${legacyGroups.reduce((s, g) => s + g.assets.length, 0)})`}</button>
          )}
          <button className="btn btn-ghost" onClick={() => setShowPlan(true)}>📅 {t('needs_monthly_plan')}</button>
          <button className="btn btn-ghost" onClick={() => setShowAuto(true)}>✨ {t('inv_auto_group')}</button>
          <button className="btn btn-primary" onClick={() => openModal({ mode: 'new' })} disabled={opening}>+ {t('inv_new')}</button>
        </div>
      </div>

      {docImport && (
        <Modal
          title={t('doc_import_btn')}
          onClose={() => setDocImport(null)}
          actions={
            <>
              <button className="btn btn-ghost" type="button" onClick={() => setDocImport(null)}>{t('btn_cancel')}</button>
              <button className="btn btn-primary" type="button" onClick={applyDocImport} disabled={docBusy || docImport.changes.length === 0}>{docBusy ? '...' : `${t('doc_import_apply')} (${docImport.changes.length})`}</button>
            </>
          }
        >
          <div className="page-sub" style={{ marginBottom: 8 }}>
            {t('doc_import_sheet')}: <strong>{docImport.sheet}</strong> · {docImport.rows.length} {t('doc_import_rows')} · {docImport.cols.join(', ')}
          </div>
          <div style={{ marginBottom: 8 }}>
            <strong>{docImport.changes.length}</strong> {t('doc_import_changed')}
            {docImport.clearing > 0 && <span style={{ color: 'var(--amber, #b7791f)' }}> · ⚠ {docImport.clearing} {t('doc_import_clearing')}</span>}
            {docImport.unknown.length > 0 && <div className="page-sub">{t('doc_import_unknown')}: {docImport.unknown.slice(0, 10).join(', ')}{docImport.unknown.length > 10 ? ' …' : ''}</div>}
          </div>
          <div style={{ border: '1px solid var(--border)', borderRadius: 8, maxHeight: 280, overflowY: 'auto', fontSize: 12.5 }}>
            {docImport.changes.map((c) => (
              <div key={c.id} style={{ padding: '6px 10px', borderBottom: '1px solid var(--border)' }}>
                <strong>{c.id}</strong> · {c.cols.join(', ')}
              </div>
            ))}
            {docImport.changes.length === 0 && <div className="empty-state">{t('doc_import_nochange')}</div>}
          </div>
          <div className="page-sub" style={{ marginTop: 8 }}>{t('doc_import_warn')}</div>
        </Modal>
      )}

      {error && <div className="card card-pad error-text" style={{ marginBottom: 14 }}>{error}</div>}

      <div className="stat-grid" style={{ marginBottom: 16 }}>
        {ODEME_DURUMU_OPTIONS.map((k) => (
          <div key={k} className="stat-card">
            <div className="label">{odemeDurumuLabel(k, lang)}</div>
            <div className="value" style={k === 'Odenmedi' && (counts[k] || 0) > 0 ? { color: 'var(--red)' } : undefined}>{counts[k] || 0}</div>
            <div className="mono" style={{ fontSize: 12, marginTop: 4, minHeight: 18, opacity: 0.85 }}>
              {Object.keys(totals[k] || {}).filter((c) => c !== '__missing').length === 0 ? <span style={{ opacity: 0.4 }}>—</span> : Object.entries(totals[k]).filter(([c]) => c !== '__missing').map(([cur, v]) => (
                <div key={cur} style={{ marginBottom: 3 }}>
                  <div>{fmtMoney(v.net)} {cur} <span style={{ opacity: 0.6, fontSize: 10.5 }}>{t('inv_kdv_excl')}</span></div>
                  <div style={{ opacity: 0.75 }}>{fmtMoney(v.gross)} {cur} <span style={{ opacity: 0.6, fontSize: 10.5 }}>{t('inv_kdv_incl')}</span></div>
                </div>
              ))}
              {(totals[k] && totals[k].__missing) ? <div style={{ opacity: 0.6, fontSize: 10.5 }}>⚠ {totals[k].__missing} {t('inv_no_amount')}</div> : null}
            </div>
          </div>
        ))}
      </div>

      <div className="toolbar" style={{ gap: 8, flexWrap: 'wrap' }}>
        {STATUS_FILTERS.map((s) => (
          <button key={s} className={`btn btn-sm ${filter === s ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setFilter(s)}>
            {s === 'Hepsi' ? t('needs_all') : odemeDurumuLabel(s, lang)}
          </button>
        ))}
        <input
          style={{ marginLeft: 'auto', minWidth: 220 }}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={`${t('inv_no')} / ${t('col_supplier')}`}
        />
      </div>

      {loading && <div className="spinner" />}

      {!loading && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {sortTh('no', t('inv_no'))}
                {sortTh('supplier', t('col_supplier'))}
                {sortTh('date', t('inv_date'))}
                {sortTh('amount', t('inv_amount'))}
                {sortTh('linked', t('inv_col_linked'))}
                {sortTh('status', t('needs_col_payment_status'))}
                {sortTh('docs', t('inv_docs'))}
                <th className="no-print"></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((f) => {
                const linked = linkedByFatura[f.ID] || { needs: [], sarf: [], assets: [] };
                const total = linked.needs.length + linked.sarf.length + linked.assets.length;
                const preview = linked.needs.slice(0, 2).map((n) => needText(n, lang))
                  .concat(linked.sarf.slice(0, Math.max(0, 2 - linked.needs.length)).map((s) => sarfText(s, t)))
                  .concat(linked.assets.slice(0, Math.max(0, 2 - linked.needs.length - linked.sarf.length)).map((a) => assetText(a)));
                const docs = splitLinks(f.BelgeLink);
                const st = f.OdemeDurumu || 'Odenmedi';
                return (
                  <tr key={f.ID} style={{ cursor: 'pointer' }} onClick={() => openModal({ id: f.ID })}>
                    <td style={{ fontWeight: 600 }}>
                      {faturaLabel(f)}
                      {f.FaturaNo && <div className="mono page-sub" style={{ fontSize: 11 }}>{f.ID}</div>}
                    </td>
                    <td>{f.Tedarikci || '—'}</td>
                    <td>{f.FaturaTarihi || '—'}</td>
                    <td className="mono">
                      {(() => {
                        const am = amountsOf(f);
                        if (!am) return '—';
                        return (
                          <>
                            <div>{fmtMoney(am.net)} {f.ParaBirimi || ''} <span className="page-sub" style={{ fontSize: 10.5 }}>{t('inv_kdv_excl')}</span></div>
                            <div className="page-sub" style={{ fontSize: 11.5 }}>{fmtMoney(am.gross)} {f.ParaBirimi || ''} {t('inv_kdv_incl')} (%{am.rate})</div>
                          </>
                        );
                      })()}
                    </td>
                    <td style={{ whiteSpace: 'normal', fontSize: 12.5 }}>
                      <strong>{total}</strong>
                      {preview.map((p, i) => <div key={i} className="page-sub" style={{ fontSize: 11.5 }}>{p}</div>)}
                      {total > 2 && <div className="page-sub" style={{ fontSize: 11.5 }}>+{total - 2}</div>}
                    </td>
                    <td>
                      <span className={`badge ${odemeBadgeClass(st)}`}>{odemeDurumuLabel(st, lang)}</span>
                      {f.OdemeTarihi && <div className="page-sub" style={{ fontSize: 11 }}>{f.OdemeTarihi}</div>}
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      {docs.length === 0 ? '—' : docs.map((u, i) => (
                        <div key={i}><a href={u} target="_blank" rel="noreferrer">{t('needs_proforma_doc_label')} {i + 1} ↗</a></div>
                      ))}
                      <ExtraDocs docs={extraDocsFor(linked.assets, linked.needs, f.BelgeLink)} t={t} compact />
                    </td>
                    <td className="no-print" onClick={(e) => e.stopPropagation()}>
                      <button className="btn btn-ghost btn-sm" onClick={() => openModal({ id: f.ID })}>{t('needs_edit')}</button>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr><td colSpan={8}><div className="empty-state">{faturalar.length === 0 ? t('inv_none') : t('no_results')}</div></td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {modal && (modal.mode === 'new' || modalFatura) && (
        <FaturaModal
          key={modal.mode === 'new' ? 'new' : modal.id}
          fatura={modal.mode === 'new' ? null : modalFatura}
          needs={needs}
          siparisler={siparisler}
          assets={assets}
          lists={lists}
          onClose={() => setModal(null)}
          onSaved={handleSaved}
          onDocsChanged={load}
        />
      )}

      {showPlan && (
        <MonthlyPlanExportModal needs={needs} faturalar={faturalar} faturaOnlyDefault onClose={() => setShowPlan(false)} />
      )}

      {showAuto && (
        <AutoGroupModal
          needs={needs}
          siparisler={siparisler}
          onClose={() => setShowAuto(false)}
          onDone={() => { setShowAuto(false); load(); }}
        />
      )}
    </div>
  );
}

// ============ Fatura olustur / duzenle ============
// Cihaz/satir kartlarindaki proforma, irsaliye, not belgeleri (etiketli, salt okunur linkler)
function ExtraDocs({ docs, t, compact }) {
  if (!docs || !docs.length) return null;
  const label = { proforma: t('doc_proforma'), irsaliye: t('doc_irsaliye'), not: t('doc_not') };
  const n = {};
  return (
    <div style={compact ? { marginTop: 4 } : undefined}>
      {docs.map((d, i) => {
        n[d.kind] = (n[d.kind] || 0) + 1;
        const refs = d.refs.length > 2 ? d.refs.slice(0, 2).join(', ') + ' +' + (d.refs.length - 2) : d.refs.join(', ');
        return (
          <div key={i} style={{ marginBottom: compact ? 0 : 4 }}>
            <a href={d.url} target="_blank" rel="noreferrer" style={compact ? { fontSize: 12 } : undefined}>{label[d.kind]} {n[d.kind]} ↗</a>
            {refs && <span className="page-sub" style={{ fontSize: 11, marginLeft: 6 }}>{refs}</span>}
          </div>
        );
      })}
    </div>
  );
}

function FaturaModal({ fatura, needs, siparisler, assets, lists, onClose, onSaved, onDocsChanged }) {
  const { t, lang } = useLang();
  const isNew = !fatura;
  const [form, setForm] = useState({
    FaturaNo: fatura?.FaturaNo || '',
    Tedarikci: fatura?.Tedarikci || '',
    FaturaTarihi: fatura?.FaturaTarihi || '',
    Tutar: fatura?.Tutar || '',
    ParaBirimi: fatura?.ParaBirimi || 'TRY',
    KDVOrani: fatura ? (fatura.KDVOrani ?? '') : String(DEFAULT_KDV),
    OdemeDurumu: fatura?.OdemeDurumu || 'Odenmedi',
    OdemeTarihi: fatura?.OdemeTarihi || '',
    Notlar: fatura?.Notlar || ''
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [docs, setDocs] = useState(splitLinks(fatura?.BelgeLink));
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [rowSearch, setRowSearch] = useState('');
  const [kindFilter, setKindFilter] = useState('all'); // all | rows | assets
  const [freeOnly, setFreeOnly] = useState(true); // true: baska faturaya bagli olanlari gizle
  const [limit, setLimit] = useState(MAX_PICKER_ROWS);

  // Bu faturaya HALEN bagli satirlar (modal acildigi andaki) - secimin baslangici.
  const initialKeys = useMemo(() => {
    const s = new Set();
    if (fatura) {
      needs.forEach((n) => { if (n.FaturaID === fatura.ID) s.add('need:' + n.ID); });
      siparisler.forEach((o) => { if (o.FaturaID === fatura.ID) s.add('sarf:' + o.ID); });
      assets.forEach((a) => { if (a.FaturaID === fatura.ID) s.add('asset:' + a.ID); });
    }
    return s;
  }, [fatura, needs, siparisler, assets]);
  const [selected, setSelected] = useState(() => new Set(initialKeys));

  // Secilebilir satirlar: TUM durumlar (Bekleyen/Siparis Verildi/Karsilandi/Iptal).
  // Baska faturaya bagli satirlar da listelenir (sonda, fatura ID'siyle); secilirse bu faturaya tasinir.
  const candidates = useMemo(() => {
    const out = [];
    needs.forEach((n) => {
      out.push({ key: 'need:' + n.ID, kind: 'need', row: n, text: needText(n, lang) });
    });
    siparisler.forEach((s) => {
      out.push({ key: 'sarf:' + s.ID, kind: 'sarf', row: s, text: sarfText(s, t) });
    });
    assets.forEach((a) => {
      out.push({ key: 'asset:' + a.ID, kind: 'asset', row: a, text: assetText(a) });
    });
    out.sort((a, b) => {
      const rank = (c) => (initialKeys.has(c.key) ? 0 : c.row.FaturaID ? 2 : 1);
      const ai = rank(a);
      const bi = rank(b);
      if (ai !== bi) return ai - bi;
      return rowDate(b.row).localeCompare(rowDate(a.row));
    });
    return out;
  }, [needs, siparisler, assets, fatura, initialKeys, lang, t]);

  // Secili cihazlarin / satirlarin diger belgeleri (proforma, irsaliye, not): salt okunur gosterim
  const extraDocs = useMemo(() => extraDocsFor(
    assets.filter((a) => selected.has('asset:' + a.ID)),
    needs.filter((n) => selected.has('need:' + n.ID)),
    fatura && fatura.BelgeLink
  ), [assets, needs, selected, fatura]);

  const shownRows = useMemo(() => {
    const q = rowSearch.trim().toLowerCase();
    const byKind = candidates
      .filter((c) => kindFilter === 'all' || (kindFilter === 'assets' ? c.kind === 'asset' : c.kind !== 'asset'))
      .filter((c) => !freeOnly || initialKeys.has(c.key) || selected.has(c.key) || !c.row.FaturaID);
    const list = q
      ? byKind.filter((c) => (c.text + ' ' + (c.row.Tedarikci || '') + ' ' + (c.row.Durum || '') + ' ' + (c.row.Kategori || '')).toLowerCase().includes(q))
      : byKind;
    return list;
  }, [candidates, rowSearch, kindFilter, freeOnly, initialKeys, selected]);

  const selectedTotals = useMemo(() => {
    const totals = {};
    candidates.forEach((c) => {
      if (!selected.has(c.key) || c.kind !== 'need' || !c.row.Fiyat) return;
      const cur = c.row.ParaBirimi || 'TRY';
      totals[cur] = (totals[cur] || 0) + Number(c.row.Fiyat);
    });
    return totals;
  }, [candidates, selected]);

  // Yeni secilen satirlardan kacinin odeme durumu faturanin durumundan FARKLI (uyari icin).
  const willChange = useMemo(() => {
    let n = 0;
    candidates.forEach((c) => {
      if (!selected.has(c.key) || initialKeys.has(c.key) || c.kind === 'asset') return;
      if ((c.row.OdemeDurumu || 'Odenmedi') !== form.OdemeDurumu) n++;
    });
    return n;
  }, [candidates, selected, initialKeys, form.OdemeDurumu]);

  // Baska bir faturaya bagli olup bu faturaya TASINACAK kayitlar (cihaz dahil).
  const movedFromOther = useMemo(() => candidates.filter((c) => selected.has(c.key) && !initialKeys.has(c.key) && c.row.FaturaID && c.row.FaturaID !== (fatura && fatura.ID)), [candidates, selected, initialKeys, fatura]);

  function toggle(key) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }

  function setPaymentStatus(value) {
    setForm((f) => {
      const today = new Date().toISOString().slice(0, 10);
      let tarih = f.OdemeTarihi;
      if (value === 'Odenmedi' || value === 'TeklifFiyat' || value === 'Iptal') tarih = '';
      else if (!tarih) tarih = today;
      return { ...f, OdemeDurumu: value, OdemeTarihi: tarih };
    });
  }

  async function submit(openDocsAfter) {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const needIds = [...selected].filter((k) => k.startsWith('need:')).map((k) => k.slice(5));
      const sarfIds = [...selected].filter((k) => k.startsWith('sarf:')).map((k) => k.slice(5));
      const assetIds = [...selected].filter((k) => k.startsWith('asset:')).map((k) => k.slice(6));
      let id = fatura?.ID;
      if (isNew) {
        const res = await api.createFatura(form, needIds, sarfIds, assetIds);
        id = res.id;
      } else {
        await api.updateFatura(fatura.ID, form, needIds, sarfIds, assetIds);
      }
      onSaved(id, openDocsAfter);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  async function handleFileUpload(e) {
    const file = e.target.files[0];
    if (!file || !fatura) return;
    setUploading(true);
    setUploadError('');
    try {
      const base64 = await fileToBase64(file);
      const res = await api.uploadFile({ assetId: fatura.ID, filename: file.name, mimeType: file.type, base64, sheetName: 'Faturalar', linkColumn: 'BelgeLink' });
      setDocs((prev) => [...prev, res.url]);
      if (onDocsChanged) onDocsChanged(); // liste de yeni belgeyi hemen gorsun
    } catch (err) {
      setUploadError(err.message);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  async function handleDelete() {
    if (!confirm(t('inv_delete_confirm'))) return;
    setSaving(true);
    try {
      await api.deleteFatura(fatura.ID);
      onSaved(null, false);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  return (
    <Modal
      title={isNew ? t('inv_new') : `${t('inv_edit')} · ${faturaLabel(fatura)}`}
      onClose={onClose}
      actions={
        <>
          {!isNew && <button className="btn btn-danger" type="button" onClick={handleDelete} disabled={saving} style={{ marginRight: 'auto' }}>{t('btn_delete')}</button>}
          <button className="btn btn-ghost" type="button" onClick={onClose}>{t('btn_cancel')}</button>
          {isNew && <button className="btn btn-ghost" type="button" onClick={() => submit(true)} disabled={saving}>{t('inv_save_and_upload')}</button>}
          <button className="btn btn-primary" type="button" onClick={() => submit(false)} disabled={saving}>{saving ? '...' : t('btn_save')}</button>
        </>
      }
    >
      <form onSubmit={(e) => { e.preventDefault(); submit(false); }}>
        <div className="form-grid">
          <div className="field">
            <label>{t('inv_no')}</label>
            <input value={form.FaturaNo} onChange={(e) => setForm({ ...form, FaturaNo: e.target.value })} />
          </div>
          <div className="field">
            <label>{t('inv_date')}</label>
            <input type="date" value={form.FaturaTarihi} onChange={(e) => setForm({ ...form, FaturaTarihi: e.target.value })} />
          </div>
        </div>
        <div className="field">
          <label>{t('col_supplier')}</label>
          <input list="fatura-tedarikci" value={form.Tedarikci} onChange={(e) => setForm({ ...form, Tedarikci: e.target.value })} />
          <datalist id="fatura-tedarikci">
            {lists.Tedarikci?.map((td) => <option key={td} value={td} />)}
          </datalist>
        </div>
        <div className="form-grid">
          <div className="field">
            <label>{t('inv_amount')} ({t('inv_kdv_excl')})</label>
            <input type="number" step="0.01" value={form.Tutar} onChange={(e) => setForm({ ...form, Tutar: e.target.value })} />
            {Object.keys(selectedTotals).length > 0 && (
              <div className="page-sub" style={{ marginTop: 4 }}>
                Σ {Object.entries(selectedTotals).map(([cur, v]) => `${Number(v).toLocaleString('tr-TR')} ${cur}`).join(' + ')}
              </div>
            )}
          </div>
          <div className="field">
            <label>{t('col_currency')}</label>
            <select value={form.ParaBirimi} onChange={(e) => setForm({ ...form, ParaBirimi: e.target.value })}>
              {(lists.ParaBirimi?.length ? lists.ParaBirimi : ['TRY', 'USD', 'EUR', 'RUB']).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="field">
            <label>{t('inv_kdv_rate')}</label>
            <input type="number" step="0.01" min="0" placeholder={String(DEFAULT_KDV)} value={form.KDVOrani} onChange={(e) => setForm({ ...form, KDVOrani: e.target.value })} />
            {form.KDVOrani === '' && form.ParaBirimi !== 'TRY' && <div className="page-sub" style={{ marginTop: 4, color: 'var(--amber, #b45309)' }}>⚠ {t('inv_kdv_foreign_hint')}</div>}
          </div>
          <div className="field">
            <label>{t('inv_amount')} ({t('inv_kdv_incl')})</label>
            <div className="mono" style={{ padding: '9px 0' }}>
              {(() => {
                const am = amountsOf({ Tutar: form.Tutar, KDVOrani: form.KDVOrani });
                return am ? `${fmtMoney(am.gross)} ${form.ParaBirimi} · ${t('inv_kdv_word')} ${fmtMoney(am.kdv)} (%${am.rate})` : '—';
              })()}
            </div>
          </div>
        </div>

        <div className="section-title" style={{ marginTop: 6 }}>{t('needs_payment_section')}</div>
        <div className="form-grid">
          <div className="field">
            <label>{t('needs_col_payment_status')}</label>
            <select value={form.OdemeDurumu} onChange={(e) => setPaymentStatus(e.target.value)}>
              {ODEME_DURUMU_OPTIONS.map((k) => <option key={k} value={k}>{odemeDurumuLabel(k, lang)}</option>)}
            </select>
          </div>
          <div className="field">
            <label>{t('needs_col_payment_date')}</label>
            <input type="date" value={form.OdemeTarihi} onChange={(e) => setForm({ ...form, OdemeTarihi: e.target.value })} />
          </div>
        </div>
        <div className="page-sub" style={{ marginBottom: 8 }}>{t('inv_propagate_note')}</div>

        <div className="field">
          <label>{t('col_notes')}</label>
          <input value={form.Notlar} onChange={(e) => setForm({ ...form, Notlar: e.target.value })} />
        </div>

        <div className="section-title" style={{ marginTop: 6 }}>{t('inv_docs')}</div>
        {isNew ? (
          <div className="page-sub" style={{ marginBottom: 10 }}>{t('inv_docs_save_first')}</div>
        ) : (
          <>
            {docs.length > 0
              ? docs.map((url, i) => (
                  <div key={i} style={{ marginBottom: 6 }}>
                    <a href={url} target="_blank" rel="noreferrer">{t('needs_proforma_doc_label')} {i + 1} ↗</a>
                  </div>
                ))
              : <div className="page-sub" style={{ marginBottom: 10 }}>{t('detail_no_docs')}</div>}
            <label className="btn btn-ghost btn-sm" style={{ display: 'inline-flex' }}>
              {uploading ? '...' : `+ ${t('detail_upload')}`}
              <input type="file" hidden onChange={handleFileUpload} disabled={uploading} />
            </label>
            {uploadError && <div className="error-text" style={{ marginTop: 8 }}>{uploadError}</div>}
            {extraDocs.length > 0 && (
              <div style={{ marginTop: 12 }}>
                <div className="page-sub" style={{ marginBottom: 4 }}>{t('inv_other_docs')}</div>
                <ExtraDocs docs={extraDocs} t={t} />
              </div>
            )}
          </>
        )}

        <div className="section-title" style={{ marginTop: 14 }}>
          {t('inv_linked_rows')} <span className="page-sub">({selected.size} {t('inv_selected_count')})</span>
        </div>
        <div className="page-sub" style={{ marginBottom: 8 }}>{t('inv_pick_hint')}</div>
        <div style={{ display: 'flex', gap: 6, marginBottom: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {[['all', t('needs_all')], ['rows', t('inv_kind_rows')], ['assets', t('inv_kind_assets')]].map(([k, label]) => (
            <button key={k} type="button" className={`btn btn-sm ${kindFilter === k ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setKindFilter(k)}>{label}</button>
          ))}
          <label style={{ fontSize: 12.5, marginLeft: 8, display: 'inline-flex', gap: 5, alignItems: 'center' }}>
            <input type="checkbox" checked={freeOnly} onChange={(e) => setFreeOnly(e.target.checked)} /> {t('inv_free_only')}
          </label>
        </div>
        <input
          value={rowSearch}
          onChange={(e) => setRowSearch(e.target.value)}
          placeholder={t('inv_search_rows')}
          style={{ width: '100%', marginBottom: 8 }}
        />
        <div style={{ border: '1px solid var(--border)', borderRadius: 8, maxHeight: 260, overflowY: 'auto' }}>
          {shownRows.slice(0, limit).map((c) => {
            const r = c.row;
            return (
              <label key={c.key} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '7px 10px', borderBottom: '1px solid var(--border)', fontSize: 12.5, cursor: 'pointer' }}>
                <input type="checkbox" checked={selected.has(c.key)} onChange={() => toggle(c.key)} style={{ marginTop: 3 }} />
                <span style={{ flex: 1 }}>
                  <div>{c.text}</div>
                  <div className="page-sub" style={{ fontSize: 11.5 }}>
                    {[r.Tedarikci, rowDate(r), r.Fiyat ? `${r.Fiyat} ${r.ParaBirimi || ''}` : '', r.Durum, r.FaturaID && !initialKeys.has(c.key) ? `🧾 ${r.FaturaID}` : ''].filter(Boolean).join(' · ')}
                  </div>
                </span>
                {c.kind === 'asset' ? (
                  <span className="badge badge-gray" style={{ fontSize: 10 }}>{r.Durum || t('inv_kind_assets')}</span>
                ) : (
                  <span className={`badge ${odemeBadgeClass(r.OdemeDurumu || 'Odenmedi')}`} style={{ fontSize: 10 }}>
                    {odemeDurumuLabel(r.OdemeDurumu || 'Odenmedi', lang)}
                  </span>
                )}
              </label>
            );
          })}
          {shownRows.length === 0 && <div className="empty-state">{t('no_results')}</div>}
          {shownRows.length > limit && (
            <div style={{ padding: 8 }}>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLimit((l) => l + MAX_PICKER_ROWS)}>
                {t('inv_show_more')} (+{shownRows.length - limit})
              </button>
            </div>
          )}
        </div>
        {movedFromOther.length > 0 && (
          <div className="page-sub" style={{ marginTop: 8, color: 'var(--amber, #b7791f)' }}>
            ⚠ {movedFromOther.length} {t('inv_will_move')}: {movedFromOther.slice(0, 5).map((c) => `${c.row.ID} (${c.row.FaturaID})`).join(', ')}{movedFromOther.length > 5 ? ' …' : ''}
          </div>
        )}
        {willChange > 0 && (
          <div className="page-sub" style={{ marginTop: 8, color: 'var(--amber, #b7791f)' }}>
            ⚠ {willChange} {t('inv_will_change')}
          </div>
        )}

        {error && <div className="error-text" style={{ marginTop: 10 }}>{error}</div>}
      </form>
    </Modal>
  );
}

// ============ Mevcut satirlardan otomatik fatura onerisi ============
function AutoGroupModal({ needs, siparisler, onClose, onDone }) {
  const { t, lang } = useLang();
  const [groups, setGroups] = useState(null);
  const [checked, setChecked] = useState({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.suggestFaturaGroups()
      .then((g) => {
        setGroups(g);
        const c = {};
        g.forEach((x) => { c[x.key] = true; });
        setChecked(c);
      })
      .catch((e) => { setError(e.message); setGroups([]); });
  }, []);

  const needById = useMemo(() => { const m = {}; needs.forEach((n) => { m[n.ID] = n; }); return m; }, [needs]);
  const sarfById = useMemo(() => { const m = {}; siparisler.forEach((s) => { m[s.ID] = s; }); return m; }, [siparisler]);

  async function create() {
    setSaving(true);
    setError('');
    try {
      const chosen = groups.filter((g) => checked[g.key]).map((g) => ({ key: g.key }));
      const res = await api.createFaturalarFromGroups(chosen);
      alert(`${res.created} ${t('inv_auto_group_done')}`);
      onDone();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  const chosenCount = groups ? groups.filter((g) => checked[g.key]).length : 0;

  return (
    <Modal
      title={t('inv_auto_group_title')}
      onClose={onClose}
      actions={
        <>
          <button className="btn btn-ghost" onClick={onClose}>{t('btn_cancel')}</button>
          <button className="btn btn-primary" onClick={create} disabled={saving || chosenCount === 0}>
            {saving ? '...' : `${t('inv_auto_group_create')} (${chosenCount})`}
          </button>
        </>
      }
    >
      <div className="page-sub" style={{ marginBottom: 12 }}>{t('inv_auto_group_desc')}</div>
      {groups === null && <div className="spinner" />}
      {groups && groups.length === 0 && !error && <div className="empty-state">{t('inv_auto_group_none')}</div>}
      {groups && groups.map((g) => {
        const labels = g.needIds.map((id) => needById[id] && needText(needById[id], lang))
          .concat(g.sarfIds.map((id) => sarfById[id] && sarfText(sarfById[id], t))).filter(Boolean);
        const docCount = splitLinks(g.BelgeLink).length;
        return (
          <label key={g.key} style={{ display: 'flex', gap: 10, padding: '10px 12px', border: '1px solid var(--border)', borderRadius: 8, marginBottom: 8, cursor: 'pointer' }}>
            <input type="checkbox" checked={!!checked[g.key]} onChange={(e) => setChecked({ ...checked, [g.key]: e.target.checked })} style={{ marginTop: 3 }} />
            <span style={{ flex: 1 }}>
              <div style={{ fontWeight: 600 }}>
                {g.Tedarikci} · {g.SiparisTarihi}{' '}
                <span className={`badge ${odemeBadgeClass(g.OdemeDurumu)}`} style={{ fontSize: 10 }}>{odemeDurumuLabel(g.OdemeDurumu, lang)}</span>
              </div>
              <div className="page-sub" style={{ fontSize: 12, whiteSpace: 'normal' }}>
                {g.needIds.length + g.sarfIds.length} {t('inv_selected_lines')}{docCount > 0 ? ` · ${docCount} ${t('inv_invoice_docs').toLowerCase()}` : ''}
              </div>
              <div className="page-sub" style={{ fontSize: 11.5, whiteSpace: 'normal' }}>{labels.join(' | ')}</div>
            </span>
          </label>
        );
      })}
      {error && <div className="error-text">{error}</div>}
    </Modal>
  );
}
