// Übersetzungen häufiger Fragen (ADR-077): je deutschem FAQ-Eintrag und Projektsprache eine Übersetzung – von Hand oder als
// KI-Vorschlag, mit Freigabe. Leseransicht, Druck und Online-Hilfe zeigen die freigegebene, aktuelle Übersetzung, sonst deutsch.
import { createHash } from 'node:crypto';
import { audit, privacyNames, type Ctx, type User } from '../context.js';
import { json, newId, now, parseJson, type Row } from '../db.js';
import { detectPrivacy } from '../domain/privacy.js';
import { fixedTranslations } from './terminology.js';
import { buildTranslatePrompt, checkTranslation, LANGUAGES, parseTranslateResponse, splitSentences, TRANSLATION_ISSUE_LABELS, type TranslationIssue } from '../domain/translate.js';
import { badRequest, conflict, notFound, Problem } from '../problem.js';
import { projectNotice } from './collaboration.js';
import { actualUsage, addUsage, estimateLlm } from './llmEstimate.js';

/** Fingerabdruck der deutschen Quelle: ändert sich Frage oder Antwort, ist die Übersetzung veraltet */
export const faqHash = (question: string, answer: string) => createHash('sha256').update(`${question}\u0000${answer}`).digest('hex').slice(0, 32);

async function projectLangs(ctx: Ctx) {
  return parseJson<string[]>((await ctx.db.get('SELECT languages FROM projects WHERE id = ?', ctx.projectId))?.languages, []);
}

/** Deutscher FAQ-Eintrag des Projekts (nur deutsche Einträge sind Quelle einer Übersetzung) */
async function sourceOf(ctx: Ctx, faqId: string) {
  const f = await ctx.db.get('SELECT * FROM faq_entries WHERE id = ? AND project_id = ?', faqId, ctx.projectId);
  if (!f) throw notFound(`FAQ-Eintrag ${faqId}`);
  if (f.language !== 'de') throw badRequest('Übersetzt werden deutsche FAQ-Einträge; dieser Eintrag ist bereits in einer anderen Sprache verfasst.');
  return f;
}

async function targetLanguage(ctx: Ctx, lang: string) {
  if (!(await projectLangs(ctx)).includes(lang)) throw badRequest(`Sprache „${lang}“ ist keine Zielsprache des Projekts.`);
  return lang;
}

const dto = (source: Row, t: Row | undefined, language: string) => {
  const outdated = !!t && t.source_hash !== faqHash(String(source.question), String(source.answer));
  return {
    faqId: source.id as string, language, languageName: LANGUAGES[language] ?? language,
    question: (t?.question as string | undefined) ?? null, answer: (t?.answer as string | undefined) ?? null,
    status: (t?.status as 'draft' | 'approved' | undefined) ?? 'missing', mode: (t?.mode as string | undefined) ?? null, outdated,
    issues: parseJson<TranslationIssue[]>(t?.issues, []), updatedBy: (t?.updated_by as string | undefined) ?? null, updatedAt: (t?.updated_at as string | undefined) ?? null,
    approvedBy: (t?.approved_by as string | undefined) ?? null, approvedAt: (t?.approved_at as string | undefined) ?? null,
  };
};

/** Übersetzungsstand eines FAQ-Eintrags in allen Projektsprachen */
export async function listFaqTranslations(ctx: Ctx, faqId: string) {
  const source = await sourceOf(ctx, faqId);
  const rows = await ctx.db.all('SELECT * FROM faq_translations WHERE faq_id = ?', faqId);
  return (await projectLangs(ctx)).map((l) => dto(source, rows.find((r) => r.language === l), l));
}

/** Stand aller deutschen FAQ-Einträge je Sprache (Übersicht in den Stammdaten) */
export async function faqTranslationSummary(ctx: Ctx) {
  const langs = await projectLangs(ctx);
  const sources = await ctx.db.all("SELECT id, question, answer FROM faq_entries WHERE project_id = ? AND language = 'de'", ctx.projectId);
  const rows = await ctx.db.all('SELECT faq_id, language, status, source_hash FROM faq_translations WHERE project_id = ?', ctx.projectId);
  const out: Record<string, Record<string, 'missing' | 'draft' | 'approved' | 'outdated'>> = {};
  for (const s of sources) {
    const hash = faqHash(String(s.question), String(s.answer));
    out[s.id as string] = Object.fromEntries(langs.map((l) => {
      const t = rows.find((r) => r.faq_id === s.id && r.language === l);
      return [l, !t ? 'missing' : t.source_hash !== hash ? 'outdated' : (t.status as 'draft' | 'approved')];
    }));
  }
  return { languages: langs, entries: out };
}

function fields(input: { question?: unknown; answer?: unknown }) {
  const question = typeof input.question === 'string' ? input.question.trim().slice(0, 500) : '';
  const answer = typeof input.answer === 'string' ? input.answer.trim().slice(0, 10_000) : '';
  if (question.length < 3 || !answer) throw badRequest('Übersetzte Frage (mind. 3 Zeichen) und Antwort sind Pflicht.');
  return { question, answer };
}

async function upsert(ctx: Ctx, source: Row, lang: string, text: { question: string; answer: string }, mode: 'manual' | 'machine', issues: TranslationIssue[], user: User) {
  const hash = faqHash(String(source.question), String(source.answer));
  await ctx.db.run(
    `INSERT INTO faq_translations (faq_id, project_id, language, question, answer, status, mode, source_hash, issues, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?)
     ON CONFLICT (faq_id, language) DO UPDATE SET question = excluded.question, answer = excluded.answer, status = 'draft', mode = excluded.mode,
       source_hash = excluded.source_hash, issues = excluded.issues, updated_by = excluded.updated_by, updated_at = excluded.updated_at, approved_by = NULL, approved_at = NULL`,
    source.id, ctx.projectId, lang, text.question, text.answer, mode, hash, json(issues), user.id, now(),
  );
}

/** Übersetzung speichern (Bearbeitungsrecht): immer als Entwurf – jede Änderung braucht eine neue Freigabe */
export async function saveFaqTranslation(ctx: Ctx, faqId: string, lang: string, input: { question?: unknown; answer?: unknown }, user: User) {
  const source = await sourceOf(ctx, faqId);
  await targetLanguage(ctx, lang);
  const text = fields(input);
  const opts = { language: lang, terms: await fixedTranslations(ctx) };
  const issues = [...new Set([...checkTranslation(String(source.question), text.question, null, opts), ...checkTranslation(String(source.answer), text.answer, null, opts)])];
  await ctx.db.tx(async () => {
    await upsert(ctx, source, lang, text, 'manual', issues, user);
    await audit(ctx, user.id, 'faq.translation_saved', 'faq', faqId, { language: lang });
  });
  return dto(source, await ctx.db.get('SELECT * FROM faq_translations WHERE faq_id = ? AND language = ?', faqId, lang), lang);
}

/** KI-Vorschlag (Bearbeitungsrecht): Frage und Antwort satzweise übersetzt, als Entwurf gespeichert und geprüft */
export async function machineFaqTranslation(ctx: Ctx, faqId: string, lang: string, user: User) {
  const provider = ctx.llm;
  if (!provider) throw new Problem(503, 'Service Unavailable', 'KI-Dienst ist nicht eingerichtet (LLM_PROVIDER).');
  const source = await sourceOf(ctx, faqId);
  await targetLanguage(ctx, lang);
  await machineTranslate(ctx, source, lang, user.id);
  return dto(source, await ctx.db.get('SELECT * FROM faq_translations WHERE faq_id = ? AND language = ?', faqId, lang), lang);
}

/** personenbezogene Daten im Eintrag – mit der Namensliste der Einstellungen */
const hasPrivacy = (source: Row, names: string[]) => detectPrivacy(`${source.question}\n${source.answer}`, { names }).length > 0;

/** Übersetzt einen Eintrag per KI und speichert ihn als Entwurf; liefert die Prüfbefunde (für Einzel- und Stapelübersetzung) */
async function machineTranslate(ctx: Ctx, source: Row, lang: string, userId: string, batchId?: string) {
  const provider = ctx.llm!;
  const q = String(source.question);
  const a = String(source.answer);
  // keine personenbezogenen Daten an externe Dienste (ADR-013)
  if (provider.external && hasPrivacy(source, await privacyNames(ctx.db))) throw badRequest('Der Eintrag enthält personenbezogene Daten und wird nicht an den externen KI-Dienst gesendet.');
  const fixed = await fixedTranslations(ctx);
  const terms = fixed.map((x) => ({ preferred: x.preferred, fixed: x.translations[lang] ?? x.translations[lang.split('-')[0]] ?? null }));
  const usage = { inputTokens: 0, outputTokens: 0 };
  const run = async (text: string, kind: string) => {
    const res = await provider.complete(buildTranslatePrompt({ language: lang, kind, sentences: splitSentences(text, kind), terms }));
    addUsage(usage, res.usage);
    const out = parseTranslateResponse(res.text);
    const joined = out.map((s) => s.text).filter(Boolean).join(/^\s*(\d+\.|[-*])\s+/m.test(text) ? '\n' : ' ');
    return { text: joined, issues: checkTranslation(text, joined, out, { language: lang, terms: fixed }) };
  };
  let tq: Awaited<ReturnType<typeof run>>;
  let ta: Awaited<ReturnType<typeof run>>;
  try {
    tq = await run(q, 'paragraph');
    ta = await run(a, /^\s*(\d+\.|[-*])\s+/m.test(a) ? 'list' : 'paragraph');
  } catch (e) {
    throw new Problem(502, 'Bad Gateway', `KI-Übersetzung fehlgeschlagen: ${(e as Error).message}`);
  }
  if (!tq.text || !ta.text) throw new Problem(502, 'Bad Gateway', 'Die KI hat keine Übersetzung geliefert.');
  const issues = [...new Set([...tq.issues, ...ta.issues])];
  await ctx.db.tx(async () => {
    await upsert(ctx, source, lang, { question: tq.text.slice(0, 500), answer: ta.text.slice(0, 10_000) }, 'machine', issues, { id: userId } as User);
    await audit(ctx, userId, 'faq.translation_machine', 'faq', source.id as string, { language: lang, provider: provider.id, model: provider.model, ...usage, ...(batchId ? { batchId } : {}) });
  });
  return { issues, usage };
}

// ---------------------------------------------------------------------------------------------------------------------
// Stapelübersetzung (ADR-124): alle fehlenden und veralteten FAQ einer Sprache in einem Hintergrundauftrag als KI-Entwurf.
// Aktuelle Entwürfe und Freigaben bleiben unberührt; jede Übersetzung braucht danach die übliche Freigabe (Vier-Augen-Prinzip).

const isUniqueViolation = (e: any) => e?.code === '23505' || /UNIQUE constraint failed/i.test(String(e?.message));

function batchDto(b: Row) {
  return {
    id: b.id as string, language: b.language as string, languageName: LANGUAGES[b.language as string] ?? String(b.language), status: b.status as string,
    total: Number(b.total), done: Number(b.done), translated: Number(b.translated), flagged: Number(b.flagged), skipped: Number(b.skipped), failed: Number(b.failed),
    error: (b.error as string | null) ?? null, cancelRequested: !!b.cancel_requested, createdBy: b.created_by as string, createdAt: b.created_at as string, finishedAt: (b.finished_at as string | null) ?? null,
    estimate: parseJson<Record<string, unknown> | null>(b.estimate, null), usage: actualUsage(Number(b.input_tokens ?? 0), Number(b.output_tokens ?? 0)),
  };
}

async function batchRow(ctx: Ctx, id: string) {
  const b = await ctx.db.get('SELECT * FROM faq_translation_batches WHERE id = ? AND project_id = ?', id, ctx.projectId);
  if (!b) throw notFound(`FAQ-Übersetzungsauftrag ${id}`);
  return b;
}

/** Deutsche Einträge, deren Übersetzung in `lang` fehlt oder veraltet ist (Reihenfolge wie in der Pflege) */
async function pendingSources(ctx: Ctx, lang: string) {
  const sources = await ctx.db.all("SELECT * FROM faq_entries WHERE project_id = ? AND language = 'de' ORDER BY position, created_at", ctx.projectId);
  const rows = new Map((await ctx.db.all('SELECT faq_id, source_hash FROM faq_translations WHERE project_id = ? AND language = ?', ctx.projectId, lang)).map((r) => [r.faq_id as string, r.source_hash as string]));
  return sources.filter((s) => {
    const h = rows.get(s.id as string);
    return h === undefined || h !== faqHash(String(s.question), String(s.answer));
  });
}

/** Vorschau für die Schaltfläche: wie viele Einträge ein Auftrag übersetzen würde (und wie viele wegen Datenschutz ausfallen) */
export async function faqBatchPreview(ctx: Ctx, lang: string) {
  await targetLanguage(ctx, lang);
  const pending = await pendingSources(ctx, lang);
  const names = await privacyNames(ctx.db);
  const excluded = ctx.llm?.external ? pending.filter((s) => hasPrivacy(s, names)) : [];
  const eligible = pending.filter((s) => !excluded.includes(s));
  // Aufwand (ADR-133): je Eintrag zwei KI-Aufrufe (Frage, Antwort)
  const characters = eligible.reduce((n, s) => n + String(s.question).length + String(s.answer).length, 0);
  return { language: lang, pending: pending.length, privacy: excluded.length, eligible: eligible.length, estimate: estimateLlm(eligible.length * 2, characters) };
}

export async function startFaqBatch(ctx: Ctx, input: { language?: unknown }, user: User) {
  if (!ctx.llm) throw new Problem(503, 'Service Unavailable', 'KI-Dienst ist nicht eingerichtet (LLM_PROVIDER).');
  if (typeof input.language !== 'string') throw badRequest('language ist Pflicht.');
  const lang = await targetLanguage(ctx, input.language);
  const running = await ctx.db.get("SELECT id FROM faq_translation_batches WHERE project_id = ? AND language = ? AND status IN ('queued','processing')", ctx.projectId, lang);
  if (running) throw conflict('Für diese Sprache läuft bereits eine Stapelübersetzung.', { batchId: running.id });
  const names = await privacyNames(ctx.db);
  const pending = (await pendingSources(ctx, lang)).filter((s) => !(ctx.llm!.external && hasPrivacy(s, names)));
  if (!pending.length) throw new Problem(422, 'Unprocessable Content', 'Keine fehlenden oder veralteten Übersetzungen in dieser Sprache.');
  const estimate = estimateLlm(pending.length * 2, pending.reduce((n, s) => n + String(s.question).length + String(s.answer).length, 0));
  const id = newId('fqb');
  try {
    await ctx.db.tx(async () => {
      await ctx.db.run(
        "INSERT INTO faq_translation_batches (id, project_id, language, status, total, faq_ids, estimate, created_by, created_at) VALUES (?, ?, ?, 'queued', ?, ?, ?, ?, ?)",
        id, ctx.projectId, lang, pending.length, json(pending.map((s) => s.id)), json(estimate), user.id, now(),
      );
      await ctx.jobs.enqueue('faq-translate-batch', { batchId: id });
      await audit(ctx, user.id, 'faq.translation_batch_started', 'project', ctx.projectId, { batchId: id, language: lang, entries: pending.length, provider: ctx.llm!.id, model: ctx.llm!.model });
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw conflict('Für diese Sprache läuft bereits eine Stapelübersetzung.');
    throw e;
  }
  ctx.jobs.wake();
  return batchDto(await batchRow(ctx, id));
}

/**
 * Job-Handler. Fortsetzbar nach einem Neustart: bearbeitet die beim Start ausgewählten Einträge ab Position `done`;
 * ein inzwischen aktueller oder gelöschter Eintrag zählt als übersprungen.
 */
export async function runFaqBatch(ctx: Ctx, batchId: string) {
  const { db } = ctx;
  const b = await batchRow(ctx, batchId);
  if (!['queued', 'processing'].includes(b.status as string)) return;
  await db.run("UPDATE faq_translation_batches SET status = 'processing' WHERE id = ?", batchId);
  const ids = parseJson<string[]>(b.faq_ids, []).slice(Number(b.done));
  const lang = b.language as string;
  const names = await privacyNames(ctx.db);
  let aborted: string | null = null;
  for (const faqId of ids) {
    if ((await db.get('SELECT cancel_requested FROM faq_translation_batches WHERE id = ?', batchId))?.cancel_requested) {
      aborted = 'cancelled';
      break;
    }
    if (!ctx.llm) {
      aborted = 'KI-Dienst ist nicht mehr eingerichtet.';
      break;
    }
    const source = await db.get("SELECT * FROM faq_entries WHERE id = ? AND project_id = ? AND language = 'de'", faqId, ctx.projectId);
    const t = source && await db.get('SELECT source_hash FROM faq_translations WHERE faq_id = ? AND language = ?', faqId, lang);
    let field: 'translated' | 'flagged' | 'skipped' | 'failed';
    if (!source || (t && t.source_hash === faqHash(String(source.question), String(source.answer))) || (ctx.llm.external && hasPrivacy(source, names))) field = 'skipped';
    else {
      try {
        const r = await machineTranslate(ctx, source, lang, b.created_by as string, batchId);
        await db.run('UPDATE faq_translation_batches SET input_tokens = input_tokens + ?, output_tokens = output_tokens + ? WHERE id = ?', r.usage.inputTokens, r.usage.outputTokens, batchId);
        field = r.issues.length ? 'flagged' : 'translated';
      } catch {
        field = 'failed';
      }
    }
    await db.run(`UPDATE faq_translation_batches SET done = done + 1, ${field} = ${field} + 1 WHERE id = ?`, batchId);
  }
  const status = aborted === 'cancelled' ? 'cancelled' : aborted ? 'failed' : 'completed';
  await db.run('UPDATE faq_translation_batches SET status = ?, error = ?, finished_at = ? WHERE id = ?', status, aborted && aborted !== 'cancelled' ? aborted : null, now(), batchId);
  const final = batchDto(await batchRow(ctx, batchId));
  await audit(ctx, final.createdBy, `faq.translation_batch_${status}`, 'project', ctx.projectId, { batchId, language: lang, translated: final.translated, flagged: final.flagged, skipped: final.skipped, failed: final.failed });
  // Ergebnis als Hinweis an die auftraggebende Person – mit Link in die Übersetzungs-Übersicht der Stammdaten
  const parts = [`${final.translated} übersetzt`];
  if (final.flagged) parts.push(`${final.flagged} mit Prüfbefund`);
  if (final.failed) parts.push(`${final.failed} fehlgeschlagen`);
  if (final.skipped) parts.push(`${final.skipped} übersprungen`);
  const head = status === 'completed' ? 'abgeschlossen' : status === 'cancelled' ? 'abgebrochen' : 'fehlgeschlagen';
  await projectNotice(ctx, final.createdBy, `KI-Übersetzung der häufigen Fragen (${final.languageName}) ${head}: ${parts.join(', ')}. Die Entwürfe warten auf Prüfung und Freigabe.`, 'faq_batch', `/stammdaten/faq?sprache=${lang}`);
}

export async function failFaqBatch(ctx: Ctx, batchId: string, error: string) {
  const res = await ctx.db.run("UPDATE faq_translation_batches SET status = 'failed', error = ?, finished_at = ? WHERE id = ? AND status IN ('queued','processing')", error.slice(0, 500), now(), batchId);
  // wie bei Abschluss und Abbruch: die auftraggebende Person erfährt es
  if (!res.changes) return;
  const b = batchDto(await batchRow(ctx, batchId));
  await projectNotice(ctx, b.createdBy, `KI-Übersetzung der häufigen Fragen (${b.languageName}) fehlgeschlagen: ${b.error}. ${b.done} von ${b.total} Einträgen bearbeitet.`, 'faq_batch', `/stammdaten/faq?sprache=${b.language}`);
}

/** Letzte Aufträge des Projekts (optional je Sprache) */
export async function listFaqBatches(ctx: Ctx, lang?: string) {
  const rows = lang
    ? await ctx.db.all('SELECT * FROM faq_translation_batches WHERE project_id = ? AND language = ? ORDER BY created_at DESC LIMIT 10', ctx.projectId, lang)
    : await ctx.db.all('SELECT * FROM faq_translation_batches WHERE project_id = ? ORDER BY created_at DESC LIMIT 10', ctx.projectId);
  return rows.map(batchDto);
}

export async function getFaqBatch(ctx: Ctx, id: string) {
  return batchDto(await batchRow(ctx, id));
}

export async function cancelFaqBatch(ctx: Ctx, id: string, user: User) {
  const b = await batchRow(ctx, id);
  if (!['queued', 'processing'].includes(b.status as string)) throw conflict(`Auftrag ist bereits ${b.status}.`);
  await ctx.db.run('UPDATE faq_translation_batches SET cancel_requested = 1 WHERE id = ?', id);
  await audit(ctx, user.id, 'faq.translation_batch_cancel_requested', 'project', ctx.projectId, { batchId: id });
  return batchDto(await batchRow(ctx, id));
}

/** Freigeben (Freigaberecht): nur ein aktueller Entwurf – eine veraltete Übersetzung muss erst überarbeitet werden */
export async function approveFaqTranslation(ctx: Ctx, faqId: string, lang: string, user: User) {
  const source = await sourceOf(ctx, faqId);
  const t = await ctx.db.get('SELECT * FROM faq_translations WHERE faq_id = ? AND language = ?', faqId, lang);
  if (!t) throw notFound(`Übersetzung ${lang} zu FAQ ${faqId}`);
  if (t.status === 'approved') throw conflict('Die Übersetzung ist bereits freigegeben.');
  if (t.source_hash !== faqHash(String(source.question), String(source.answer))) throw conflict('Die deutsche Frage wurde seit der Übersetzung geändert – bitte zuerst die Übersetzung überarbeiten.');
  // wie bei Kapitelübersetzungen: nur ohne offene Prüfbefunde (geänderte Zahlen, Struktur, nicht abgedeckte Sätze …)
  const issues = parseJson<TranslationIssue[]>(t.issues, []);
  if (issues.length) throw conflict(`Freigabe nicht möglich: ${issues.map((i) => TRANSLATION_ISSUE_LABELS[i] ?? i).join('; ')}. Bitte die Übersetzung korrigieren.`, { issues });
  // Vier-Augen-Prinzip: wer den Entwurf zuletzt bearbeitet (oder als KI-Vorschlag angelegt) hat, gibt ihn nicht frei
  if (t.updated_by === user.id) throw conflict('Vier-Augen-Prinzip: Die Übersetzung muss von einer anderen Person freigegeben werden, als sie zuletzt bearbeitet hat.');
  await ctx.db.tx(async () => {
    const res = await ctx.db.run("UPDATE faq_translations SET status = 'approved', approved_by = ?, approved_at = ? WHERE faq_id = ? AND language = ? AND status = 'draft' AND updated_at = ?",
      user.id, now(), faqId, lang, t.updated_at);
    if (!res.changes) throw conflict('Die Übersetzung wurde zwischenzeitlich geändert.');
    await audit(ctx, user.id, 'faq.translation_approved', 'faq', faqId, { language: lang });
  });
  return dto(source, await ctx.db.get('SELECT * FROM faq_translations WHERE faq_id = ? AND language = ?', faqId, lang), lang);
}

/**
 * Sammelfreigabe (ADR-130): aktuelle Entwürfe einer Sprache zum Prüfen nebeneinander – mit Grund, falls eine Freigabe durch
 * diese Person nicht möglich ist (Prüfbefund oder eigene letzte Bearbeitung, Vier-Augen-Prinzip).
 */
export async function approvableFaqTranslations(ctx: Ctx, lang: string, user: User) {
  await targetLanguage(ctx, lang);
  const rows = await ctx.db.all(
    `SELECT t.*, f.question AS source_question, f.answer AS source_answer FROM faq_translations t JOIN faq_entries f ON f.id = t.faq_id
     WHERE t.project_id = ? AND t.language = ? AND t.status = 'draft' AND f.language = 'de' ORDER BY f.position, f.created_at`, ctx.projectId, lang,
  );
  return rows
    .filter((t) => t.source_hash === faqHash(String(t.source_question), String(t.source_answer)))
    .map((t) => {
      const issues = parseJson<TranslationIssue[]>(t.issues, []);
      return {
        faqId: t.faq_id as string, sourceQuestion: String(t.source_question), sourceAnswer: String(t.source_answer), question: String(t.question), answer: String(t.answer),
        mode: t.mode as string, issues, updatedBy: t.updated_by as string, updatedAt: t.updated_at as string,
        blocked: issues.length ? 'issues' as const : t.updated_by === user.id ? 'own_edit' as const : null,
      };
    });
}

/** Mehrere Entwürfe einer Sprache freigeben – jeder einzeln mit allen Regeln der Einzelfreigabe; Fehler werden gesammelt */
export async function approveFaqTranslations(ctx: Ctx, input: { language?: unknown; faqIds?: unknown }, user: User) {
  if (typeof input.language !== 'string') throw badRequest('language ist Pflicht.');
  const lang = await targetLanguage(ctx, input.language);
  if (!Array.isArray(input.faqIds) || !input.faqIds.length || input.faqIds.length > 200 || input.faqIds.some((x) => typeof x !== 'string')) {
    throw badRequest('faqIds muss eine Liste von 1 bis 200 FAQ-IDs sein.');
  }
  const approved: string[] = [];
  const skipped: { faqId: string; detail: string }[] = [];
  for (const faqId of [...new Set(input.faqIds as string[])]) {
    try {
      await approveFaqTranslation(ctx, faqId, lang, user);
      approved.push(faqId);
    } catch (e) {
      if (!(e instanceof Problem)) throw e;
      skipped.push({ faqId, detail: e.message });
    }
  }
  if (approved.length) await audit(ctx, user.id, 'faq.translations_bulk_approved', 'project', ctx.projectId, { language: lang, approved: approved.length, skipped: skipped.length });
  return { language: lang, approved, skipped };
}

export async function deleteFaqTranslation(ctx: Ctx, faqId: string, lang: string, user: User) {
  await sourceOf(ctx, faqId);
  const res = await ctx.db.run('DELETE FROM faq_translations WHERE faq_id = ? AND language = ?', faqId, lang);
  if (!res.changes) throw notFound(`Übersetzung ${lang} zu FAQ ${faqId}`);
  await audit(ctx, user.id, 'faq.translation_deleted', 'faq', faqId, { language: lang });
}

export interface ReaderFaq {
  id: string; question: string; answer: string; language: string; translated: boolean;
  /** Zielgruppe wie im Eintrag (leer oder „all“ = alle) – die Online-Hilfe filtert danach wie die Kapitel */
  roles: string[]; divisions: string[];
  /** deutsche Quelle (bei deutschen und übersetzten Einträgen) – für sprachunabhängige Ähnlichkeit */
  source: { question: string; answer: string } | null;
}

/**
 * Veröffentlichte FAQ für Leser in einer Sprache: deutsche Einträge in der freigegebenen, aktuellen Übersetzung (sonst deutsch,
 * `translated: false`), dazu direkt in dieser Sprache verfasste Einträge – in der gepflegten Reihenfolge.
 */
export async function readerFaqEntries(ctx: Ctx, lang: string): Promise<ReaderFaq[]> {
  const rows = await ctx.db.all("SELECT id, question, answer, language, roles, divisions FROM faq_entries WHERE project_id = ? AND status = 'published' AND language IN ('de', ?) ORDER BY position, created_at", ctx.projectId, lang);
  const src = (r: Row) => ({ question: String(r.question), answer: String(r.answer) });
  const scope = (r: Row) => ({ roles: parseJson<string[]>(r.roles, []), divisions: parseJson<string[]>(r.divisions, []) });
  if (lang === 'de') return rows.map((r) => ({ id: r.id as string, ...src(r), ...scope(r), language: 'de', translated: true, source: src(r) }));
  const tr = await ctx.db.all("SELECT faq_id, question, answer, source_hash FROM faq_translations WHERE project_id = ? AND language = ? AND status = 'approved'", ctx.projectId, lang);
  const byId = new Map(tr.map((t) => [t.faq_id as string, t]));
  return rows.map((r) => {
    if (r.language === lang) return { id: r.id as string, ...src(r), ...scope(r), language: lang, translated: true, source: null };
    const t = byId.get(r.id as string);
    if (t && t.source_hash === faqHash(String(r.question), String(r.answer))) return { id: r.id as string, question: String(t.question), answer: String(t.answer), ...scope(r), language: lang, translated: true, source: src(r) };
    return { id: r.id as string, ...src(r), ...scope(r), language: 'de', translated: false, source: src(r) };
  });
}
