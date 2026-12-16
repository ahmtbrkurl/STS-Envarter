import { useEffect, useState } from 'react';
import { withInvoiceDocs } from '../faturaUtils.js';
import { api, BASE_URL } from '../api';
import { useAuth } from '../context/AuthContext.jsx';
import { useLang } from '../i18n.jsx';
import template from '../reportTemplate.html?raw';
import { buildReportData, buildManagementHtml, formatPin } from '../managementHtml.js';

const EP_KEY = 'envanter_public_gas_url';
const isGas = (u) => /^https:\/\/script\.google\.com\//.test(u || '');

function statusOf(r) {
  if (r.Durum !== 'Aktif') return 'revoked';
  const today = new Date().toISOString().slice(0, 10);
  if (r.SonKullanma && today > String(r.SonKullanma).slice(0, 10)) return 'expired';
  return 'active';
}

export default function YonetimRaporu() {
  const { t } = useLang();
  const { userName } = useAuth();
  const [endpoint, setEndpoint] = useState(isGas(BASE_URL) ? BASE_URL : (localStorage.getItem(EP_KEY) || ''));
  const [days, setDays] = useState(30);
  const [note, setNote] = useState('');
  const [encrypted, setEncrypted] = useState(true);
  const [shown, setShown] = useState({}); // PIN'i gosterilen raporlar
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null); // { pin, raporId, expires, fileName }
  const [copied, setCopied] = useState(false);
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const endpointFixed = isGas(BASE_URL);

  function loadReports() {
    api.getYonetimRaporlari().then(setReports).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }
  useEffect(loadReports, []);

  async function handleCreate() {
    setError(''); setResult(null); setCopied(false);
    const ep = endpoint.trim();
    if (!isGas(ep)) { setError(t('yon_endpoint_hint')); return; }
    setBusy(true);
    try {
      if (!endpointFixed) localStorage.setItem(EP_KEY, ep);
      const [employees, inventory, needs, faturalar, rates, sarf] = await Promise.all([api.getEmployees(), api.getInventory(), api.getNeeds(), api.getFaturalar(), api.getCurrentRates().catch(() => null), api.getSarfSiparisleri().catch(() => [])]);
      const data = buildReportData({ employees, inventory: withInvoiceDocs(inventory, faturalar), needs, faturalar, sarf });
      const built = await buildManagementHtml({ template, data, endpoint: ep, validDays: Number(days) || 30, encrypted, rates });
      // ONCE sunucuya kaydet (basarisizsa dosya indirilmez - kayitsiz/gecersiz rapor olusmasin).
      await api.yonetimRaporKaydet({ raporId: built.raporId, authHash: built.authHash, sonKullanma: built.expires, aciklama: note.trim(), pin: built.pin }, userName);
      const fileName = `STS-Yonetim-Raporu-${new Date().toISOString().slice(0, 10)}-${built.raporId}.html`;
      const url = URL.createObjectURL(new Blob([built.html], { type: 'text/html;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url; a.download = fileName;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      setResult({ pin: built.pin, encrypted: built.encrypted, raporId: built.raporId, expires: built.expires, fileName });
      setNote('');
      loadReports();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleReport(r) {
    const revoke = statusOf(r) === 'active';
    if (revoke && !window.confirm(t('yon_revoke_confirm'))) return;
    try {
      await api.yonetimRaporDurum(r.RaporID, revoke ? 'Iptal' : 'Aktif', userName);
      loadReports();
    } catch (e) { setError(e.message); }
  }

  async function copyPin() {
    try { await navigator.clipboard.writeText(result.pin); setCopied(true); } catch { /* sessizce gec */ }
  }

  const st = { active: ['badge-accent', t('yon_status_active')], revoked: ['badge-red', t('yon_status_revoked')], expired: ['badge-gray', t('yon_status_expired')] };

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>{t('yon_report_title')}</h1>
          <div className="page-sub">{t('yon_report_desc')}</div>
        </div>
      </div>

      {error && <div className="error-text" style={{ marginBottom: 12 }}>{error}</div>}

      <div className="card" style={{ padding: 16, marginBottom: 16 }}>
        <div className="form-grid">
          <div className="field">
            <label>{t('yon_valid_days')}</label>
            <select value={days} onChange={(e) => setDays(e.target.value)}>
              {[7, 14, 30, 60, 90].map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
          <div className="field">
            <label>{t('yon_protection')}</label>
            <select value={encrypted ? '1' : '0'} onChange={(e) => setEncrypted(e.target.value === '1')}>
              <option value="1">{t('yon_protect_pin')}</option>
              <option value="0">{t('yon_protect_none')}</option>
            </select>
          </div>
          <div className="field">
            <label>{t('yon_note')}</label>
            <input type="text" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
        {!endpointFixed && (
          <div className="field">
            <label>{t('yon_endpoint')}</label>
            <input type="url" value={endpoint} placeholder="https://script.google.com/macros/s/.../exec" onChange={(e) => setEndpoint(e.target.value)} />
            <div className="page-sub" style={{ marginTop: 4 }}>{t('yon_endpoint_hint')}</div>
          </div>
        )}
        <div style={{ marginTop: 14 }}>
          <button className="btn btn-primary" onClick={handleCreate} disabled={busy}>{busy ? t('yon_creating') : '📄 ' + t('yon_create')}</button>
        </div>
      </div>

      {result && (
        <div className="card" style={{ padding: 16, marginBottom: 16, borderLeft: '4px solid var(--amber, #d98b00)' }}>
          {result.encrypted ? (
            <>
              <div style={{ fontWeight: 600 }}>{t('yon_pin_title')} · {result.raporId}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, margin: '10px 0', flexWrap: 'wrap' }}>
                <span style={{ fontSize: 34, letterSpacing: 6, fontWeight: 700, fontFamily: 'monospace' }}>{formatPin(result.pin)}</span>
                <button className="btn btn-ghost btn-sm" onClick={copyPin}>{copied ? t('yon_copied') : t('yon_copy')}</button>
              </div>
              <div style={{ fontSize: 13 }}>⚠️ {t('yon_pin_warn')}</div>
            </>
          ) : (
            <>
              <div style={{ fontWeight: 600 }}>{t('yon_plain_title')} · {result.raporId}</div>
              <div style={{ fontSize: 13, marginTop: 6 }}>⚠️ {t('yon_plain_warn')}</div>
            </>
          )}
          <div className="page-sub" style={{ marginTop: 6 }}>{result.fileName} · {t('yon_col_expires')}: {result.expires}</div>
        </div>
      )}

      <h2 style={{ fontSize: 16, margin: '8px 0' }}>{t('yon_reports_title')}</h2>
      {loading ? <div className="spinner" /> : reports.length === 0 ? (
        <div className="empty-state">{t('yon_no_reports')}</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('yon_col_report')}</th><th>{t('yon_col_created')}</th><th>{t('yon_col_expires')}</th>
                <th>{t('yon_col_sent')}</th><th>PIN</th><th>{t('yon_col_status')}</th><th />
              </tr>
            </thead>
            <tbody>
              {reports.map((r) => {
                const s = statusOf(r);
                return (
                  <tr key={r.RaporID}>
                    <td><b>{r.RaporID}</b>{r.Aciklama && <div className="page-sub">{r.Aciklama}</div>}</td>
                    <td>{r.OlusturmaTarihi}</td>
                    <td>{String(r.SonKullanma || '').slice(0, 10)}</td>
                    <td>{r.GonderimSayisi || 0}{r.SonGonderim ? <div className="page-sub">{r.SonGonderim}</div> : null}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {r.Pin ? (
                        <>
                          <span style={{ fontFamily: 'monospace', letterSpacing: 2 }}>{shown[r.RaporID] ? formatPin(String(r.Pin)) : '••••-••••'}</span>{' '}
                          <button className="btn btn-ghost btn-sm" onClick={() => setShown((v) => ({ ...v, [r.RaporID]: !v[r.RaporID] }))}>{shown[r.RaporID] ? t('yon_hide') : t('yon_show')}</button>
                        </>
                      ) : <span className="page-sub">{t('yon_no_pin')}</span>}
                    </td>
                    <td><span className={`badge ${st[s][0]}`}>{st[s][1]}</span></td>
                    <td>
                      {s !== 'expired' && (
                        <button className="btn btn-ghost btn-sm" onClick={() => toggleReport(r)}>{s === 'active' ? t('yon_revoke') : t('yon_reactivate')}</button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
