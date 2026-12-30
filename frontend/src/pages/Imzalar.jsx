import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useLang } from '../i18n.jsx';
import { isDirectoryPerson } from '../employeeScopes.js';
import { DEFAULT_COMPANY, signatureDefaults, buildSignatureHtml, buildSignaturePage, copySignatureRich } from '../signature.js';
import { toAsciiChars } from '../exportUtils.js';

export default function Imzalar() {
  const { t } = useLang();
  const [params] = useSearchParams();
  const wanted = params.get('p') || '';
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(wanted);
  const [f, setF] = useState({ nameLat: '', nameRu: '', title: '', phone: '', email: '' });
  const [company, setCompany] = useState(DEFAULT_COMPANY);
  const [msg, setMsg] = useState('');
  const frameRef = useRef(null);
  const [frameH, setFrameH] = useState(260);

  useEffect(() => {
    api.getEmployees().then(setEmployees).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, []);

  const people = useMemo(() => {
    const list = employees.filter((e) => e.AdSoyad && (isDirectoryPerson(e) || e.AdSoyad === wanted));
    return list.sort((a, b) => String(a.AdSoyad).localeCompare(String(b.AdSoyad), 'tr'));
  }, [employees, wanted]);

  // Kisi secilince alanlari calisan kaydindan doldur (sonra elle duzeltilebilir).
  useEffect(() => {
    const emp = employees.find((e) => e.AdSoyad === selected);
    if (emp) { setF(signatureDefaults(emp)); setMsg(''); }
  }, [selected, employees]);

  const html = useMemo(() => (f.nameLat ? buildSignatureHtml(f, company) : ''), [f, company]);
  const set = (k) => (e) => { setF((p) => ({ ...p, [k]: e.target.value })); setMsg(''); };
  const setC = (k) => (e) => setCompany((p) => ({ ...p, [k]: e.target.value }));

  function fitFrame() {
    const d = frameRef.current && frameRef.current.contentDocument;
    if (d && d.body) setFrameH(Math.max(200, d.body.scrollHeight + 8));
  }

  function copy() {
    const d = frameRef.current && frameRef.current.contentDocument;
    const ok = d && d.body && copySignatureRich(d.body, html);
    setMsg(ok ? t('sig_copied') : t('sig_copy_failed'));
  }

  function download() {
    const page = buildSignaturePage(f, company);
    const blob = new Blob([page], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'STS-Imza-' + (toAsciiChars(f.nameLat).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'calisan') + '.html';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  if (loading) return <div className="spinner" />;
  if (error) return <div className="card card-pad" style={{ background: 'var(--red-soft)', borderColor: 'var(--red)' }}>⚠️ {t('error_loading_data')}: {error}</div>;

  return (
    <div>
      <div className="page-header">
        <div>
          <div className="page-title">{t('sig_title')}</div>
          <div className="page-sub">{t('sig_sub')}</div>
        </div>
      </div>

      <div className="card card-pad" style={{ marginBottom: 16 }}>
        <div className="field" style={{ maxWidth: 420 }}>
          <label>{t('sig_pick')}</label>
          <select value={selected} onChange={(e) => setSelected(e.target.value)}>
            <option value="">{t('sig_pick_ph')}</option>
            {people.map((e) => <option key={e.PersonelID || e.AdSoyad} value={e.AdSoyad}>{e.AdSoyad}</option>)}
          </select>
        </div>

        {selected && (
          <>
            <div className="form-grid">
              <div className="field"><label>{t('sig_name_lat')}</label><input value={f.nameLat} onChange={set('nameLat')} /></div>
              <div className="field"><label>{t('sig_name_ru')}</label><input value={f.nameRu} onChange={set('nameRu')} /><div className="page-sub" style={{ marginTop: 4 }}>{t('sig_ru_hint')}</div></div>
              <div className="field full"><label>{t('sig_job')}</label><input value={f.title} onChange={set('title')} /></div>
              <div className="field"><label>{t('sig_phone')}</label><input value={f.phone} onChange={set('phone')} /></div>
              <div className="field"><label>{t('sig_email')}</label><input value={f.email} onChange={set('email')} /></div>
            </div>
            <details style={{ marginTop: 6 }}>
              <summary style={{ cursor: 'pointer', fontSize: 13, fontWeight: 600 }}>{t('sig_company_block')}</summary>
              <div className="form-grid" style={{ marginTop: 10 }}>
                <div className="field full"><label>{t('sig_company_name')}</label><input value={company.name} onChange={setC('name')} /></div>
                <div className="field"><label>{t('sig_company_l1')}</label><input value={company.line1} onChange={setC('line1')} /></div>
                <div className="field"><label>{t('sig_company_l2')}</label><input value={company.line2} onChange={setC('line2')} /></div>
                <div className="field"><label>{t('sig_company_phone')}</label><input value={company.phone} onChange={setC('phone')} /></div>
                <div className="field"><label>{t('sig_company_tax')}</label><input value={company.tax} onChange={setC('tax')} /></div>
              </div>
            </details>
          </>
        )}
      </div>

      {selected && html && (
        <div className="card card-pad">
          <div className="section-title" style={{ marginTop: 0 }}>{t('sig_preview')}</div>
          {/* Onizleme ayri bir cerceve (iframe) icinde: uygulamanin CSS'i imzayi bozmaz, gorunen = kopyalanan */}
          <iframe
            ref={frameRef}
            title={t('sig_preview')}
            srcDoc={`<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;padding:20px;background:#fff}</style></head><body>${html}</body></html>`}
            onLoad={fitFrame}
            style={{ width: '100%', height: frameH, border: '1px solid var(--border, #dfe5ea)', background: '#fff', display: 'block' }}
          />
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginTop: 16 }}>
            <button className="btn btn-primary" onClick={copy}>📋 {t('sig_copy')}</button>
            <button className="btn btn-ghost" onClick={download}>⬇ {t('sig_download')}</button>
            {msg && <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--accent)' }}>{msg}</span>}
          </div>
          <ol style={{ margin: '16px 0 0', paddingLeft: 20, fontSize: 13, lineHeight: 1.7 }}>
            <li>{t('sig_step1')}</li>
            <li>{t('sig_step2')}</li>
            <li>{t('sig_step3')}</li>
          </ol>
        </div>
      )}
    </div>
  );
}
