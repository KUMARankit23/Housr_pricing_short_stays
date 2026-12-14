import { useMemo, useState } from 'react';
import { ExternalLink, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import {
  COMP_ROLES, COMP_SITE_LABEL, findListingUrl, missingLinks, otaLinkProblem, type CompSite, type Competitor, type RateRule
} from '../../lib/compAnalytics';
import { compSetService, type CompetitorInput } from '../../services/compSetService';

interface Props {
  competitors: Competitor[];
  rules: RateRule[];
  trackedProperties: string[];
  onChanged: () => void | Promise<void>;
}

function EditCompetitor({ c, onClose, onSaved }: { c: Competitor; onClose: () => void; onSaved: () => void | Promise<void> }) {
  const [form, setForm] = useState({
    competitor: c.competitor, locality: c.locality, product: c.product, role: c.role,
    makemytrip_url: c.makemytripUrl, goibibo_url: c.goibiboUrl, notes: c.notes
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const mmtProblem = otaLinkProblem(form.makemytrip_url, 'makemytrip');
  const giProblem = otaLinkProblem(form.goibibo_url, 'goibibo');

  const save = async () => {
    if (mmtProblem || giProblem || !form.competitor.trim()) return;
    setBusy(true);
    const updates: CompetitorInput = {};
    if (form.competitor !== c.competitor) updates.competitor = form.competitor.trim();
    if (form.locality !== c.locality) updates.locality = form.locality;
    if (form.product !== c.product) updates.product = form.product;
    if (form.role !== c.role) updates.role = form.role;
    if (form.makemytrip_url.trim() !== c.makemytripUrl) updates.makemytrip_url = form.makemytrip_url.trim();
    if (form.goibibo_url.trim() !== c.goibiboUrl) updates.goibibo_url = form.goibibo_url.trim();
    if (form.notes !== c.notes) updates.notes = form.notes;
    if (!Object.keys(updates).length) { onClose(); return; }
    const r = await compSetService.updateCompetitor(c.compId, updates);
    setBusy(false);
    setMsg({ ok: r.ok, text: r.message });
    if (r.ok) { await onSaved(); onClose(); }
  };

  const linkField = (site: CompSite, key: 'makemytrip_url' | 'goibibo_url', problem: string | null) => (
    <div className="field sm:col-span-2">
      <label className="label" htmlFor={`${c.compId}-${site}`}>{COMP_SITE_LABEL[site]} hotel link</label>
      <div className="flex gap-2">
        <input id={`${c.compId}-${site}`} className="input h-9 flex-1" value={form[key]} placeholder={`https://www.${site}.com/hotels/…`}
          aria-invalid={problem ? 'true' : undefined} aria-describedby={problem ? `${c.compId}-${site}-err` : undefined}
          onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} />
        <a className="btn btn-secondary btn-sm h-9" href={findListingUrl(c, site)} target="_blank" rel="noopener noreferrer">
          <Search aria-hidden="true" size={14} /> Find
        </a>
      </div>
      {problem && <p id={`${c.compId}-${site}-err`} className="text-xs" style={{ color: 'var(--danger-fg)' }}>{problem}</p>}
    </div>
  );

  return (
    <div className="rounded-xl border border-line bg-surface-2 p-4" role="group" aria-label={`Edit ${c.competitor}`}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="field"><span className="label">Name</span>
          <input className="input h-9" value={form.competitor} onChange={(e) => setForm((f) => ({ ...f, competitor: e.target.value }))} /></label>
        <label className="field"><span className="label">Role</span>
          <select className="select h-9" value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}>
            {COMP_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
          </select></label>
        <label className="field"><span className="label">Locality</span>
          <input className="input h-9" value={form.locality} onChange={(e) => setForm((f) => ({ ...f, locality: e.target.value }))} /></label>
        <label className="field"><span className="label">Product</span>
          <input className="input h-9" value={form.product} onChange={(e) => setForm((f) => ({ ...f, product: e.target.value }))} /></label>
        {linkField('makemytrip', 'makemytrip_url', mmtProblem)}
        {linkField('goibibo', 'goibibo_url', giProblem)}
        <label className="field sm:col-span-2"><span className="label">Notes</span>
          <input className="input h-9" value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} /></label>
      </div>
      <p className="mt-2 text-xs text-ink-muted">Open the hotel on MakeMyTrip or Goibibo, copy the address of its hotel page, and paste it here. Prices are collected only from these links.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-primary btn-sm" aria-busy={busy} disabled={busy || !!mmtProblem || !!giProblem || !form.competitor.trim()} onClick={() => void save()}>Save</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>Cancel</button>
        {msg && <span role="status" className="text-xs" style={{ color: msg.ok ? 'var(--success-fg)' : 'var(--danger-fg)' }}>{msg.text}</span>}
      </div>
    </div>
  );
}

function AddCompetitor({ setIds, cityOf, onSaved }: { setIds: string[]; cityOf: (id: string) => string; onSaved: () => void | Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ comp_set_id: setIds[0] ?? '', competitor: '', locality: '', product: '', role: 'Core', makemytrip_url: '', goibibo_url: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const mmtProblem = otaLinkProblem(form.makemytrip_url, 'makemytrip');
  const giProblem = otaLinkProblem(form.goibibo_url, 'goibibo');
  const valid = form.comp_set_id && form.competitor.trim() && !mmtProblem && !giProblem;

  const save = async () => {
    if (!valid) return;
    setBusy(true);
    const r = await compSetService.addCompetitor({ ...form, competitor: form.competitor.trim(), city: cityOf(form.comp_set_id) });
    setBusy(false);
    setMsg({ ok: r.ok, text: r.message });
    if (r.ok) {
      setForm((f) => ({ ...f, competitor: '', locality: '', product: '', makemytrip_url: '', goibibo_url: '' }));
      await onSaved();
    }
  };

  if (!open) return <button type="button" className="btn btn-primary btn-sm" onClick={() => setOpen(true)}><Plus aria-hidden="true" size={15} /> Add competitor</button>;
  return (
    <section className="card w-full" aria-label="Add competitor">
      <div className="mb-3 flex items-center justify-between"><h3 className="text-base font-bold text-ink-primary">Add competitor</h3>
        <button type="button" className="icon-btn" aria-label="Close" onClick={() => setOpen(false)}><X aria-hidden="true" size={16} /></button></div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="field"><span className="label">Comp set</span>
          <select className="select h-9" value={form.comp_set_id} onChange={(e) => setForm((f) => ({ ...f, comp_set_id: e.target.value }))}>
            {setIds.map((id) => <option key={id} value={id}>{id}</option>)}
          </select></label>
        <label className="field"><span className="label">Name</span>
          <input className="input h-9" value={form.competitor} onChange={(e) => setForm((f) => ({ ...f, competitor: e.target.value }))} /></label>
        <label className="field"><span className="label">Role</span>
          <select className="select h-9" value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}>
            {COMP_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
          </select></label>
        <label className="field"><span className="label">Locality</span>
          <input className="input h-9" value={form.locality} onChange={(e) => setForm((f) => ({ ...f, locality: e.target.value }))} /></label>
        <label className="field sm:col-span-2"><span className="label">Product</span>
          <input className="input h-9" value={form.product} onChange={(e) => setForm((f) => ({ ...f, product: e.target.value }))} /></label>
        <label className="field sm:col-span-3"><span className="label">MakeMyTrip hotel link</span>
          <input className="input h-9" value={form.makemytrip_url} aria-invalid={mmtProblem ? 'true' : undefined} onChange={(e) => setForm((f) => ({ ...f, makemytrip_url: e.target.value }))} />
          {mmtProblem && <span className="text-xs" style={{ color: 'var(--danger-fg)' }}>{mmtProblem}</span>}</label>
        <label className="field sm:col-span-3"><span className="label">Goibibo hotel link</span>
          <input className="input h-9" value={form.goibibo_url} aria-invalid={giProblem ? 'true' : undefined} onChange={(e) => setForm((f) => ({ ...f, goibibo_url: e.target.value }))} />
          {giProblem && <span className="text-xs" style={{ color: 'var(--danger-fg)' }}>{giProblem}</span>}</label>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <button type="button" className="btn btn-primary btn-sm" aria-busy={busy} disabled={!valid || busy} onClick={() => void save()}>Add</button>
        {msg && <span role="status" className="text-xs" style={{ color: msg.ok ? 'var(--success-fg)' : 'var(--danger-fg)' }}>{msg.text}</span>}
      </div>
    </section>
  );
}

function RuleEditor({ rule, onSaved }: { rule: RateRule; onSaved: () => void | Promise<void> }) {
  const [f, setF] = useState({
    floor: rule.floor ?? '', ceiling: rule.ceiling ?? '', target_index: rule.targetIndex ?? '', max_change_slot: rule.maxChangeSlot ?? ''
  } as Record<string, number | ''>);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const bad = f.floor !== '' && f.ceiling !== '' && Number(f.floor) > Number(f.ceiling);
  const save = async () => {
    setBusy(true);
    const r = await compSetService.updateRateRule(rule.housrProperty, f);
    setBusy(false); setMsg({ ok: r.ok, text: r.message });
    if (r.ok) await onSaved();
  };
  const num = (key: string, label: string, step: string) => (
    <label className="field"><span className="label">{label}</span>
      <input type="number" step={step} min="0" className="input h-9 w-28" value={f[key]} onChange={(e) => setF((v) => ({ ...v, [key]: e.target.value === '' ? '' : Number(e.target.value) }))} /></label>
  );
  return (
    <div className="flex flex-wrap items-end gap-3 rounded-xl border border-line p-3">
      <p className="w-full text-sm font-semibold text-ink-primary">{rule.housrProperty} <span className="font-normal text-ink-muted">· {rule.roomType || 'room'} · YTD ARR {rule.ytdArr != null ? `₹${rule.ytdArr.toLocaleString('en-IN')}` : '—'}</span></p>
      {num('floor', 'Floor ₹', '50')}{num('ceiling', 'Ceiling ₹', '50')}{num('target_index', 'Target index', '0.01')}{num('max_change_slot', 'Max step', '0.01')}
      <button type="button" className="btn btn-secondary btn-sm h-9" aria-busy={busy} disabled={busy || bad} onClick={() => void save()}>Save rules</button>
      {bad && <span className="text-xs" style={{ color: 'var(--danger-fg)' }}>Floor is above ceiling</span>}
      {msg && <span role="status" className="text-xs" style={{ color: msg.ok ? 'var(--success-fg)' : 'var(--danger-fg)' }}>{msg.text}</span>}
    </div>
  );
}

export function ManageCompSets({ competitors, rules, trackedProperties, onChanged }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [filter, setFilter] = useState<'all' | 'missing'>('all');
  const setIds = useMemo(() => [...new Set([...rules.map((r) => r.compSetId), ...competitors.map((c) => c.compSetId)])].sort(), [rules, competitors]);
  const tracked = useMemo(() => new Set(trackedProperties.map((p) => p.toLowerCase())), [trackedProperties]);
  const cityOf = (id: string) => competitors.find((c) => c.compSetId === id && c.city)?.city ?? '';
  const missing = missingLinks(competitors);

  const toggle = async (c: Competitor) => {
    const r = await compSetService.updateCompetitor(c.compId, { is_active: !c.isActive });
    setStatus(r.ok ? `${c.competitor}: tracking ${c.isActive ? 'off' : 'on'}` : r.message);
    if (r.ok) await onChanged();
  };
  const remove = async (c: Competitor) => {
    if (!window.confirm(`Remove ${c.competitor} from ${c.compSetId}? Its saved prices stay in the sheet.`)) return;
    const r = await compSetService.removeCompetitor(c.compId, c.competitor);
    setStatus(r.message);
    if (r.ok) await onChanged();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1" role="group" aria-label="Show">
          <button type="button" className="chip" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All competitors ({competitors.length})</button>
          <button type="button" className="chip" aria-pressed={filter === 'missing'} onClick={() => setFilter('missing')}>Need links ({missing.length})</button>
        </div>
        <AddCompetitor setIds={setIds} cityOf={cityOf} onSaved={onChanged} />
      </div>
      <p className="sr-only" role="status" aria-live="polite">{status}</p>
      {status && <p className="text-xs font-semibold text-ink-secondary">{status}</p>}
      {missing.length > 0 && (
        <p className="rounded-xl border p-3 text-xs" style={{ background: 'var(--warning-bg)', borderColor: 'var(--warning-border)', color: 'var(--warning-fg)' }}>
          {missing.length} active competitor(s) have no MakeMyTrip or Goibibo link yet, so the price collector cannot collect them. Use <b>Edit → Find</b> to open a search, then paste the hotel page link.
        </p>
      )}

      {setIds.map((id) => {
        const setRules = rules.filter((r) => r.compSetId === id);
        const list = competitors.filter((c) => c.compSetId === id && (filter === 'all' || missing.includes(c)));
        if (!list.length && filter === 'missing') return null;
        return (
          <section key={id} className="card space-y-3" aria-labelledby={`set-${id}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 id={`set-${id}`} className="text-base font-bold text-ink-primary">{id} <span className="text-sm font-medium text-ink-muted">· {cityOf(id)}</span></h3>
              <p className="text-xs text-ink-muted">
                For: {setRules.length ? setRules.map((r, i) => (
                  <span key={r.housrProperty}>{i > 0 && ', '}{r.housrProperty}{!tracked.has(r.housrProperty.toLowerCase()) && <span className="badge ml-1" data-tone="warning">not in Property Management</span>}</span>
                )) : 'no Housr property'}
              </p>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th scope="col">Competitor</th><th scope="col">Role</th><th scope="col">Locality · product</th><th scope="col">Tracker rating</th><th scope="col">Links</th><th scope="col">Tracking</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  {list.map((c) => (
                    <tr key={c.compId}>
                      <td className="font-semibold text-ink-primary">{c.competitor}
                        {editing === c.compId && <div className="mt-2 font-normal"><EditCompetitor c={c} onClose={() => setEditing(null)} onSaved={onChanged} /></div>}
                      </td>
                      <td><span className="badge" data-tone={c.role === 'Ceiling marker' ? 'info' : c.role === 'Watch' ? 'neutral' : 'success'}>{c.role}</span></td>
                      <td className="text-sm text-ink-secondary">{[c.locality, c.product].filter(Boolean).join(' · ') || '—'}</td>
                      <td className="tabular-nums text-sm">{c.baselineRating != null ? `${c.baselineRating}★` : '—'}{c.baselineReviews != null && <span className="text-ink-muted"> ({c.baselineReviews})</span>}</td>
                      <td className="whitespace-nowrap text-sm">
                        {(['makemytrip', 'goibibo'] as CompSite[]).map((s) => {
                          const url = s === 'makemytrip' ? c.makemytripUrl : c.goibiboUrl;
                          return url
                            ? <a key={s} className="mr-2 inline-flex items-center gap-1 font-semibold text-[var(--brand-teal)] hover:underline" href={url} target="_blank" rel="noopener noreferrer"><span className="ota-dot" data-ota={s} />{s === 'makemytrip' ? 'MMT' : 'Goibibo'}<ExternalLink aria-hidden="true" size={11} /></a>
                            : <span key={s} className="mr-2 text-ink-muted">{s === 'makemytrip' ? 'MMT' : 'Goibibo'}: —</span>;
                        })}
                      </td>
                      <td><label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={c.isActive} onChange={() => void toggle(c)} aria-label={`Track ${c.competitor}`} />{c.isActive ? 'On' : 'Off'}</label></td>
                      <td className="whitespace-nowrap">
                        <button type="button" className="icon-btn" aria-label={`Edit ${c.competitor}`} onClick={() => setEditing(editing === c.compId ? null : c.compId)}><Pencil aria-hidden="true" size={15} /></button>
                        <button type="button" className="icon-btn" aria-label={`Remove ${c.competitor}`} onClick={() => void remove(c)}><Trash2 aria-hidden="true" size={15} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {filter === 'all' && setRules.map((r) => <RuleEditor key={r.housrProperty} rule={r} onSaved={onChanged} />)}
          </section>
        );
      })}
    </div>
  );
}
