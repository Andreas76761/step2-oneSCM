// Kapitel als Stapel übersetzen (ADR-129): alle freigegebenen Kapitel ohne Übersetzung der aktuellen deutschen Freigabe in einer
// Sprache in einem Hintergrundauftrag anlegen und per KI vorübersetzen. Bestehende Übersetzungen bleiben unberührt; jede Übersetzung
// wird danach wie gewohnt geprüft und freigegeben.
import { audit, type Ctx, type User } from '../context.js';
import { json, newId, now, parseJson, type Row } from '../db.js';
import { LANGUAGES } from '../domain/translate.js';
import { badRequest, conflict, notFound, Problem } from '../problem.js';
import { projectNotice } from './collaboration.js';
import { actualUsage, estimateLlm } from './llmEstimate.js';
import { approveTranslation, createTranslation, listTranslations, projectLanguages, runMachineTranslation, TRANSLATABLE } from './translations.js';
import { reviewBlocker } from './translationWorkflow.js';

const isUniqueViolation = (e: any) => e?.code === '23505' || /UNIQUE constraint failed/i.test(String(e?.message));

function batchDto(b: Row) {
  return {
    id: b.id as string, language: b.language as string, languageName: LANGUAGES[b.language as string] ?? String(b.language), status: b.status as string,
    total: Number(b.total), done: Number(b.done), translated: Number(b.translated), flagged: Number(b.flagged), skipped: Number(b.skipped), failed: Number(b.failed),
    translationIds: parseJson<string[]>(b.translation_ids, []), error: (b.error as string | null) ?? null, cancelRequested: !!b.cancel_requested,
    // Schätzung beim Start und tatsächlicher Verbrauch laut Anbieter (ADR-136)
    estimate: parseJson<Record<string, unknown> | null>(b.estimate, null), usage: actualUsage(Number(b.input_tokens ?? 0), Number(b.output_tokens ?? 0)),
    createdBy: b.created_by as string, createdAt: b.created_at as string, finishedAt: (b.finished_at as string | null) ?? null,
  };
}

async function batchRow(ctx: Ctx, id: string) {
  const b = await ctx.db.get('SELECT * FROM chapter_translation_batches WHERE id = ? AND project_id = ?', id, ctx.projectId);
  if (!b) throw notFound(`Übersetzungsauftrag ${id}`);
  return b;
}

async function targetLanguage(ctx: Ctx, lang: unknown) {
  if (typeof lang !== 'string' || !lang) throw badRequest('language ist Pflicht.');
  if (!(await projectLanguages(ctx)).includes(lang)) throw badRequest(`Sprache „${lang}“ ist keine Zielsprache des Projekts.`);
  return lang;
}

/** Freigegebene Kapitel, deren aktuelle Freigabe in `lang` noch keine Übersetzung hat (fehlend oder nur veraltet übersetzt) */
async function pendingChapters(ctx: Ctx, lang: string) {
  return ctx.db.all(
    `SELECT c.id, c.title, v.id AS version_id,
       (SELECT COUNT(*) FROM translations o WHERE o.chapter_id = c.id AND o.language = ? AND o.status = 'approved') AS approved_before
     FROM chapters c JOIN generated_chapter_versions v ON v.chapter_id = c.id AND v.status = 'approved'
     WHERE c.project_id = ? AND NOT EXISTS (SELECT 1 FROM translations t WHERE t.chapter_version_id = v.id AND t.language = ?)
     ORDER BY c.title`,
    lang, ctx.projectId, lang,
  );
}

/** Vorschau: wie viele Kapitel ein Auftrag übersetzen würde – fehlend bzw. mit veralteter Übersetzung */
export async function chapterBatchPreview(ctx: Ctx, lang: unknown) {
  const language = await targetLanguage(ctx, lang);
  const rows = await pendingChapters(ctx, language);
  const outdated = rows.filter((r) => Number(r.approved_before) > 0).length;
  // Aufwand (ADR-133): übersetzbare Absätze der aktuellen Freigaben plus je Kapitel der Titel
  let blocks = 0;
  let characters = rows.reduce((n, r) => n + String(r.title).length, 0);
  if (rows.length) {
    const ids = rows.map((r) => r.version_id as string);
    const s = await ctx.db.get(
      `SELECT COUNT(*) AS n, SUM(LENGTH(text)) AS chars FROM content_blocks WHERE chapter_version_id IN (${ids.map(() => '?').join(',')})
         AND deleted_at IS NULL AND section_code <> 'status' AND kind IN (${TRANSLATABLE.map(() => '?').join(',')})`,
      ...ids, ...TRANSLATABLE,
    );
    blocks = Number(s?.n ?? 0);
    characters += Number(s?.chars ?? 0);
  }
  return {
    language, pending: rows.length, missing: rows.length - outdated, outdated, blocks,
    estimate: estimateLlm(blocks + rows.length, characters),
    chapters: rows.map((r) => ({ chapterId: r.id as string, title: String(r.title), outdated: Number(r.approved_before) > 0 })),
  };
}

export async function startChapterBatch(ctx: Ctx, input: { language?: unknown }, user: User) {
  if (!ctx.llm) throw new Problem(503, 'Service Unavailable', 'KI-Dienst ist nicht eingerichtet (LLM_PROVIDER).');
  const language = await targetLanguage(ctx, input.language);
  const running = await ctx.db.get("SELECT id FROM chapter_translation_batches WHERE project_id = ? AND language = ? AND status IN ('queued','processing')", ctx.projectId, language);
  if (running) throw conflict('Für diese Sprache läuft bereits eine Stapelübersetzung.', { batchId: running.id });
  const pending = await pendingChapters(ctx, language);
  if (!pending.length) throw new Problem(422, 'Unprocessable Content', 'Alle freigegebenen Kapitel haben in dieser Sprache bereits eine Übersetzung der aktuellen Fassung.');
  const { estimate } = await chapterBatchPreview(ctx, language);
  const id = newId('ctb');
  try {
    await ctx.db.tx(async () => {
      await ctx.db.run(
        "INSERT INTO chapter_translation_batches (id, project_id, language, status, total, chapter_ids, estimate, created_by, created_at) VALUES (?, ?, ?, 'queued', ?, ?, ?, ?, ?)",
        id, ctx.projectId, language, pending.length, json(pending.map((r) => r.id)), json(estimate), user.id, now(),
      );
      await ctx.jobs.enqueue('chapter-translate-batch', { batchId: id });
      await audit(ctx, user.id, 'translation.batch_started', 'project', ctx.projectId, { batchId: id, language, chapters: pending.length, provider: ctx.llm!.id, model: ctx.llm!.model });
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw conflict('Für diese Sprache läuft bereits eine Stapelübersetzung.');
    throw e;
  }
  ctx.jobs.wake();
  return batchDto(await batchRow(ctx, id));
}

/**
 * Job-Handler, fortsetzbar ab Position `done`: je Kapitel Übersetzung der aktuellen Freigabe anlegen und vorübersetzen.
 * Ein inzwischen übersetztes oder nicht mehr freigegebenes Kapitel zählt als übersprungen.
 */
export async function runChapterBatch(ctx: Ctx, batchId: string) {
  const { db } = ctx;
  const b = await batchRow(ctx, batchId);
  if (!['queued', 'processing'].includes(b.status as string)) return;
  await db.run("UPDATE chapter_translation_batches SET status = 'processing' WHERE id = ?", batchId);
  const lang = b.language as string;
  const actor = b.created_by as string;
  let aborted: string | null = null;
  for (const chapterId of parseJson<string[]>(b.chapter_ids, []).slice(Number(b.done))) {
    if ((await db.get('SELECT cancel_requested FROM chapter_translation_batches WHERE id = ?', batchId))?.cancel_requested) {
      aborted = 'cancelled';
      break;
    }
    if (!ctx.llm) {
      aborted = 'KI-Dienst ist nicht mehr eingerichtet.';
      break;
    }
    let field: 'translated' | 'flagged' | 'skipped' | 'failed';
    let translationId: string | null = null;
    try {
      // Fortsetzung nach einem Abbruch des Workers: eine von diesem Auftrag bereits angelegte Übersetzung weiterführen
      // (nur ihre noch offenen Absätze), statt sie als „schon vorhanden“ zu überspringen
      const owned = parseJson<string[]>((await db.get('SELECT translation_ids FROM chapter_translation_batches WHERE id = ?', batchId))?.translation_ids, []);
      const resumed = owned.length
        ? await db.get(`SELECT id FROM translations WHERE chapter_id = ? AND language = ? AND status = 'draft' AND id IN (${owned.map(() => '?').join(',')})`, chapterId, lang, ...owned)
        : undefined;
      const tid = resumed ? (resumed.id as string) : (await createTranslation(ctx, { chapterId, language: lang }, actor)).id;
      translationId = tid;
      // Zugehörigkeit sofort festhalten – vor dem Übersetzen –, damit ein Neustart sie wiederfindet
      if (!resumed) await db.run('UPDATE chapter_translation_batches SET translation_ids = ? WHERE id = ?', json([...owned, tid]), batchId);
      // direkt im Auftrag (kein weiterer Job je Kapitel): offene Absätze und Titel vorübersetzen
      await db.run("UPDATE translations SET job_status = 'queued', job_error = NULL WHERE id = ?", tid);
      const used = await runMachineTranslation(ctx, tid, actor);
      await db.run('UPDATE chapter_translation_batches SET input_tokens = input_tokens + ?, output_tokens = output_tokens + ? WHERE id = ?', used.inputTokens, used.outputTokens, batchId);
      const s = await db.get<{ total: number; done: number; flagged: number }>(
        "SELECT COUNT(*) AS total, SUM(CASE WHEN text IS NOT NULL THEN 1 ELSE 0 END) AS done, SUM(CASE WHEN issues <> '[]' THEN 1 ELSE 0 END) AS flagged FROM translation_blocks WHERE translation_id = ?", tid,
      );
      field = Number(s?.flagged ?? 0) || Number(s?.done ?? 0) < Number(s?.total ?? 0) ? 'flagged' : 'translated';
    } catch (e) {
      // 404/409/422 beim Anlegen: Kapitel inzwischen anderweitig übersetzt, gelöscht oder ohne Freigabe
      field = !translationId && e instanceof Problem && [404, 409, 422].includes(e.status) ? 'skipped' : 'failed';
      if (translationId) await db.run("UPDATE translations SET job_status = 'failed', job_error = ? WHERE id = ?", String((e as Error).message).slice(0, 500), translationId);
    }
    await db.run(`UPDATE chapter_translation_batches SET done = done + 1, ${field} = ${field} + 1 WHERE id = ?`, batchId);
  }
  const status = aborted === 'cancelled' ? 'cancelled' : aborted ? 'failed' : 'completed';
  await db.run('UPDATE chapter_translation_batches SET status = ?, error = ?, finished_at = ? WHERE id = ?', status, aborted && aborted !== 'cancelled' ? aborted : null, now(), batchId);
  const final = batchDto(await batchRow(ctx, batchId));
  await audit(ctx, actor, `translation.batch_${status}`, 'project', ctx.projectId, { batchId, language: lang, translated: final.translated, flagged: final.flagged, skipped: final.skipped, failed: final.failed, inputTokens: final.usage.inputTokens, outputTokens: final.usage.outputTokens });
  const parts = [`${final.translated} vollständig übersetzt`];
  if (final.flagged) parts.push(`${final.flagged} mit Prüfbefund oder offenen Absätzen`);
  if (final.failed) parts.push(`${final.failed} fehlgeschlagen`);
  if (final.skipped) parts.push(`${final.skipped} übersprungen`);
  const head = status === 'completed' ? 'abgeschlossen' : status === 'cancelled' ? 'abgebrochen' : 'fehlgeschlagen';
  await projectNotice(ctx, actor, `KI-Übersetzung der Kapitel (${final.languageName}) ${head}: ${parts.join(', ')}. Die Entwürfe warten auf Prüfung und Freigabe.`, 'translation_batch', `/uebersetzungen?sprache=${lang}`);
}

export async function failChapterBatch(ctx: Ctx, batchId: string, error: string) {
  await ctx.db.run("UPDATE chapter_translation_batches SET status = 'failed', error = ?, finished_at = ? WHERE id = ? AND status IN ('queued','processing')", error.slice(0, 500), now(), batchId);
  // eigene, mitten im Übersetzen stehengebliebene Entwürfe wieder startbar machen („KI-Übersetzung“ in der Oberfläche)
  const owned = parseJson<string[]>((await ctx.db.get('SELECT translation_ids FROM chapter_translation_batches WHERE id = ?', batchId))?.translation_ids, []);
  if (owned.length) {
    await ctx.db.run(
      `UPDATE translations SET job_status = 'failed', job_error = ? WHERE job_status IN ('queued','processing') AND id IN (${owned.map(() => '?').join(',')})`,
      'Stapelübersetzung abgebrochen – bitte die KI-Übersetzung erneut starten.', ...owned,
    );
  }
}

export async function listChapterBatches(ctx: Ctx, lang?: string) {
  const rows = lang
    ? await ctx.db.all('SELECT * FROM chapter_translation_batches WHERE project_id = ? AND language = ? ORDER BY created_at DESC LIMIT 10', ctx.projectId, lang)
    : await ctx.db.all('SELECT * FROM chapter_translation_batches WHERE project_id = ? ORDER BY created_at DESC LIMIT 10', ctx.projectId);
  return rows.map(batchDto);
}

export async function getChapterBatch(ctx: Ctx, id: string) {
  return batchDto(await batchRow(ctx, id));
}

export async function cancelChapterBatch(ctx: Ctx, id: string, user: User) {
  const b = await batchRow(ctx, id);
  if (!['queued', 'processing'].includes(b.status as string)) throw conflict(`Auftrag ist bereits ${b.status}.`);
  await ctx.db.run('UPDATE chapter_translation_batches SET cancel_requested = 1 WHERE id = ?', id);
  await audit(ctx, user.id, 'translation.batch_cancel_requested', 'project', ctx.projectId, { batchId: id });
  return batchDto(await batchRow(ctx, id));
}

// ---------------------------------------------------------------------------------------------------------------------
// Sammelfreigabe von Kapitelübersetzungen (ADR-131): vollständig übersetzte Entwürfe der aktuellen Fassung einer Sprache in
// einem Schritt freigeben. Jede Übersetzung durchläuft die Regeln der Einzelfreigabe; zusätzlich gilt das Vier-Augen-Prinzip –
// wer eine Übersetzung angelegt oder einen Absatz bearbeitet hat, gibt sie nicht im Stapel frei.

type Blocked = 'incomplete' | 'issues' | 'no_title' | 'review' | 'own_edit' | null;

/**
 * Personen, die an einer Übersetzung gearbeitet haben – aus dem unveränderlichen Audit-Protokoll (angelegt, KI-Lauf ausgelöst
 * oder abgeschlossen, Titel gesetzt, Absatz bearbeitet), nicht nur aus dem jeweils letzten Bearbeiter eines Absatzes: sonst
 * fiele eine frühere Bearbeitung heraus, sobald jemand anderes denselben Absatz später ändert.
 */
async function editorsOf(ctx: Ctx, translationId: string) {
  const t = await ctx.db.get('SELECT created_by FROM translations WHERE id = ?', translationId);
  const events = await ctx.db.all(
    `SELECT DISTINCT actor FROM audit_events WHERE entity_type = 'translation' AND entity_id = ?
       AND action IN ('translation.created', 'translation.block_edited', 'translation.title_set', 'translation.machine_requested', 'translation.machine_completed')`,
    translationId,
  );
  const blocks = await ctx.db.all('SELECT DISTINCT updated_by FROM translation_blocks WHERE translation_id = ? AND updated_by IS NOT NULL', translationId);
  return new Set([t?.created_by as string, ...events.map((r) => r.actor as string), ...blocks.map((r) => r.updated_by as string)].filter((x) => x && x !== 'system'));
}

/** Prüfliste je Sprache: aktuelle Entwürfe mit Stand und Grund, falls die angemeldete Person sie nicht im Stapel freigeben kann */
export async function approvableTranslations(ctx: Ctx, lang: unknown, user: User) {
  const language = await targetLanguage(ctx, lang);
  const list = (await listTranslations(ctx)).filter((t) => t.language === language && t.status === 'draft' && !t.outdated);
  const titles = new Map((await ctx.db.all('SELECT id, title FROM chapters WHERE project_id = ?', ctx.projectId)).map((c) => [c.id as string, String(c.title)]));
  const out = [];
  for (const t of list) {
    // Länderreview (ADR-101): ein offenes oder zurückgegebenes Review sperrt wie bei der Einzelfreigabe – schon in der Prüfliste
    const review = t.translated < t.blocks || t.flagged || !t.title ? null : await reviewBlocker(ctx, t.id);
    const blocked: Blocked = t.translated < t.blocks ? 'incomplete' : t.flagged ? 'issues' : !t.title ? 'no_title' : review ? 'review' : (await editorsOf(ctx, t.id)).has(user.id) ? 'own_edit' : null;
    out.push({ translationId: t.id, chapterId: t.chapterId, sourceTitle: titles.get(t.chapterId) ?? '', title: t.title, blocks: t.blocks, translated: t.translated, flagged: t.flagged, jobStatus: t.jobStatus, blocked, ...(review ? { blockedDetail: review } : {}) });
  }
  return out.sort((a, b) => a.sourceTitle.localeCompare(b.sourceTitle, 'de'));
}

/** Ausgewählte Übersetzungen einer Sprache freigeben – jede einzeln; nicht freigebbare werden mit Begründung zurückgemeldet */
export async function approveTranslations(ctx: Ctx, input: { language?: unknown; translationIds?: unknown; comment?: unknown }, user: User) {
  const language = await targetLanguage(ctx, input.language);
  const ids = input.translationIds;
  if (!Array.isArray(ids) || !ids.length || ids.length > 200 || ids.some((x) => typeof x !== 'string')) throw badRequest('translationIds muss eine Liste von 1 bis 200 Übersetzungs-IDs sein.');
  const comment = typeof input.comment === 'string' ? input.comment.trim() : '';
  if (!comment) throw badRequest('Die Freigabe benötigt einen Kommentar.');
  const approved: string[] = [];
  const skipped: { translationId: string; detail: string }[] = [];
  for (const id of [...new Set(ids as string[])]) {
    const t = await ctx.db.get('SELECT id, language FROM translations WHERE id = ? AND project_id = ?', id, ctx.projectId);
    if (!t) {
      skipped.push({ translationId: id, detail: `Übersetzung ${id} wurde nicht gefunden.` });
      continue;
    }
    if (t.language !== language) {
      skipped.push({ translationId: id, detail: 'Die Übersetzung gehört zu einer anderen Sprache.' });
      continue;
    }
    if ((await editorsOf(ctx, id)).has(user.id)) {
      skipped.push({ translationId: id, detail: 'Vier-Augen-Prinzip: Sie haben diese Übersetzung angelegt oder bearbeitet – die Freigabe übernimmt eine andere Person.' });
      continue;
    }
    try {
      await approveTranslation(ctx, id, { comment }, user.id);
      approved.push(id);
    } catch (e) {
      if (!(e instanceof Problem)) throw e;
      skipped.push({ translationId: id, detail: e.message });
    }
  }
  if (approved.length) await audit(ctx, user.id, 'translation.bulk_approved', 'project', ctx.projectId, { language, approved: approved.length, skipped: skipped.length, comment });
  return { language, approved, skipped };
}
