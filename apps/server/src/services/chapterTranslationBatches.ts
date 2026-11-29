// Kapitel als Stapel übersetzen (ADR-083): alle freigegebenen Kapitel ohne Übersetzung der aktuellen deutschen Freigabe in einer
// Sprache in einem Hintergrundauftrag anlegen und per KI vorübersetzen. Bestehende Übersetzungen bleiben unberührt; jede Übersetzung
// wird danach wie gewohnt geprüft und freigegeben.
import { audit, type Ctx, type User } from '../context.js';
import { json, newId, now, parseJson, type Row } from '../db.js';
import { LANGUAGES } from '../domain/translate.js';
import { badRequest, conflict, notFound, Problem } from '../problem.js';
import { projectNotice } from './collaboration.js';
import { createTranslation, projectLanguages, runMachineTranslation } from './translations.js';

const isUniqueViolation = (e: any) => e?.code === '23505' || /UNIQUE constraint failed/i.test(String(e?.message));

function batchDto(b: Row) {
  return {
    id: b.id as string, language: b.language as string, languageName: LANGUAGES[b.language as string] ?? String(b.language), status: b.status as string,
    total: Number(b.total), done: Number(b.done), translated: Number(b.translated), flagged: Number(b.flagged), skipped: Number(b.skipped), failed: Number(b.failed),
    translationIds: parseJson<string[]>(b.translation_ids, []), error: (b.error as string | null) ?? null, cancelRequested: !!b.cancel_requested,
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
  return { language, pending: rows.length, missing: rows.length - outdated, outdated, chapters: rows.map((r) => ({ chapterId: r.id as string, title: String(r.title), outdated: Number(r.approved_before) > 0 })) };
}

export async function startChapterBatch(ctx: Ctx, input: { language?: unknown }, user: User) {
  if (!ctx.llm) throw new Problem(503, 'Service Unavailable', 'KI-Dienst ist nicht eingerichtet (LLM_PROVIDER).');
  const language = await targetLanguage(ctx, input.language);
  const running = await ctx.db.get("SELECT id FROM chapter_translation_batches WHERE project_id = ? AND language = ? AND status IN ('queued','processing')", ctx.projectId, language);
  if (running) throw conflict('Für diese Sprache läuft bereits eine Stapelübersetzung.', { batchId: running.id });
  const pending = await pendingChapters(ctx, language);
  if (!pending.length) throw new Problem(422, 'Unprocessable Content', 'Alle freigegebenen Kapitel haben in dieser Sprache bereits eine Übersetzung der aktuellen Fassung.');
  const id = newId('ctb');
  try {
    await ctx.db.tx(async () => {
      await ctx.db.run(
        "INSERT INTO chapter_translation_batches (id, project_id, language, status, total, chapter_ids, created_by, created_at) VALUES (?, ?, ?, 'queued', ?, ?, ?, ?)",
        id, ctx.projectId, language, pending.length, json(pending.map((r) => r.id)), user.id, now(),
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
      await runMachineTranslation(ctx, tid, actor);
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
  await audit(ctx, actor, `translation.batch_${status}`, 'project', ctx.projectId, { batchId, language: lang, translated: final.translated, flagged: final.flagged, skipped: final.skipped, failed: final.failed });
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
