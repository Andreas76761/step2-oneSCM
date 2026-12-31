// Stammdaten (ADR-032): Abkürzungen, Glossar, Bildverzeichnis, FAQ, Redaktionsplanung
import { PencilIcon, SparklesIcon } from 'lucide-react';
import { Ico, RefIcon, WarnIcon } from '../components/icons';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, del, mediaUrl, patch, post, put } from '../api';
import { Gated, Card, Empty, ErrorBox, Md, Page, errorText, useApp, useLoad } from '../components/ui';
import { createRenditionFor } from '../images';
import { EstimateLine, UsageLine } from '../components/EstimateLine';
import { formatDateTime } from '../format';

function useCanEdit() {
  const me = useLoad<any>('/me');
  return !!me.data?.permissions.some((p: string) => p === 'edit' || p === 'admin');
}

function useRun(reload: () => void) {
  const { notify } = useApp();
  return async (fn: () => Promise<any>, msg?: string) => {
    try {
      const r = await fn();
      if (msg) notify(msg);
      reload();
      return r ?? true;
    } catch (e) {
      notify(errorText(e), 'error');
      return null;
    }
  };
}

// ---------- Import aus CSV/Excel (ADR-036) ----------

const ACTION: Record<string, { label: string; cls: string }> = {
  create: { label: 'neu', cls: 'st-approved' }, update: { label: 'aktualisieren', cls: 'st-in_review' }, unchanged: { label: 'unverändert', cls: '' }, skipped: { label: 'übersprungen', cls: '' }, error: { label: 'Fehler', cls: 'st-failed' },
};
const COLUMNS: Record<string, string> = {
  abbreviations: 'Abkürzung; Bedeutung; Beschreibung', glossary: 'Begriff; Definition; Vermeiden', faq: 'Frage; Antwort; Rollen; Sparten; Status',
};

function MasterDataImport({ kind, onDone }: { kind: 'abbreviations' | 'glossary' | 'faq'; onDone: () => void }) {
  const { notify } = useApp();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async (apply: boolean) => {
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await api<any>('POST', `/master-data/import?kind=${kind}${apply ? '&apply=true' : ''}`, fd);
      setResult(r);
      if (apply) {
        notify(`Import übernommen: ${r.summary.create} neu, ${r.summary.update} aktualisiert${r.summary.error ? `, ${r.summary.error} Zeilen mit Fehlern` : ''}.`, r.summary.error ? 'error' : 'ok');
        onDone();
      }
    } catch (e) {
      notify(errorText(e), 'error');
      setResult(null);
    } finally {
      setBusy(false);
    }
  };
  if (!open) return <div className="filters"><button className="btn" onClick={() => setOpen(true)}>Aus CSV/Excel importieren</button></div>;
  return (
    <Card title="Import aus CSV oder Excel">
      <p className="small muted">Erste Zeile = Spaltenüberschriften ({COLUMNS[kind]}). Trennzeichen Semikolon, Komma oder Tabulator; bei Excel zählt das erste Tabellenblatt. Vorhandene Einträge werden aktualisiert.</p>
      <div className="filters">
        <label className="inline">Datei <input type="file" accept=".csv,.txt,.xlsx" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setResult(null); }} /></label>
        <button className="btn" disabled={!file || busy} onClick={() => send(false)}>Vorschau</button>
        <button className="btn primary" disabled={!file || busy || !result || result.applied} onClick={() => send(true)}>Übernehmen</button>
        <button className="btn ghost" onClick={() => { setOpen(false); setResult(null); setFile(null); }}>Schließen</button>
      </div>
      {result && (
        <>
          <p className="small" role="status">{result.applied ? 'Übernommen' : 'Vorschau'}: {result.summary.rows} Zeilen · {result.summary.create} neu · {result.summary.update} aktualisieren · {result.summary.unchanged} unverändert{result.summary.skipped ? ` · ${result.summary.skipped} übersprungen` : ''} · {result.summary.error} Fehler</p>
          <div className="table-wrap" role="region" aria-label="Importvorschau" tabIndex={0}>
            <table className="table compact">
              <thead><tr><th>Zeile</th><th>Eintrag</th><th>Aktion</th><th>Hinweis</th></tr></thead>
              <tbody>
                {result.rows.filter((r: any) => r.action !== 'unchanged').map((r: any) => (
                  <tr key={r.row}><td>{r.row}</td><td>{r.key || '–'}</td><td><span className={`tag ${ACTION[r.action].cls}`}>{ACTION[r.action].label}</span></td><td className="small">{r.message ?? ''}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
}

// ---------- Abkürzungen ----------

export function AbbreviationsPage() {
  const list = useLoad<any[]>('/abbreviations');
  const canEdit = useCanEdit();
  const sugg = useLoad<any[]>(canEdit ? '/abbreviations/suggestions' : null, [canEdit]);
  const run = useRun(() => (list.reload(), sugg.reload()));
  const [form, setForm] = useState({ abbreviation: '', expansion: '', description: '' });
  const [edit, setEdit] = useState<any | null>(null);
  return (
    <Page title="Abkürzungen" subtitle="Abkürzungsverzeichnis des Handbuchs">
      {canEdit && <MasterDataImport kind="abbreviations" onDone={() => (list.reload(), sugg.reload())} />}
      {canEdit && (
        <Card title="Abkürzung erfassen">
          <form className="filters" onSubmit={async (e) => {
            e.preventDefault();
            if (await run(() => post('/abbreviations', { ...form, description: form.description || null }), `„${form.abbreviation}“ erfasst.`)) setForm({ abbreviation: '', expansion: '', description: '' });
          }}>
            <label className="inline">Abkürzung <input value={form.abbreviation} onChange={(e) => setForm({ ...form, abbreviation: e.target.value })} /></label>
            <label className="inline">Bedeutung <input value={form.expansion} onChange={(e) => setForm({ ...form, expansion: e.target.value })} /></label>
            <label className="inline">Erläuterung <input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
            <Gated className="btn primary" type="submit" missing={[!form.abbreviation.trim() && 'Abkürzung', !form.expansion.trim() && 'Bedeutung']}>Hinzufügen</Gated>
          </form>
        </Card>
      )}
      <Card title={`Verzeichnis${list.data ? ` (${list.data.length})` : ''}`}>
        <ErrorBox error={list.error} />
        {list.data && !list.data.length ? <Empty>Noch keine Abkürzungen.</Empty> : (
          <div className="table-wrap" role="region" aria-label="Abkürzungsverzeichnis" tabIndex={0}>
            <table>
              <thead><tr><th>Abkürzung</th><th>Bedeutung</th><th>Erläuterung</th>{canEdit && <th>Aktion</th>}</tr></thead>
              <tbody>
                {list.data?.map((a) => edit?.id === a.id ? (
                  <tr key={a.id}>
                    <td><input aria-label="Abkürzung" value={edit.abbreviation} onChange={(e) => setEdit({ ...edit, abbreviation: e.target.value })} /></td>
                    <td><input aria-label="Bedeutung" value={edit.expansion} onChange={(e) => setEdit({ ...edit, expansion: e.target.value })} /></td>
                    <td><input aria-label="Erläuterung" value={edit.description ?? ''} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></td>
                    <td className="row-actions">
                      <button className="btn small primary" onClick={async () => (await run(() => patch(`/abbreviations/${a.id}`, { abbreviation: edit.abbreviation, expansion: edit.expansion, description: edit.description || null }), 'Gespeichert.')) && setEdit(null)}>Speichern</button>
                      <button className="btn small" onClick={() => setEdit(null)}>Abbrechen</button>
                    </td>
                  </tr>
                ) : (
                  <tr key={a.id}>
                    <td><strong>{a.abbreviation}</strong></td><td>{a.expansion}</td><td>{a.description ?? ''}</td>
                    {canEdit && (
                      <td className="row-actions">
                        <button className="btn small" onClick={() => setEdit(a)} aria-label={`${a.abbreviation} bearbeiten`}>Bearbeiten</button>
                        <button className="btn small danger" onClick={() => confirm(`„${a.abbreviation}“ löschen?`) && run(() => del(`/abbreviations/${a.id}`), 'Gelöscht.')} aria-label={`${a.abbreviation} löschen`}>Löschen</button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {canEdit && sugg.data && sugg.data.length > 0 && (
        <Card title="In den Quellen gefunden, noch nicht erfasst">
          <ul>
            {sugg.data.map((s) => (
              <li key={s.abbreviation}>
                <button className="btn small" onClick={() => setForm({ abbreviation: s.abbreviation, expansion: '', description: '' })}>Übernehmen</button>{' '}
                <strong>{s.abbreviation}</strong> <span className="small muted">({s.occurrences}×) „…{s.example}…“</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </Page>
  );
}

// ---------- Glossar (Begriffe und Definitionen der Terminologie) ----------

export function GlossaryPage() {
  const terms = useLoad<any[]>('/terminology');
  const canEdit = useCanEdit();
  const run = useRun(terms.reload);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<{ id: string; definition: string } | null>(null);
  const items = (terms.data ?? []).filter((t) => t.status === 'active' && (!q || `${t.preferred} ${t.definition ?? ''}`.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => a.preferred.localeCompare(b.preferred, 'de'));
  const letters = [...new Set(items.map((t) => t.preferred[0]?.toUpperCase() ?? '#'))];
  return (
    <Page title="Glossar" subtitle="Fachbegriffe mit Definition – gepflegt gemeinsam mit der Terminologie">
      {canEdit && <MasterDataImport kind="glossary" onDone={terms.reload} />}
      <div className="filters">
        <label className="inline">Suche <input value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <Link className="btn" to="/terminologie">Begriffe verwalten (Terminologie)</Link>
        <span className="small muted">{items.filter((t) => !t.definition).length} Begriffe ohne Definition</span>
      </div>
      <ErrorBox error={terms.error} />
      {terms.data && !items.length && <Empty>Keine Begriffe. Begriffe legen Sie unter Terminologie an.</Empty>}
      {letters.map((l) => (
        <section key={l} aria-labelledby={`gl-${l}`}>
          <h2 className="glossary-letter" id={`gl-${l}`}>{l}</h2>
          <dl>
            {items.filter((t) => (t.preferred[0]?.toUpperCase() ?? '#') === l).map((t) => (
              <div key={t.id} className="glossary-entry">
                <dt><strong>{t.preferred}</strong>{t.avoid.length > 0 && <span className="small muted"> – nicht: {t.avoid.join(', ')}</span>}</dt>
                <dd>
                  {edit && edit.id === t.id ? (
                    <form onSubmit={async (e) => { e.preventDefault(); const def = edit.definition; if (await run(() => patch(`/terminology/${t.id}`, { definition: def || null }), 'Definition gespeichert.')) setEdit(null); }}>
                      <textarea aria-label={`Definition von ${t.preferred}`} rows={2} value={edit.definition} onChange={(e) => setEdit({ id: t.id, definition: e.target.value })} />
                      <button className="btn small primary" type="submit">Speichern</button> <button className="btn small" type="button" onClick={() => setEdit(null)}>Abbrechen</button>
                    </form>
                  ) : (
                    <>
                      {t.definition ?? <span className="muted">Keine Definition.</span>}
                      {canEdit && <> <button className="btn small" aria-label={`Definition von ${t.preferred} bearbeiten`} onClick={() => setEdit({ id: t.id, definition: t.definition ?? '' })}><Ico icon={PencilIcon} /></button></>}
                    </>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </Page>
  );
}

// ---------- Bildverzeichnis ----------

function Thumb({ sha, alt }: { sha: string; alt: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    mediaUrl(sha).then((u) => alive && setUrl(u), () => undefined);
    return () => {
      alive = false;
    };
  }, [sha]);
  return url ? <img className="img-thumb" src={url} alt={alt} /> : <span className="img-thumb" aria-hidden="true" />;
}

export function ImageIndexPage() {
  const idx = useLoad<any[]>('/image-index');
  const canEdit = useCanEdit();
  const run = useRun(idx.reload);
  const [titles, setTitles] = useState<Record<string, string>>({});
  // SVG-Bilder ohne PNG-Fassung erscheinen in Word nur als Alternativtext (ADR-042)
  const missingPng = (idx.data ?? []).filter((m) => m.mime === 'image/svg+xml' && !m.pngSha);
  const renderAll = () => run(async () => {
    for (const m of missingPng) await createRenditionFor(m.sha256);
  }, `${missingPng.length} PNG-Fassung(en) für Word erzeugt.`);
  return (
    <Page title="Bildverzeichnis" subtitle="Alle Bilder mit Nummer, Titel, Alternativtext und Verwendung"
      actions={canEdit && missingPng.length > 0 && <button className="btn" onClick={renderAll}>PNG für Word erzeugen ({missingPng.length})</button>}>
      <ErrorBox error={idx.error} />
      {idx.data && !idx.data.length && <Empty>Noch keine Bilder. Bilder kommen über Importe (ZIP, Word, Confluence) oder „Bild einfügen“ in der Werkstatt.</Empty>}
      {idx.data && idx.data.length > 0 && (
        <div className="table-wrap" role="region" aria-label="Bildverzeichnis" tabIndex={0}>
          <table>
            <thead><tr><th>Nr.</th><th>Bild</th><th>Titel</th><th>Alternativtext</th><th>Verwendet in</th><th>Datei</th></tr></thead>
            <tbody>
              {idx.data.map((m) => (
                <tr key={m.sha256}>
                  <td>{m.number ? `Abb. ${m.number}` : <span className="muted">–</span>}</td>
                  <td><Thumb sha={m.sha256} alt={m.altTexts.find(Boolean) ?? m.title ?? m.originalName ?? 'Bild'} /></td>
                  <td>
                    {canEdit ? (
                      <form onSubmit={(e) => (e.preventDefault(), run(() => patch(`/media/${m.sha256}`, { title: titles[m.sha256] ?? m.title ?? '' }), 'Titel gespeichert.'))}>
                        <input aria-label={`Titel für ${m.originalName ?? m.sha256.slice(0, 8)}`} value={titles[m.sha256] ?? m.title ?? ''} onChange={(e) => setTitles({ ...titles, [m.sha256]: e.target.value })} />
                        <button className="btn small" type="submit">Speichern</button>
                      </form>
                    ) : m.title ?? ''}
                  </td>
                  <td>{m.altTexts.filter(Boolean).join(' / ') || <span className="muted">–</span>}{m.missingAlt && <div><span className="flag flag-warning"><WarnIcon />Alternativtext fehlt</span></div>}</td>
                  <td className="small">
                    {m.usedIn.chapters.map((c: any) => <div key={`${c.chapterId}-${c.versionNo}`}><Link to={`/werkstatt/${c.chapterId}`}>{c.chapter}</Link> V{c.versionNo}</div>)}
                    {m.usedIn.sources.map((s: any) => <div key={s.seq}>Quelle #{s.seq} ({s.chapter})</div>)}
                    {!m.usedIn.chapters.length && !m.usedIn.sources.length && <span className="muted">nicht verwendet</span>}
                  </td>
                  <td className="small">{m.originalName ?? '–'}<br />{m.mime}{m.width ? `, ${m.width}×${m.height}` : ''}, {Math.round(m.byteSize / 1024)} KB
                    {m.mime === 'image/svg+xml' && (m.pngSha
                      ? <div>✓ PNG für Word</div>
                      : <div><span className="muted">ohne PNG für Word</span>{canEdit && <> <button className="btn small" onClick={() => run(() => createRenditionFor(m.sha256), 'PNG-Fassung erzeugt.')}>PNG erzeugen</button></>}</div>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Page>
  );
}

// ---------- FAQ ----------

interface FaqForm { id?: string; question: string; answer: string; roles: string[]; divisions: string[]; status: string; sourceQuestion?: string }
const emptyFaq = (): FaqForm => ({ question: '', answer: '', roles: [], divisions: [], status: 'draft' });

export function FaqPage() {
  const { ref } = useApp();
  const list = useLoad<any[]>('/faq');
  const canEdit = useCanEdit();
  const me = useLoad<any>('/me');
  const canApprove = !!me.data?.permissions?.some((p: string) => p === 'approve' || p === 'admin');
  const sugg = useLoad<any[]>(canEdit ? '/faq/suggestions' : null, [canEdit]);
  const trans = useLoad<{ languages: string[]; entries: Record<string, Record<string, string>> }>('/faq/translations');
  const run = useRun(() => (list.reload(), sugg.reload(), trans.reload()));
  const [form, setForm] = useState<FaqForm | null>(null);
  // nach einer Stapelübersetzung auch die Übersetzungslisten der einzelnen Einträge neu laden
  const [rev, setRev] = useState(0);
  const toggle = (l: string[], v: string) => (l.includes(v) ? l.filter((x) => x !== v) : [...l, v]);
  const save = async () => {
    if (!form) return;
    const body = { question: form.question, answer: form.answer, roles: form.roles, divisions: form.divisions, status: form.status, ...(form.sourceQuestion ? { sourceQuestion: form.sourceQuestion } : {}) };
    if (await run(() => (form.id ? patch(`/faq/${form.id}`, body) : post('/faq', body)), 'FAQ-Eintrag gespeichert.')) setForm(null);
  };
  return (
    <Page title="FAQ" subtitle="Häufige Fragen je Rolle und Sparte – mit Vorschlägen aus dem Handbuch-Assistenten" actions={canEdit && <button className="btn primary" onClick={() => setForm(emptyFaq())}>Frage hinzufügen</button>}>
      {canEdit && <MasterDataImport kind="faq" onDone={() => (list.reload(), sugg.reload())} />}
      {canEdit && (trans.data?.languages.length ?? 0) > 0 && <FaqBatchCard languages={trans.data!.languages} entries={trans.data!.entries} rev={rev} onChanged={() => (trans.reload(), setRev((r) => r + 1))} />}
      {canApprove && (trans.data?.languages.length ?? 0) > 0 && <FaqApproveCard languages={trans.data!.languages} rev={rev} onChanged={() => (trans.reload(), setRev((r) => r + 1))} />}
      {form && (
        <Card title={form.id ? 'FAQ-Eintrag bearbeiten' : 'Neuer FAQ-Eintrag'}>
          <label className="block">Frage <input value={form.question} onChange={(e) => setForm({ ...form, question: e.target.value })} /></label>
          <label className="block">Antwort (Markdown) <textarea rows={4} value={form.answer} onChange={(e) => setForm({ ...form, answer: e.target.value })} /></label>
          <fieldset className="checks"><legend>Rollen (keine = alle)</legend>
            {ref?.roles.filter((r) => r.code !== 'all').map((r) => <label key={r.code} className="inline"><input type="checkbox" checked={form.roles.includes(r.code)} onChange={() => setForm({ ...form, roles: toggle(form.roles, r.code) })} /> <RefIcon name={r.icon} /> {r.label}</label>)}
          </fieldset>
          <fieldset className="checks"><legend>Sparten (keine = alle)</legend>
            {ref?.divisions.filter((d) => d.code !== 'all' && d.code !== 'unconfirmed').map((d) => <label key={d.code} className="inline"><input type="checkbox" checked={form.divisions.includes(d.code)} onChange={() => setForm({ ...form, divisions: toggle(form.divisions, d.code) })} /> <RefIcon name={d.icon} /> {d.label}</label>)}
          </fieldset>
          <label className="inline">Status
            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}><option value="draft">Entwurf</option><option value="published">veröffentlicht</option></select>
          </label>
          <div className="actions">
            <Gated className="btn primary" missing={[form.question.trim().length < 3 && 'Frage mit mindestens 3 Zeichen', !form.answer.trim() && 'Antwort']} onClick={save}>Speichern</Gated>
            <button className="btn" onClick={() => setForm(null)}>Abbrechen</button>
          </div>
        </Card>
      )}
      <Card title={`Fragen${list.data ? ` (${list.data.length})` : ''}`}>
        <ErrorBox error={list.error} />
        {list.data && !list.data.length && <Empty>Noch keine FAQ-Einträge.</Empty>}
        {list.data?.map((f, i) => (
          <details key={f.id} className="faq-entry">
            <summary><strong>{f.question}</strong> {f.status === 'draft' && <span className="tag">Entwurf</span>} {f.source === 'assistant' && <span className="tag">aus Assistent</span>}
              {[...f.roles.map((r: string) => ref?.roles.find((x) => x.code === r)?.label ?? r), ...f.divisions.map((d: string) => ref?.divisions.find((x) => x.code === d)?.label ?? d)].map((l) => <span key={l} className="tag">{l}</span>)}
              {f.language !== 'de' && <span className="tag">{f.language.toUpperCase()}</span>}
              {Object.entries(trans.data?.entries[f.id] ?? {}).map(([l, st]) => <span key={l} className={`tag small faq-tr faq-tr-${st}`} title={`${l.toUpperCase()}: ${TR_LABEL[st]}`}>{l.toUpperCase()} {TR_ICON[st]}</span>)}
            </summary>
            <Md text={f.answer} />
            {f.language === 'de' && (trans.data?.languages.length ?? 0) > 0 && <FaqTranslations faqId={f.id} question={f.question} canEdit={canEdit} rev={rev} onChanged={() => trans.reload()} />}
            {canEdit && (
              <div className="row-actions">
                <button className="btn small" onClick={() => setForm({ id: f.id, question: f.question, answer: f.answer, roles: f.roles, divisions: f.divisions, status: f.status })}>Bearbeiten</button>
                <button className="btn small" disabled={i === 0} onClick={() => run(() => patch(`/faq/${f.id}`, { move: 'up' }))} aria-label={`${f.question} nach oben`}>↑</button>
                <button className="btn small" disabled={i === list.data!.length - 1} onClick={() => run(() => patch(`/faq/${f.id}`, { move: 'down' }))} aria-label={`${f.question} nach unten`}>↓</button>
                <button className="btn small danger" onClick={() => confirm('FAQ-Eintrag löschen?') && run(() => del(`/faq/${f.id}`), 'Gelöscht.')}>Löschen</button>
              </div>
            )}
          </details>
        ))}
      </Card>
      {canEdit && sugg.data && sugg.data.length > 0 && (
        <Card title="Vorschläge aus dem Assistenten">
          <ul>
            {sugg.data.map((s) => (
              <li key={s.question}>
                <strong>{s.question}</strong> <span className="small muted">– {s.reason}, {s.asked}× gefragt</span>{' '}
                <button className="btn small" onClick={() => setForm({ ...emptyFaq(), question: s.question, answer: s.suggestedAnswer ?? '', roles: s.roles, sourceQuestion: s.question })}>Als FAQ übernehmen</button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </Page>
  );
}

// ---------- Planung ----------

const PLAN_LABEL: Record<string, string> = { open: 'offen', in_progress: 'in Arbeit', review: 'im Review', done: 'fertig' };

export function PlanningPage() {
  const { ref } = useApp();
  const list = useLoad<any>('/outlines');
  // Sprung aus einer Erinnerung: /stammdaten/planung?outline=…
  const [params] = useSearchParams();
  const [outlineId, setOutlineId] = useState<string | null>(params.get('outline'));
  const selected = outlineId ?? list.data?.items.find((o: any) => o.status === 'active')?.id ?? list.data?.items[0]?.id ?? null;
  const plan = useLoad<any>(selected ? `/outlines/${selected}/plan` : null, [selected]);
  const canEdit = useCanEdit();
  const run = useRun(plan.reload);
  const [drafts, setDrafts] = useState<Record<string, any>>({});
  const value = (i: any, k: string) => drafts[i.nodeId]?.[k] ?? i[k] ?? '';
  const set = (i: any, k: string, v: string) => setDrafts({ ...drafts, [i.nodeId]: { ...drafts[i.nodeId], [k]: v } });
  const save = async (i: any) => {
    const d = drafts[i.nodeId] ?? {};
    if (await run(() => put(`/outline-nodes/${i.nodeId}/plan`, { assignee: d.assignee ?? i.assignee, dueDate: (d.dueDate ?? i.dueDate) || null, status: d.status ?? i.status, note: d.note ?? i.note }), `Planung für ${i.number} gespeichert.`)) {
      const rest = { ...drafts };
      delete rest[i.nodeId];
      setDrafts(rest);
    }
  };
  const s = plan.data?.summary;
  return (
    <Page title="Planung" subtitle="Redaktionsplanung je Kapitel und Unterkapitel einer Gliederung">
      <ErrorBox error={list.error ?? plan.error} />
      {list.data && !list.data.items.length && <Empty>Noch keine Gliederung. Legen Sie unter <Link to="/stammdaten/inhaltsverzeichnis">Inhaltsverzeichnis</Link> eine an.</Empty>}
      {list.data && list.data.items.length > 0 && (
        <div className="filters">
          <label className="inline">Gliederung
            <select value={selected ?? ''} onChange={(e) => setOutlineId(e.target.value)}>
              {list.data.items.map((o: any) => <option key={o.id} value={o.id}>{o.name} – V{o.versionNo}{o.status === 'active' ? ' (aktiv)' : ''}</option>)}
            </select>
          </label>
        </div>
      )}
      {s && (
        <Card title="Fortschritt">
          <p><strong>{s.progress} %</strong> fertig · {s.open} offen · {s.in_progress} in Arbeit · {s.review} im Review · {s.done} fertig{s.overdue > 0 && <> · <span className="overdue">{s.overdue} überfällig</span></>}</p>
          <progress max={100} value={s.progress} aria-label="Fortschritt in Prozent" />
        </Card>
      )}
      {plan.data && (
        <div className="table-wrap" role="region" aria-label="Redaktionsplan" tabIndex={0}>
          <table>
            <thead><tr><th>Nr.</th><th>Kapitel</th><th>Schnipsel</th><th>Verantwortlich</th><th>Termin</th><th>Status</th><th>Notiz</th>{canEdit && <th>Aktion</th>}</tr></thead>
            <tbody>
              {plan.data.items.map((i: any) => (
                <tr key={i.nodeId}>
                  <td>{i.number}</td>
                  <td style={{ paddingLeft: i.level === 2 ? 24 : undefined }}>{i.title}</td>
                  <td>{i.snippets}</td>
                  {canEdit ? (
                    <>
                      <td>
                        <select aria-label={`Verantwortlich für ${i.number}`} value={value(i, 'assignee')} onChange={(e) => set(i, 'assignee', e.target.value)}>
                          <option value="">–</option>
                          {ref?.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                          {i.assignee && !ref?.users.some((u) => u.id === i.assignee) && <option value={i.assignee}>{i.assignee}</option>}
                        </select>
                      </td>
                      <td><input type="date" aria-label={`Termin für ${i.number}`} value={value(i, 'dueDate')} onChange={(e) => set(i, 'dueDate', e.target.value)} />{i.overdue && <div className="overdue small">überfällig</div>}</td>
                      <td>
                        <select aria-label={`Status von ${i.number}`} value={value(i, 'status')} onChange={(e) => set(i, 'status', e.target.value)}>
                          {Object.entries(PLAN_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                        </select>
                      </td>
                      <td><input aria-label={`Notiz zu ${i.number}`} value={value(i, 'note')} onChange={(e) => set(i, 'note', e.target.value)} /></td>
                      <td><button className="btn small primary" disabled={!drafts[i.nodeId]} onClick={() => save(i)}>Speichern</button></td>
                    </>
                  ) : (
                    <>
                      <td>{ref?.users.find((u) => u.id === i.assignee)?.name ?? i.assignee ?? '–'}</td>
                      <td>{i.dueDate ?? '–'}{i.overdue && <span className="overdue"> (überfällig)</span>}</td>
                      <td>{PLAN_LABEL[i.status]}</td>
                      <td>{i.note ?? ''}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Page>
  );
}

const TR_LABEL: Record<string, string> = { missing: 'fehlt', draft: 'Entwurf', approved: 'freigegeben', outdated: 'veraltet' };
const TR_ICON: Record<string, string> = { missing: '–', draft: '✎', approved: '✓', outdated: '⚠' };
const ISSUE_LABEL: Record<string, string> = {
  empty: 'leer', numbers_changed: 'Zahlen abweichend', structure_changed: 'Aufbau abweichend', no_sources: 'ohne Quellsatz', unknown_source: 'unbekannter Quellsatz', uncovered_source: 'Satz fehlt',
  placeholders_changed: 'Platzhalter abweichend', formatting_changed: 'Fettung abweichend', signal_word_missing: 'Signalwort fehlt', term_translation: 'Begriff nicht wie vorgegeben',
};

/** Übersetzungen eines FAQ-Eintrags (ADR-077): je Projektsprache von Hand oder als KI-Vorschlag, dann freigeben */
const LANG_DE: Record<string, string> = { en: 'Englisch', fr: 'Französisch', es: 'Spanisch', it: 'Italienisch', nl: 'Niederländisch', pl: 'Polnisch', cs: 'Tschechisch', pt: 'Portugiesisch' };

/**
 * KI-Stapelübersetzung (ADR-124): alle fehlenden und veralteten FAQ einer Sprache in einem Schritt als Entwurf übersetzen.
 * Fortschritt mit Abbruch; danach wie gewohnt prüfen und (durch eine andere Person) freigeben.
 */
function FaqBatchCard({ languages, entries, rev, onChanged }: { languages: string[]; entries: Record<string, Record<string, string>>; rev: number; onChanged: () => void }) {
  const { notify } = useApp();
  const [params] = useSearchParams();
  const [lang, setLang] = useState(() => (languages.includes(params.get('sprache') ?? '') ? params.get('sprache')! : languages[0]));
  const llm = useLoad<any>('/llm/status');
  const batches = useLoad<any[]>(`/faq/translation-batches?language=${lang}`, [lang]);
  const preview = useLoad<any>(`/faq/translation-batches/preview?language=${lang}`, [lang, rev]);
  const last = batches.data?.[0];
  const running = !!last && ['queued', 'processing'].includes(last.status);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => batches.reload(), 1200);
    return () => clearInterval(timer);
  }, [running, last?.id]);
  useEffect(() => {
    if (last && !running) onChanged();
  }, [last?.status]);
  const count = (st: string) => Object.values(entries).filter((e) => e[lang] === st).length;
  const missing = count('missing');
  const outdated = count('outdated');
  const drafts = count('draft');
  const name = LANG_DE[lang] ?? lang.toUpperCase();
  const start = async () => {
    if (llm.data?.external && !confirm(`Die deutschen Fragen und Antworten werden zur Übersetzung an ${llm.data.provider} (${llm.data.model}) übertragen. Einträge mit personenbezogenen Daten bleiben ausgenommen. Fortfahren?`)) return;
    try {
      const b = await post<any>('/faq/translation-batches', { language: lang });
      notify(`KI-Übersetzung von ${b.total} Frage${b.total === 1 ? '' : 'n'} ins ${name.replace(/isch$/, 'ische')} gestartet.`);
      batches.reload();
    } catch (e) {
      notify(errorText(e), 'error');
    }
  };
  const cancel = async () => {
    try {
      await post(`/faq/translation-batches/${last.id}/cancel`, {});
      batches.reload();
    } catch (e) {
      notify(errorText(e), 'error');
    }
  };
  return (
    <Card title="Häufige Fragen übersetzen" className="rewrite-batch">
      <div className="filters">
        <label className="inline">Sprache
          <select value={lang} onChange={(e) => setLang(e.target.value)} disabled={running}>
            {languages.map((l) => <option key={l} value={l}>{LANG_DE[l] ?? l.toUpperCase()}</option>)}
          </select>
        </label>
        <span className="small" aria-live="polite">{missing} fehlen · {outdated} veraltet · {drafts} Entwürfe warten auf Freigabe</span>
      </div>
      {!llm.data?.enabled ? <p className="small muted">Der KI-Dienst ist nicht eingerichtet – Übersetzungen werden je Frage von Hand erfasst.</p> : (
        <div className="row-actions">
          {running || missing + outdated > 0
            ? <button className="btn primary" disabled={running} onClick={() => void start()}>{running ? 'KI übersetzt …' : `✨ ${missing + outdated} fehlende und veraltete mit KI übersetzen`}</button>
            : <span className="small">✓ Alle Fragen liegen in {name} aktuell vor (als Entwurf oder freigegeben).</span>}
        </div>
      )}
      {llm.data?.enabled && !running && (preview.data?.eligible ?? 0) > 0 && (
        <EstimateLine estimate={preview.data.estimate} unit={`${preview.data.eligible} Fragen mit Antwort${preview.data.privacy ? ` (${preview.data.privacy} wegen personenbezogener Daten ausgenommen)` : ''}`} />
      )}
      {last && (
        <div className="batch-status" role="status" aria-label={`Stand der KI-Übersetzung ${name}`}>
          {running ? (
            <>
              <progress max={last.total} value={last.done} aria-label="Fortschritt" />
              <span className="small">{last.done} von {last.total} übersetzt{last.flagged > 0 && ` · ${last.flagged} mit Prüfbefund`}</span>
              <button className="btn small" disabled={last.cancelRequested} onClick={() => void cancel()}>{last.cancelRequested ? 'Wird abgebrochen …' : 'Abbrechen'}</button>
            </>
          ) : (
            <span className="small">
              Letzter Auftrag ({formatDateTime(last.finishedAt ?? last.createdAt)}): {last.status === 'completed' ? 'abgeschlossen' : last.status === 'cancelled' ? 'abgebrochen' : 'fehlgeschlagen'} –{' '}
              {last.translated} übersetzt{last.flagged > 0 && `, ${last.flagged} mit Prüfbefund`}{last.failed > 0 && `, ${last.failed} fehlgeschlagen`}{last.skipped > 0 && `, ${last.skipped} übersprungen`}.
              {(last.translated + last.flagged) > 0 && ' Die Entwürfe stehen unten bei den Fragen zur Prüfung und Freigabe.'}
              {last.error && <span className="sev-text"> {last.error}</span>}
            </span>
          )}
        </div>
      )}
      {last && !running && <UsageLine usage={last.usage} estimate={last.estimate} />}
    </Card>
  );
}

const BLOCKED_LABEL: Record<string, string> = { issues: 'erst die Prüfbefunde beheben', own_edit: 'zuletzt von Ihnen bearbeitet – Freigabe durch eine andere Person (Vier-Augen-Prinzip)' };

/**
 * Sammelfreigabe (ADR-130): Entwürfe einer Sprache nebeneinander prüfen – deutsche Quelle und Übersetzung – und die ausgewählten
 * in einem Schritt freigeben. Es gelten dieselben Regeln wie bei der Einzelfreigabe.
 */
function FaqApproveCard({ languages, rev, onChanged }: { languages: string[]; rev: number; onChanged: () => void }) {
  const { notify } = useApp();
  const [params] = useSearchParams();
  const [lang, setLang] = useState(() => (languages.includes(params.get('sprache') ?? '') ? params.get('sprache')! : languages[0]));
  const list = useLoad<any[]>(`/faq/translations/approvable?language=${lang}`, [lang, rev]);
  // Sprache, zu der die angezeigte Liste gehört: beim Sprachwechsel bleibt die alte Antwort stehen, bis die neue da ist –
  // so lange ist nichts auswählbar und nichts freigebbar (sonst gälte die Freigabe der neuen Sprache)
  const [shownLang, setShownLang] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  // neu geladen: alle freigebbaren vorausgewählt
  useEffect(() => {
    if (!list.data) return;
    setShownLang(lang);
    setPicked(list.data.filter((t) => !t.blocked).map((t) => t.faqId));
  }, [list.data]);
  const switchLang = (l: string) => (setPicked([]), setLang(l));
  const fresh = shownLang === lang && !list.loading && !list.error;
  const items = fresh ? list.data ?? [] : [];
  const ready = items.filter((t) => !t.blocked);
  const [busy, setBusy] = useState(false);
  const name = LANG_DE[lang] ?? lang.toUpperCase();
  const approve = async () => {
    setBusy(true);
    const approved: string[] = [];
    const skipped: { faqId: string; detail: string }[] = [];
    try {
      // der Server nimmt höchstens 200 Einträge je Anfrage – größere Auswahl in Teilen senden
      for (let i = 0; i < picked.length; i += 200) {
        const r = await post<any>('/faq/translations/approve', { language: lang, faqIds: picked.slice(i, i + 200) });
        approved.push(...r.approved);
        skipped.push(...r.skipped);
      }
      notify(`${approved.length} Übersetzung${approved.length === 1 ? '' : 'en'} (${name}) freigegeben.${skipped.length ? ` ${skipped.length} nicht freigegeben: ${skipped[0].detail}` : ''}`, skipped.length ? 'error' : undefined);
    } catch (e) {
      notify(`${approved.length ? `${approved.length} freigegeben, dann: ` : ''}${errorText(e)}`, 'error');
    } finally {
      setBusy(false);
      list.reload();
      onChanged();
    }
  };
  if (fresh && !items.length) return (
    <Card title="Übersetzungen freigeben">
      <div className="filters">
        <label className="inline">Sprache
          <select value={lang} onChange={(e) => switchLang(e.target.value)}>{languages.map((l) => <option key={l} value={l}>{LANG_DE[l] ?? l.toUpperCase()}</option>)}</select>
        </label>
        <span className="small">✓ Keine Entwürfe in {name} warten auf Freigabe.</span>
      </div>
    </Card>
  );
  return (
    <Card title="Übersetzungen freigeben">
      <div className="filters">
        <label className="inline">Sprache
          <select value={lang} onChange={(e) => switchLang(e.target.value)}>{languages.map((l) => <option key={l} value={l}>{LANG_DE[l] ?? l.toUpperCase()}</option>)}</select>
        </label>
        <span className="small" aria-live="polite">{fresh ? `${items.length} Entwürfe · ${ready.length} von Ihnen freigebbar` : 'Lade …'}</span>
      </div>
      <ErrorBox error={list.error} />
      <ul className="plain approve-list">
        {items.map((t) => (
          <li key={t.faqId}>
            <label className="approve-item">
              <input type="checkbox" disabled={!!t.blocked} checked={picked.includes(t.faqId)}
                onChange={(e) => setPicked(e.target.checked ? [...picked, t.faqId] : picked.filter((x) => x !== t.faqId))}
                aria-describedby={t.blocked ? `blk-${t.faqId}` : undefined} />
              <span>
                <span className="small muted">{t.sourceQuestion}</span><br />
                <strong lang={lang}>{t.question}</strong> {t.mode === 'machine' && <span className="tag small">KI-Vorschlag</span>}
              </span>
            </label>
            <details className="small"><summary>Antworten vergleichen</summary>
              <div className="tr-row"><div className="tr-source" lang="de"><Md text={t.sourceAnswer} /></div><div className="tr-target" lang={lang}><Md text={t.answer} /></div></div>
            </details>
            {t.blocked && <span id={`blk-${t.faqId}`} className="small muted">{BLOCKED_LABEL[t.blocked]}{t.blocked === 'issues' && `: ${t.issues.map((i: string) => ISSUE_LABEL[i] ?? i).join(', ')}`}</span>}
          </li>
        ))}
      </ul>
      {ready.length > 0 && (
        <div className="row-actions">
          <button className="btn small" onClick={() => setPicked(picked.length === ready.length ? [] : ready.map((t) => t.faqId))}>{picked.length === ready.length ? 'Auswahl aufheben' : 'Alle auswählen'}</button>
          <Gated className="btn primary" busy={busy || !fresh} missing={[!picked.length && 'mindestens einen Eintrag auswählen']} onClick={() => void approve()}>{picked.length} ausgewählte freigeben</Gated>
        </div>
      )}
    </Card>
  );
}

function FaqTranslations({ faqId, question, canEdit, rev, onChanged }: { faqId: string; question: string; canEdit: boolean; rev: number; onChanged: () => void }) {
  const list = useLoad<any[]>(`/faq/${faqId}/translations`, [faqId, rev]);
  const me = useLoad<any>('/me');
  const canApprove = !!me.data?.permissions?.some((p: string) => p === 'approve' || p === 'admin');
  const run = useRun(() => (list.reload(), onChanged()));
  const [edit, setEdit] = useState<{ language: string; question: string; answer: string } | null>(null);
  const saveEdit = async () => {
    if (edit && await run(() => put(`/faq/${faqId}/translations/${edit.language}`, { question: edit.question, answer: edit.answer }), 'Übersetzung gespeichert.')) setEdit(null);
  };
  return (
    <section className="faq-translations" aria-label={`Übersetzungen zu „${question}“`}>
      <h4>Übersetzungen</h4>
      <ErrorBox error={list.error} />
      <ul className="plain">
        {list.data?.map((t) => {
          const cur = edit && edit.language === t.language ? edit : null;
          return (
          <li key={t.language}>
            <strong>{t.languageName}</strong>{' '}
            <span className={`tag small faq-tr faq-tr-${t.outdated ? 'outdated' : t.status}`}>{TR_LABEL[t.outdated ? 'outdated' : t.status]}</span>
            {t.mode === 'machine' && t.status === 'draft' && <span className="tag small">KI-Vorschlag</span>}
            {t.issues.length > 0 && <span className="small sev-text"> · Prüfbefund: {t.issues.map((i: string) => ISSUE_LABEL[i] ?? i).join(', ')}</span>}
            {t.question && <div className="small" lang={t.language}><em>{t.question}</em></div>}
            <span className="row-actions">
              {canEdit && <button className="btn small" aria-label={`${t.languageName} ${t.status === 'missing' ? 'übersetzen' : 'bearbeiten'}`} onClick={() => setEdit({ language: t.language, question: t.question ?? '', answer: t.answer ?? '' })}>{t.status === 'missing' ? 'Übersetzen' : 'Bearbeiten'}</button>}
              {canEdit && <button className="btn small" aria-label={`${t.languageName}: KI-Vorschlag`} onClick={() => run(() => post(`/faq/${faqId}/translations/${t.language}/machine`, {}), `KI-Vorschlag ${t.languageName} erstellt – bitte prüfen und freigeben.`)}><Ico icon={SparklesIcon} />KI-Vorschlag</button>}
              {canApprove && t.status === 'draft' && !t.outdated && (() => {
                // Freigabe nur ohne Prüfbefunde und durch eine andere Person als die zuletzt bearbeitende (Vier-Augen-Prinzip, ADR-077)
                const why = t.issues.length ? 'erst die Prüfbefunde beheben' : t.updatedBy === me.data?.id ? 'Freigabe durch eine andere Person (Vier-Augen-Prinzip)' : null;
                return (
                  <>
                    <button className="btn small primary" disabled={!!why} aria-label={`${t.languageName} freigeben`} aria-describedby={why ? `why-${faqId}-${t.language}` : undefined}
                      onClick={() => run(() => post(`/faq/${faqId}/translations/${t.language}/approve`, {}), `Übersetzung ${t.languageName} freigegeben.`)}>Freigeben</button>
                    {why && <span id={`why-${faqId}-${t.language}`} className="small muted">{why}</span>}
                  </>
                );
              })()}
              {canEdit && t.status !== 'missing' && <button className="btn small danger" aria-label={`${t.languageName} löschen`} onClick={() => confirm(`Übersetzung ${t.languageName} löschen?`) && run(() => del(`/faq/${faqId}/translations/${t.language}`), 'Übersetzung gelöscht.')}>Löschen</button>}
            </span>
            {cur && (
              <div className="faq-tr-edit">
                <label className="block">Frage ({t.languageName}) <input lang={t.language} value={cur.question} onChange={(e) => setEdit({ ...cur, question: e.target.value })} /></label>
                <label className="block">Antwort ({t.languageName}, Markdown) <textarea lang={t.language} rows={3} value={cur.answer} onChange={(e) => setEdit({ ...cur, answer: e.target.value })} /></label>
                <span className="row-actions">
                  <button className="btn small primary" disabled={cur.question.trim().length < 3 || !cur.answer.trim()} onClick={() => void saveEdit()}>Speichern</button>
                  <button className="btn small" onClick={() => setEdit(null)}>Abbrechen</button>
                </span>
              </div>
            )}
          </li>
          );
        })}
      </ul>
    </section>
  );
}
