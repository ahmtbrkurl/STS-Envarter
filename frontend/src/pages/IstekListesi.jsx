import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../context/AuthContext.jsx';
import { useLang, translateCategory } from '../i18n.jsx';
import { PRE_ORDER, ORDERED_OPEN } from '../needStatus.js';

const TYPE_BADGE = { new: 'badge-blue', person: 'badge-purple', prio: 'badge-amber', change: 'badge-accent', cancel: 'badge-red', stock: 'badge-amber' };
const ST_BADGE = { Bekliyor: 'badge-amber', Onaylandi: 'badge-accent', Reddedildi: 'badge-gray', Uyarili: 'badge-red' };

// "2027-01 | 2027 OCAK / ЯНВАРЬ 2027" -> "2027-01-01"
function planDate(planAy) {
  const m = String(planAy || '').match(/^(\d{4}-\d{2})/);
  return m ? m[1] + '-01' : '';
}
// Listeler.Oncelik degerleri "Срочно / Acil", "Высокий / Yüksek"... bicimindedir: anahtar kelimeyle eslestir.
function mapPriority(list, oncelik) {
  const key = { Acil: 'acil', Yuksek: 'yüksek', Normal: 'normal' }[oncelik];
  if (!key) return '';
  return (list || []).find((v) => String(v).toLowerCase().includes(key)) || '';
}
const KDV = 0.2; // sabit %20 (uygulamadaki KDV dahil/haric gosterimiyle ayni)
const priceNum = (r) => Number(r.Fiyat) || 0;
const priceText = (r, t) => (priceNum(r) ? `${priceNum(r).toLocaleString('tr-TR', { maximumFractionDigits: 2 })} ${r.ParaBirimi === 'USD' ? '$' : '₺'} (${r.KdvDurumu === 'Dahil' ? t('yon_kdv_incl') : t('yon_kdv_excl')})` : '');
const planText = (r) => String(r.PlanAy || '').split('|').pop().trim();

export default function IstekListesi() {
  const { t, lang } = useLang();
  const { userName } = useAuth();
  const navigate = useNavigate();
  const fileRef = useRef(null);
  const [rows, setRows] = useState([]);
  const [needs, setNeeds] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [lists, setLists] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState('');
  const [tab, setTab] = useState('pending');

  function load() {
    setLoading(true);
    Promise.all([api.getYonetimIstekleri(), api.getNeeds(), api.getEmployees(), api.getLists()])
      .then(([r, n, e, l]) => { setRows(r); setNeeds(n); setEmployees(e); setLists(l); })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }
  useEffect(load, []);

  const needById = useMemo(() => Object.fromEntries(needs.map((n) => [n.ID, n])), [needs]);
  const visible = rows.filter((r) => tab === 'all' || r.Durum === 'Bekliyor' || r.Durum === 'Uyarili');
  const packets = useMemo(() => {
    const m = new Map();
    visible.forEach((r) => { if (!m.has(r.PaketID)) m.set(r.PaketID, []); m.get(r.PaketID).push(r); });
    return [...m.entries()].reverse();
  }, [visible]);

  // Bir istegi sisteme uygular. { ok, sonuc } ya da { warn } doner. Mevcut createNeed/updateNeed
  // cagrilari kullanilir; her islemden once KAYDIN GUNCEL durumu (yonetim eski rapordan acmis olabilir) kontrol edilir.
  async function apply(r) {
    const need = r.IhtiyacID ? needById[r.IhtiyacID] : null;
    if (r.Tur === 'new' || r.Tur === 'person') {
      const emp = employees.find((e) => e.AdSoyad === r.PersonelAdi);
      const adet = Math.max(1, Number(r.Adet) || 1);
      const ids = [];
      // Sistem girilen tutari KDV HARIC sayar: KDV dahil gelen fiyat 1.2'ye bolunur, aciklamaya orijinal yazilir.
      const gross = priceNum(r);
      const net = r.KdvDurumu === 'Dahil' ? Math.round((gross / (1 + KDV)) * 100) / 100 : gross;
      const priceNote = gross && r.KdvDurumu === 'Dahil' ? `[${t('yon_kdv_incl')}: ${priceText(r, t).split(' (')[0]}]` : '';
      const topluId = 'Y-' + Date.now().toString(36);
      for (let i = 0; i < adet; i++) {
        const res = await api.createNeed({
          PersonelAdi: r.PersonelAdi, Departman: emp ? emp.Departman : '', TopluID: adet > 1 ? topluId : '',
          PlanlananTarih: planDate(r.PlanAy), Kategori: r.Kategori, Oncelik: mapPriority(lists.Oncelik, r.Oncelik),
          Aciklama: [r.Not, priceNote, `[${t('nav_mgmt_requests')} ${r.ID}]`].filter(Boolean).join(' '),
          Fiyat: net || '', ParaBirimi: r.ParaBirimi === 'USD' ? 'USD' : 'TRY'
        });
        if (res.id) ids.push(res.id); else if (res.queued) throw new Error('Internet yok, islem yapilamadi.');
      }
      return { ok: true, sonuc: ids.join(', ') + ' ' + t('yon_created') };
    }
    if (r.Tur === 'stock') {
      // Guncel envanteri cek: cihaz hala stokta ve bos mu?
      const inv = await api.getInventory();
      const a = inv.find((x) => x.ID === r.IhtiyacID);
      if (!a) return { warn: t('yon_stock_missing') };
      if (a.Durum !== 'Stok' || a.AtananKisi) return { warn: `${t('yon_stock_taken')} (${a.Durum}${a.AtananKisi ? ' · ' + a.AtananKisi : ''})` };
      if (!window.confirm(`${a.ID} — ${[a.Marka, a.Model].filter(Boolean).join(' ')}\n→ ${r.PersonelAdi}\n\n${t('yon_confirm_stock')}`)) return { skipped: true };
      await api.updateAsset(a.ID, { AtananKisi: r.PersonelAdi, Durum: 'Kullanimda', AtamaTarihi: new Date().toISOString().slice(0, 10) }, userName);
      return { ok: true, sonuc: `${a.ID} → ${r.PersonelAdi}` };
    }
    if (!need) return { warn: t('yon_missing_need') };
    if (r.Tur === 'prio') {
      if (!PRE_ORDER.includes(need.Durum)) return { warn: (ORDERED_OPEN.includes(need.Durum) ? t('yon_warn_ordered') : t('yon_warn_closed')) + ` (${need.Durum})` };
      const data = {};
      const pr = mapPriority(lists.Oncelik, r.Oncelik);
      if (pr) data.Oncelik = pr;
      if (planDate(r.PlanAy)) data.PlanlananTarih = planDate(r.PlanAy);
      await api.updateNeed(need.ID, data);
      return { ok: true, sonuc: `${need.ID}: ${data.Oncelik || ''} ${data.PlanlananTarih || ''}`.trim() };
    }
    if (r.Tur === 'cancel') {
      if (need.Durum === 'Iptal' || need.Durum === 'Karsilandi') return { warn: t('yon_warn_closed') + ` (${need.Durum})` };
      if (!window.confirm(`${need.ID} — ${need.Kategori}\n\n${t('yon_confirm_cancel')}`)) return { skipped: true };
      await api.updateNeed(need.ID, { Durum: 'Iptal' });
      return { ok: true, sonuc: `${need.ID} Iptal` };
    }
    // change: serbest metin oldugu icin otomatik uygulanamaz - elle yapildigini teyit eder.
    if (!window.confirm(`${need.ID}: ${r.Not}\n\n${t('yon_confirm_change')}`)) return { skipped: true };
    return { ok: true, sonuc: `${need.ID} (elle)` };
  }

  async function approve(r) {
    setBusy(r.ID); setError(''); setInfo('');
    try {
      const res = await apply(r);
      if (res.skipped) return;
      if (res.warn) await api.yonetimIstekDurum(r.ID, 'Uyarili', res.warn, userName);
      else await api.yonetimIstekDurum(r.ID, 'Onaylandi', res.sonuc, userName);
      load();
    } catch (e) { setError(e.message); } finally { setBusy(''); }
  }
  async function reject(r) {
    setBusy(r.ID); setError('');
    try { await api.yonetimIstekDurum(r.ID, 'Reddedildi', '', userName); load(); }
    catch (e) { setError(e.message); } finally { setBusy(''); }
  }
  async function bulk(items, fn) {
    for (const r of items) await fn(r);
  }

  async function handleFile(e) {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    setError(''); setInfo('');
    try {
      const j = JSON.parse(await f.text());
      if (j.format !== 'sts-yonetim-istek-v1' || !Array.isArray(j.items)) throw new Error(t('yon_file_bad'));
      const res = await api.yonetimIstekDosyadanYukle({ raporId: j.raporId, gonderen: j.gonderen, planAy: j.planAy, items: j.items });
      setInfo(res.duplicate ? t('yon_file_dup') : `${res.count} ${t('yon_file_ok')} (${res.paketId})`);
      load();
    } catch (err) { setError(err.message || t('yon_file_bad')); }
  }

  if (loading) return <div className="spinner" />;

  const typeLabel = (k) => t('yon_type_' + k);
  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>{t('yon_req_title')}</h1>
          <div className="page-sub">{t('yon_req_desc')}</div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className={`btn btn-sm ${tab === 'pending' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('pending')}>{t('yon_tab_pending')} ({rows.filter((r) => r.Durum === 'Bekliyor' || r.Durum === 'Uyarili').length})</button>
          <button className={`btn btn-sm ${tab === 'all' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('all')}>{t('yon_tab_all')} ({rows.length})</button>
          <button className="btn btn-ghost btn-sm" onClick={() => fileRef.current.click()}>⬆ {t('yon_from_file')}</button>
          <input ref={fileRef} type="file" accept=".json" hidden onChange={handleFile} />
        </div>
      </div>

      {error && <div className="error-text" style={{ marginBottom: 12 }}>{error}</div>}
      {info && <div style={{ marginBottom: 12, color: 'var(--accent)' }}>✔ {info}</div>}

      {packets.length === 0 ? <div className="empty-state">{t('yon_req_empty')}</div> : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {packets.map(([pid, items]) => {
            const pending = items.filter((r) => r.Durum === 'Bekliyor');
            const h = items[0];
            return (
              <div key={pid} className="card" style={{ padding: 0 }}>
                <div style={{ padding: '12px 16px', display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', borderBottom: '1px solid var(--border)' }}>
                  <div>
                    <div style={{ fontWeight: 600 }}>{pid} · {h.Gonderen}</div>
                    <div className="page-sub">
                      {h.GonderimTarihi} · {t('yon_plan_month')}: {planText(h) || '—'} · {h.Kaynak === 'Dosya' ? t('yon_source_file') : t('yon_source_report')} {h.RaporID}
                    </div>
                  </div>
                  {pending.length > 1 && (
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => bulk(pending, reject)}>{t('yon_reject_all')}</button>
                      <button className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => bulk(pending, approve)}>{t('yon_approve_all')}</button>
                    </div>
                  )}
                </div>
                <div className="table-wrap" style={{ border: 'none', boxShadow: 'none', borderRadius: 0 }}>
                  <table>
                    <thead>
                      <tr><th>{t('yon_col_status')}</th><th /><th>{t('yon_item')}</th><th>{t('yon_qty')}</th><th>{t('yon_note')}</th><th>{t('yon_current')} / {t('yon_result')}</th><th /></tr>
                    </thead>
                    <tbody>
                      {items.map((r) => {
                        const need = r.IhtiyacID ? needById[r.IhtiyacID] : null;
                        const open = r.Durum === 'Bekliyor' || r.Durum === 'Uyarili';
                        return (
                          <tr key={r.ID}>
                            <td><span className={`badge ${ST_BADGE[r.Durum] || 'badge-gray'}`}>{t('yon_st_' + r.Durum)}</span></td>
                            <td><span className={`badge ${TYPE_BADGE[r.Tur] || 'badge-gray'}`}>{typeLabel(r.Tur)}</span></td>
                            <td>
                              <div style={{ fontWeight: 600 }}>{r.PersonelAdi || '—'}</div>
                              <div className="page-sub">{r.IhtiyacID ? `${r.IhtiyacID} · ` : ''}{translateCategory(r.Kategori, lang)}{r.Aciklama ? ` · ${r.Aciklama}` : ''}</div>
                            </td>
                            <td>{r.Tur === 'new' || r.Tur === 'person' ? r.Adet : '—'}{priceNum(r) ? <div className="page-sub">{priceText(r, t)}</div> : null}</td>
                            <td style={{ maxWidth: 260, whiteSpace: 'normal' }}>{r.Oncelik && r.Tur !== 'cancel' ? <b>{r.Oncelik} </b> : null}{r.Not}</td>
                            <td style={{ maxWidth: 260, whiteSpace: 'normal' }}>
                              {r.IhtiyacID && (need
                                ? <span className="page-sub">{need.Durum} · {need.Oncelik || '—'} · {String(need.PlanlananTarih || '').slice(0, 10) || '—'}</span>
                                : <span className="page-sub">{t('yon_missing_need')}</span>)}
                              {r.Sonuc && <div className="page-sub" style={{ color: r.Durum === 'Uyarili' ? 'var(--red)' : undefined }}>{r.Sonuc}</div>}
                            </td>
                            <td style={{ whiteSpace: 'nowrap' }}>
                              {open && (
                                <>
                                  <button className="btn btn-ghost btn-sm" disabled={busy === r.ID} onClick={() => reject(r)}>{t('yon_reject')}</button>{' '}
                                  <button className="btn btn-primary btn-sm" disabled={busy === r.ID} onClick={() => approve(r)}>{r.Durum === 'Uyarili' ? '↻ ' : ''}{t('yon_approve')}</button>
                                  {r.Tur === 'change' && <>{' '}<button className="btn btn-ghost btn-sm" onClick={() => navigate('/ihtiyaclar')}>{t('yon_open_needs')}</button></>}
                                </>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
