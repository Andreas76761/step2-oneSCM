import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { download, patch, post } from '../api';
import { Card, Empty, ErrorBox, Md, Page, Status, errorText, useApp, useLoad } from '../components/ui';
import { EstimateLine, UsageLine } from '../components/EstimateLine';

/** Mehrsprachigkeit (ADR-020): Übersetzungen freigegebener Kapitel je Zielsprache */
export function TranslationsPage() {
  const { notify } = useApp();
  const chapters = useLoad<any[]>('/chapters?outline=all');
  const langs = useLoad<any>('/languages');
  const llm = useLoad<any>('/llm/status');
  const me = useLoad<any>('/me');
  const approved = (chapters.data ?? []).filter((c) => c.versions.some((v: any) => v.status === 'approved'));
  const [chapterId, setChapterId] = useState('');
  useEffect(() => {
    if (!chapterId && approved.length) setChapterId(approved[0].id);
  }, [approved.length]);
  const list = useLoad<any[]>(chapterId ? `/translations?chapterId=${chapterId}` : null, [chapterId]);
  const [openId, setOpenId] = useState<string | null>(null);
  const perms: string[] = me.data?.permissions ?? [];
  const canEdit = perms.includes('edit') || perms.includes('admin');
  const projectLangs: string[] = langs.data?.projectLanguages ?? [];
  const name = (code: string) => langs.data?.languages.find((l: any) => l.code === code)?.name ?? code;
  const current = (list.data ?? []).filter((t) => !t.outdated);
  // Übersetzungswünsche aus der Leseransicht (ADR-075)
  const requests = useLoad<any[]>('/translation-requests');
  // nach Stapelübersetzung oder Einzelfreigabe die Prüfliste der Sammelfreigabe neu laden
  const [rev, setRev] = useState(0);
  // Filter der Wunschliste (ADR-089): Sprache und Termin, „überfällig“ auch per Link ?wuensche=ueberfaellig
  const [params] = useSearchParams();
  const [reqLang, setReqLang] = useState('');
  const [reqDue, setReqDue] = useState<'all' | 'dated' | 'overdue'>(params.get('wuensche') === 'ueberfaellig' ? 'overdue' : 'all');
  const shownRequests = (requests.data ?? []).filter((r) => (!reqLang || r.language === reqLang) && (reqDue === 'dated' ? !!r.neededBy : reqDue === 'overdue' ? r.overdue : true));
  const create = async (language: string, forChapter = chapterId) => {
    try {
      const t = await post<any>('/translations', { chapterId: forChapter, language });
      notify(`Übersetzung ${name(language)} angelegt.`);
      if (forChapter !== chapterId) setChapterId(forChapter);
      else list.reload();
      requests.reload();
      setOpenId(t.id);
    } catch (e) {
      notify(errorText(e), 'error');
    }
  };
  return (
    <Page title="Übersetzungen" subtitle="Freigegebene deutsche Kapitel in die Zielsprachen des Projekts übersetzen – mit Satz-Zuordnung und Freigabe je Sprache">
      {!projectLangs.length && <div className="alert">Für dieses Projekt sind keine Zielsprachen festgelegt. Die Administration legt sie unter <Link to="/projekte">Projekte</Link> fest.</div>}
      {!!requests.data?.length && (
        <Card title={`Gewünschte Übersetzungen (${requests.data.length})`}>
          <div className="filters" role="group" aria-label="Wünsche filtern">
            <label className="inline">Sprache
              <select value={reqLang} onChange={(e) => setReqLang(e.target.value)}>
                <option value="">alle</option>
                {[...new Set(requests.data.map((r) => r.language))].map((l) => <option key={l} value={l}>{name(l)}</option>)}
              </select>
            </label>
            <label className="inline">Termin
              <select value={reqDue} onChange={(e) => setReqDue(e.target.value as any)}>
                <option value="all">alle Wünsche</option>
                <option value="dated">mit Termin</option>
                <option value="overdue">überfällig ({requests.data.filter((r) => r.overdue).length})</option>
              </select>
            </label>
          </div>
          <p className="small muted">Leserinnen und Leser haben diese Kapitel in der Leseransicht angefordert – Wünsche mit Termin zuerst (überfällige hervorgehoben), danach die meistgewünschten – mit Begründungen (ohne Namen). Erledigt ist ein Wunsch, sobald die Übersetzung der aktuellen Fassung freigegeben ist.</p>
          <table className="table request-list">
            <thead><tr><th>Kapitel</th><th>Sprache</th><th>Wünsche</th><th>Benötigt bis</th><th>Stand</th><th>Zuletzt</th><th /></tr></thead>
            <tbody>
              {shownRequests.map((r) => (
                <tr key={`${r.chapterId}.${r.language}`}>
                  <td>{r.title}
                    {r.reasons?.length > 0 && (
                      <details className="request-reasons small">
                        <summary>{r.reasons.length === 1 ? '1 Begründung' : `${r.reasons.length} Begründungen`}</summary>
                        <ul>{r.reasons.map((x: any, i: number) => <li key={i}>„{x.text}“ <span className="muted">· {new Date(x.requestedAt).toLocaleDateString('de-DE')}</span></li>)}</ul>
                      </details>
                    )}
                  </td>
                  <td>{r.languageName}</td>
                  <td className="count">{r.count}</td>
                  <td className="small">{r.neededBy ? <>{new Date(`${r.neededBy}T00:00:00`).toLocaleDateString('de-DE')}{r.overdue && <> <span className="tag st-needs_regeneration">überfällig</span></>}</> : <span className="muted">–</span>}</td>
                  <td>{r.state === 'in_progress' ? <span className="tag">in Arbeit</span> : r.state === 'outdated' ? <span className="tag st-needs_regeneration">veraltet</span> : <span className="tag">fehlt</span>}</td>
                  <td className="small">{new Date(r.lastRequestedAt).toLocaleDateString('de-DE')}</td>
                  <td>
                    {canEdit && r.state !== 'in_progress' && approved.some((c) => c.id === r.chapterId)
                      ? <button className="btn small" aria-label={`„${r.title}“ übersetzen (${r.languageName})`} onClick={() => create(r.language, r.chapterId)}>Übersetzen</button>
                      : <button className="btn small" aria-label={`${r.title} öffnen`} onClick={() => (setChapterId(r.chapterId), setOpenId(null))}>Öffnen</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!shownRequests.length && <p className="small muted">Keine Wünsche für diese Auswahl.</p>}
        </Card>
      )}
      {perms.some((p) => p === 'approve' || p === 'admin') && projectLangs.length > 0 && <ChapterApproveCard languages={projectLangs} name={name} rev={rev} onChanged={() => (list.reload(), chapters.reload(), requests.reload())} />}
      {canEdit && projectLangs.length > 0 && <ChapterBatchCard languages={projectLangs} name={name} llm={llm.data} onChanged={() => (chapters.reload(), list.reload(), requests.reload(), setRev((r) => r + 1))} />}
      <Card title="Kapitel">
        {!approved.length ? <Empty>Noch kein Kapitel freigegeben – übersetzt werden nur freigegebene Versionen.</Empty> : (
          <div className="filters">
            <select aria-label="Kapitel für Übersetzungen" value={chapterId} onChange={(e) => (setChapterId(e.target.value), setOpenId(null))}>
              {approved.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
            {canEdit && projectLangs.filter((l) => !current.some((t) => t.language === l)).map((l) => (
              <button key={l} className="btn" onClick={() => create(l)}>+ {name(l)}</button>
            ))}
          </div>
        )}
        <ErrorBox error={list.error} />
        {!!list.data?.length && (
          <table className="table">
            <thead><tr><th>Sprache</th><th>Titel</th><th>Quelle</th><th>Status</th><th>Fortschritt</th><th /></tr></thead>
            <tbody>
              {list.data.map((t) => (
                <tr key={t.id} aria-current={openId === t.id ? 'true' : undefined}>
                  <td>{t.languageName}</td>
                  <td>{t.title ?? <span className="muted">–</span>}</td>
                  <td>Version {t.sourceVersionNo}{t.outdated && <> <span className="tag st-needs_regeneration">veraltet</span></>}</td>
                  <td><Status s={t.status} />{t.jobStatus && t.jobStatus !== 'completed' && <> <Status s={t.jobStatus} /></>}</td>
                  <td>{t.translated} / {t.blocks}{t.flagged > 0 && <> · <span className="sev-text">{t.flagged} mit Befund</span></>}</td>
                  <td><button className="btn small" onClick={() => setOpenId(openId === t.id ? null : t.id)}>{openId === t.id ? 'Schließen' : 'Öffnen'}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {openId && <TranslationEditor id={openId} canEdit={canEdit} canApprove={perms.includes('approve') || perms.includes('admin')} llm={llm.data} issueLabels={langs.data?.issueLabels ?? {}} onChanged={() => (list.reload(), setRev((r) => r + 1))} />}
    </Page>
  );
}

/**
 * Kapitel als Stapel übersetzen (ADR-083): alle freigegebenen Kapitel ohne Übersetzung der aktuellen Fassung einer Sprache
 * in einem Schritt anlegen und per KI vorübersetzen – mit Fortschritt und Abbruch; danach je Kapitel prüfen und freigeben.
 */
function ChapterBatchCard({ languages, name, llm, onChanged }: { languages: string[]; name: (code: string) => string; llm: any; onChanged: () => void }) {
  const { notify } = useApp();
  const [params] = useSearchParams();
  const [lang, setLang] = useState(() => (languages.includes(params.get('sprache') ?? '') ? params.get('sprache')! : languages[0]));
  const preview = useLoad<any>(`/translation-batches/preview?language=${lang}`, [lang]);
  const batches = useLoad<any[]>(`/translation-batches?language=${lang}`, [lang]);
  const last = batches.data?.[0];
  const running = !!last && ['queued', 'processing'].includes(last.status);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => batches.reload(), 1500);
    return () => clearInterval(timer);
  }, [running, last?.id]);
  useEffect(() => {
    if (last && !running) (preview.reload(), onChanged());
  }, [last?.status, last?.done]);
  const p = preview.data;
  const start = async () => {
    if (llm?.external && !confirm(`Die deutschen Absätze von ${p.pending} Kapiteln werden zur Übersetzung an ${llm.provider} (${llm.model}) übertragen. Absätze mit personenbezogenen Daten bleiben ausgenommen. Fortfahren?`)) return;
    try {
      const b = await post<any>('/translation-batches', { language: lang });
      notify(`KI-Übersetzung von ${b.total} Kapitel${b.total === 1 ? '' : 'n'} (${name(lang)}) gestartet.`);
      batches.reload();
    } catch (e) {
      notify(errorText(e), 'error');
    }
  };
  const cancel = async () => {
    try {
      await post(`/translation-batches/${last.id}/cancel`, {});
      batches.reload();
    } catch (e) {
      notify(errorText(e), 'error');
    }
  };
  return (
    <Card title="Kapitel als Stapel übersetzen" className="rewrite-batch">
      <div className="filters">
        <label className="inline">Sprache
          <select value={lang} onChange={(e) => setLang(e.target.value)} disabled={running}>
            {languages.map((l) => <option key={l} value={l}>{name(l)}</option>)}
          </select>
        </label>
        {p && <span className="small" aria-live="polite">{p.missing} Kapitel ohne Übersetzung · {p.outdated} mit veralteter Übersetzung</span>}
      </div>
      {p && p.pending > 0 && !running && <EstimateLine estimate={p.estimate} unit={`${p.blocks} Absätze und ${p.pending} Titel`} />}
      {!llm?.enabled ? <p className="small muted">Der KI-Dienst ist nicht eingerichtet – Kapitel werden einzeln über „+ Sprache“ angelegt und von Hand übersetzt.</p> : (
        <div className="row-actions">
          {running || (p?.pending ?? 0) > 0
            ? <button className="btn primary" disabled={running || !p} onClick={() => void start()}>{running ? 'KI übersetzt …' : `✨ ${p.pending} Kapitel mit KI vorübersetzen`}</button>
            : p && <span className="small">✓ Alle freigegebenen Kapitel haben in {name(lang)} eine Übersetzung der aktuellen Fassung (Entwurf oder freigegeben).</span>}
        </div>
      )}
      {p && p.pending > 0 && !running && (
        <details className="small batch-chapters">
          <summary>Welche Kapitel?</summary>
          <ul>{p.chapters.map((c: any) => <li key={c.chapterId}>{c.title}{c.outdated && <span className="muted"> (veraltete Übersetzung wird ersetzt)</span>}</li>)}</ul>
        </details>
      )}
      {last && (
        <div className="batch-status" role="status" aria-label={`Stand der Kapitel-Übersetzung ${name(lang)}`}>
          {running ? (
            <>
              <progress max={last.total} value={last.done} aria-label="Fortschritt" />
              <span className="small">{last.done} von {last.total} Kapiteln{last.flagged > 0 && ` · ${last.flagged} mit Prüfbefund`}</span>
              <button className="btn small" disabled={last.cancelRequested} onClick={() => void cancel()}>{last.cancelRequested ? 'Wird abgebrochen …' : 'Abbrechen'}</button>
            </>
          ) : (
            <span className="small">
              Letzter Auftrag ({new Date(last.finishedAt ?? last.createdAt).toLocaleString('de-DE')}): {last.status === 'completed' ? 'abgeschlossen' : last.status === 'cancelled' ? 'abgebrochen' : 'fehlgeschlagen'} –{' '}
              {last.translated} vollständig übersetzt{last.flagged > 0 && `, ${last.flagged} mit Prüfbefund oder offenen Absätzen`}{last.failed > 0 && `, ${last.failed} fehlgeschlagen`}{last.skipped > 0 && `, ${last.skipped} übersprungen`}.
              {(last.translated + last.flagged) > 0 && ' Die Entwürfe stehen unten je Kapitel zur Prüfung und Freigabe.'}
              {last.error && <span className="sev-text"> {last.error}</span>}
            </span>
          )}
        </div>
      )}
      {last && !running && <UsageLine usage={last.usage} estimate={last.estimate} />}
    </Card>
  );
}

const APPROVE_BLOCKED: Record<string, string> = {
  incomplete: 'noch nicht alle Absätze übersetzt', issues: 'erst die Prüfbefunde beheben', no_title: 'Kapiteltitel fehlt',
  own_edit: 'von Ihnen angelegt oder bearbeitet – Freigabe durch eine andere Person (Vier-Augen-Prinzip)',
};

/**
 * Sammelfreigabe (ADR-085): vollständig übersetzte Entwürfe der aktuellen Fassung einer Sprache auswählen und mit einem
 * Kommentar in einem Schritt freigeben. Gesperrte Einträge nennen den Grund.
 */
function ChapterApproveCard({ languages, name, rev, onChanged }: { languages: string[]; name: (code: string) => string; rev: number; onChanged: () => void }) {
  const { notify } = useApp();
  const [params] = useSearchParams();
  const [lang, setLang] = useState(() => (languages.includes(params.get('sprache') ?? '') ? params.get('sprache')! : languages[0]));
  const list = useLoad<any[]>(`/translations/approvable?language=${lang}`, [lang, rev]);
  // Sprache der angezeigten Liste: beim Wechsel erst freigeben, wenn die neue Liste da ist
  const [shownLang, setShownLang] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!list.data) return;
    setShownLang(lang);
    setPicked(list.data.filter((t) => !t.blocked).map((t) => t.translationId));
  }, [list.data]);
  const fresh = shownLang === lang && !list.loading && !list.error;
  const items = fresh ? list.data ?? [] : [];
  const ready = items.filter((t) => !t.blocked);
  const approve = async () => {
    setBusy(true);
    const approved: string[] = [];
    const skipped: { detail: string }[] = [];
    try {
      for (let i = 0; i < picked.length; i += 200) {
        const r = await post<any>('/translations/approve', { language: lang, translationIds: picked.slice(i, i + 200), comment });
        approved.push(...r.approved);
        skipped.push(...r.skipped);
      }
      notify(`${approved.length} Kapitelübersetzung${approved.length === 1 ? '' : 'en'} (${name(lang)}) freigegeben.${skipped.length ? ` ${skipped.length} nicht freigegeben: ${skipped[0].detail}` : ''}`, skipped.length ? 'error' : undefined);
      if (approved.length) setComment('');
    } catch (e) {
      notify(`${approved.length ? `${approved.length} freigegeben, dann: ` : ''}${errorText(e)}`, 'error');
    } finally {
      setBusy(false);
      list.reload();
      onChanged();
    }
  };
  return (
    <Card title="Kapitelübersetzungen freigeben">
      <div className="filters">
        <label className="inline">Sprache
          <select value={lang} onChange={(e) => (setPicked([]), setLang(e.target.value))}>{languages.map((l) => <option key={l} value={l}>{name(l)}</option>)}</select>
        </label>
        <span className="small" aria-live="polite">{fresh ? (items.length ? `${items.length} Entwürfe · ${ready.length} von Ihnen freigebbar` : `✓ Keine Entwürfe in ${name(lang)} warten auf Freigabe.`) : 'Lade …'}</span>
      </div>
      <ErrorBox error={list.error} />
      {items.length > 0 && (
        <ul className="plain approve-list">
          {items.map((t) => (
            <li key={t.translationId}>
              <label className="approve-item">
                <input type="checkbox" disabled={!!t.blocked} checked={picked.includes(t.translationId)}
                  onChange={(e) => setPicked(e.target.checked ? [...picked, t.translationId] : picked.filter((x) => x !== t.translationId))}
                  aria-describedby={t.blocked ? `cblk-${t.translationId}` : undefined} />
                <span>
                  <span className="small muted">{t.sourceTitle}</span><br />
                  <strong lang={lang}>{t.title ?? '–'}</strong> <span className="small muted">· {t.translated} / {t.blocks} Absätze</span>
                </span>
              </label>
              {t.blocked && <span id={`cblk-${t.translationId}`} className="small muted">{APPROVE_BLOCKED[t.blocked]}</span>}
            </li>
          ))}
        </ul>
      )}
      {ready.length > 0 && (
        <div className="form-row">
          <label>Kommentar zur Freigabe <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="z. B. Stichprobe geprüft" /></label>
          <button className="btn small" onClick={() => setPicked(picked.length === ready.length ? [] : ready.map((t) => t.translationId))}>{picked.length === ready.length ? 'Auswahl aufheben' : 'Alle auswählen'}</button>
          <button className="btn primary" disabled={busy || !fresh || !picked.length || !comment.trim()} onClick={() => void approve()}>{picked.length} ausgewählte freigeben</button>
        </div>
      )}
    </Card>
  );
}

function TranslationEditor({ id, canEdit, canApprove, llm, issueLabels, onChanged }: { id: string; canEdit: boolean; canApprove: boolean; llm: any; issueLabels: Record<string, string>; onChanged: () => void }) {
  const { notify } = useApp();
  const t = useLoad<any>(`/translations/${id}`, [id]);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [title, setTitle] = useState('');
  const [comment, setComment] = useState('');
  const d = t.data;
  const running = d && ['queued', 'processing'].includes(d.jobStatus);
  useEffect(() => {
    if (d) setTitle(d.title ?? '');
  }, [d?.title]);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => t.reload(), 1500);
    return () => clearInterval(timer);
  }, [running]);
  useEffect(() => {
    if (d && !running) onChanged();
  }, [d?.jobStatus]);
  const act = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn();
      notify(msg);
      t.reload();
      onChanged();
    } catch (e) {
      notify(errorText(e), 'error');
    }
  };
  if (!d) return <ErrorBox error={t.error} />;
  const draft = d.status === 'draft';
  return (
    <Card title={`${d.languageName}: ${d.sourceTitle}`}>
      <div className="form-row">
        <label>Titel in {d.languageName}
          <input value={title} disabled={!draft || !canEdit} onChange={(e) => setTitle(e.target.value)} aria-label="Übersetzter Kapiteltitel" />
        </label>
        {draft && canEdit && <button className="btn small" disabled={!title.trim() || title === d.title} onClick={() => act(() => patch(`/translations/${id}`, { title }), 'Titel gespeichert.')}>Titel speichern</button>}
        {draft && canEdit && llm?.enabled && (
          <button className="btn" disabled={running} onClick={() => {
            if (llm.external && !confirm(`Die deutschen Absätze werden zur Übersetzung an ${llm.provider} (${llm.model}) übertragen. Fortfahren?`)) return;
            void act(() => post(`/translations/${id}/machine`, {}), 'KI-Übersetzung gestartet.');
          }}>{running ? 'KI übersetzt …' : '✨ Unübersetzte Absätze mit KI übersetzen'}</button>
        )}
        <button className="btn small" onClick={() => download(`/api/v1/translations/${id}/export?format=md`, `${d.language}.md`).catch((e) => notify(errorText(e), 'error'))}>Export Markdown</button>
        <button className="btn small" onClick={() => download(`/api/v1/translations/${id}/export?format=html`, `${d.language}.html`).catch((e) => notify(errorText(e), 'error'))}>Export HTML</button>
      </div>
      {d.jobError && <p className="small sev-text">{d.jobError}</p>}
      {d.sections.map((s: any) => (
        <section key={s.code} className="tr-section">
          <h3>{s.title} <span className="muted small">→ {s.translatedTitle}</span></h3>
          {s.blocks.map((b: any) => (
            <div key={b.id} className="tr-row">
              <div className="tr-source" lang="de"><Md text={b.sourceText} /></div>
              <div className="tr-target" lang={d.language}>
                {draft && canEdit ? (
                  <>
                    <textarea rows={Math.max(3, (texts[b.id] ?? b.text ?? '').split('\n').length + 1)} value={texts[b.id] ?? b.text ?? ''} onChange={(e) => setTexts({ ...texts, [b.id]: e.target.value })} aria-label={`Übersetzung: ${b.sourceText.slice(0, 40)}`} />
                    <button className="btn small" disabled={!(texts[b.id] ?? '').trim() || texts[b.id] === b.text} onClick={() => act(() => patch(`/translation-blocks/${b.id}`, { text: texts[b.id] }), 'Übersetzung gespeichert.')}>Speichern</button>
                  </>
                ) : b.text ? <Md text={b.text} /> : <span className="muted">nicht übersetzt</span>}
                <div className="small">
                  <span className="tag">{b.mode === 'machine' ? `KI (${b.model})` : b.mode === 'edited' ? 'bearbeitet' : 'offen'}</span>
                  {b.issues.filter((x: string) => x !== 'empty' || b.text).map((x: string) => <span key={x} className="sev-text"> ✖ {issueLabels[x] ?? x}</span>)}
                  {b.sentences && <span className="muted"> · {b.sentences.length} Sätze der Quelle zugeordnet</span>}
                </div>
              </div>
            </div>
          ))}
        </section>
      ))}
      {draft && canApprove && (
        <div className="form-row">
          <label>Kommentar zur Freigabe <input value={comment} onChange={(e) => setComment(e.target.value)} aria-label="Kommentar zur Freigabe der Übersetzung" /></label>
          <button className="btn primary" disabled={!comment.trim()} onClick={() => act(() => post(`/translations/${id}/approve`, { comment }), `Übersetzung ${d.languageName} freigegeben.`)}>Übersetzung freigeben</button>
        </div>
      )}
      {!draft && <p className="small">Freigegeben von {d.approvedBy} am {new Date(d.approvedAt).toLocaleString('de-DE')}.</p>}
    </Card>
  );
}
