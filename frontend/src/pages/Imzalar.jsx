import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useLang } from '../i18n.jsx';
import { isDirectoryPerson } from '../employeeScopes.js';
import { DEFAULT_COMPANY, signatureDefaults, buildSignatureHtml, buildSignaturePage } from '../signature.js';
import { buildSignatureDocx } from '../signatureDocx.js';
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
  const page = useMemo(() => (f.nameLat ? buildSignaturePage(f, company) : ''), [f, company]);
  const set = (k) => (e) => { setF((p) => ({ ...p, [k]: e.target.value })); setMsg(''); };
  const setC = (k) => (e) => setCompany((p) => ({ ...p, [k]: e.target.value }));

  function fitFrame() {
    const d = frameRef.current && frameRef.current.contentDocument;
    if (d && d.body) setFrameH(Math.max(200, d.body.scrollHeight + 8));
  }

  // Kopyalama sablondaki (STS-Web-Imzasi.html) ile AYNI yontemle yapilir: 'copy' olayinda panoya #kap'in
  // innerHTML'i text/html, innerText'i text/plain olarak yazilir. Boylece Outlook'a giden icerik sablonla birebir ayni olur.
  function copy() {
    const d = frameRef.current && frameRef.current.contentDocument;
    const K = d && d.getElementById('kap');
    if (!K) { setMsg(t('sig_copy_failed')); return; }
    let ok = false;
    const handler = (e) => { e.clipboardData.setData('text/html', K.innerHTML); e.clipboardData.setData('text/plain', K.innerText); e.preventDefault(); ok = true; };
    const ta = document.createElement('textarea'); // secili bir sey olmazsa 'copy' olayi tetiklenmeyebilir
    ta.value = ' ';
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    document.addEventListener('copy', handler);
    try { document.execCommand('copy'); } catch { /* sessizce gec */ }
    document.removeEventListener('copy', handler);
    ta.remove();
    setMsg(ok ? t('sig_copied') : t('sig_copy_failed'));
  }

  const fileSlug = () => toAsciiChars(f.nameLat).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'calisan';

  async function downloadDocx() {
    try {
      const blob = await buildSignatureDocx(f, company);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'STS-E-posta-Imzasi-' + fileSlug() + '.docx';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setMsg(t('sig_docx_failed') + ': ' + e.message);
    }
  }

  function download() {
    const blob = new Blob([page], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'STS-Imza-' + fileSlug() + '.html';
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
            srcDoc={page.replace('</head>', '<style>h1,ol,#k,#d{display:none}main{margin:0;max-width:none;padding:12px 16px}body{background:#fff}</style></head>')}
            onLoad={fitFrame}
            style={{ width: '100%', height: frameH, border: '1px solid var(--border, #dfe5ea)', background: '#fff', display: 'block' }}
          />
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginTop: 16 }}>
            <button className="btn btn-primary" onClick={downloadDocx}>📄 {t('sig_docx')}</button>
            <button className="btn btn-ghost" onClick={copy}>📋 {t('sig_copy')}</button>
            <button className="btn btn-ghost" onClick={download}>⬇ {t('sig_download')}</button>
            {msg && <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--accent)' }}>{msg}</span>}
          </div>
          <div style={{ marginTop: 16, fontSize: 13, lineHeight: 1.7 }}>
            <div style={{ fontWeight: 700 }}>{t('sig_desktop_title')}</div>
            <ol style={{ margin: '4px 0 12px', paddingLeft: 20 }}>
              <li>{t('sig_d1')}</li>
              <li>{t('sig_d2')}</li>
              <li>{t('sig_d3')}</li>
            </ol>
            <div style={{ fontWeight: 700 }}>{t('sig_web_title')}</div>
            <ol style={{ margin: '4px 0 0', paddingLeft: 20 }}>
              <li>{t('sig_step1')}</li>
              <li>{t('sig_step2')}</li>
              <li>{t('sig_step3')}</li>
            </ol>
          </div>
        </div>
      )}
    </div>
  );
}
