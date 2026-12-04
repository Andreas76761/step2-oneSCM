// Übersetzungswünsche (ADR-075): Leser fordern für ein Kapitel ohne (aktuelle) Übersetzung eine Übersetzung an; die Redaktion
// sieht die Wünsche gesammelt nach Termin und Anzahl und erhält beim ersten Wunsch je Kapitel und Sprache einen Hinweis im Kapitel.
import { audit, type Ctx, type User } from '../context.js';
import { now, parseJson } from '../db.js';
import { LANGUAGES } from '../domain/translate.js';
import { badRequest, notFound } from '../problem.js';
import { projectNotice, systemNotice } from './collaboration.js';

export type RequestState = 'missing' | 'outdated' | 'in_progress' | 'done';

/** Stand der Übersetzung eines Kapitels in einer Sprache, gemessen an der neuesten freigegebenen deutschen Fassung */
async function stateOf(ctx: Ctx, chapterId: string, language: string): Promise<RequestState> {
  const v = await ctx.db.get("SELECT id FROM generated_chapter_versions WHERE chapter_id = ? AND status = 'approved' ORDER BY version_no DESC LIMIT 1", chapterId);
  const rows = await ctx.db.all('SELECT chapter_version_id, status FROM translations WHERE project_id = ? AND chapter_id = ? AND language = ?', ctx.projectId, chapterId, language);
  const current = rows.filter((r) => r.chapter_version_id === v?.id);
  if (current.some((r) => r.status === 'approved')) return 'done';
  if (current.length) return 'in_progress';
  return rows.some((r) => r.status === 'approved') ? 'outdated' : 'missing';
}

/** Übersetzung wünschen (jede Person mit Lesezugriff); wiederholte Wünsche derselben Person zählen einmal */
/** Termin „benötigt bis“ (ADR-086): JJJJ-MM-TT, frühestens heute, höchstens zwei Jahre im Voraus; leer = keiner */
function neededByOf(v: unknown): string | null {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`)) || new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) !== v) {
    throw badRequest('neededBy muss ein Datum im Format JJJJ-MM-TT sein.');
  }
  const today = now().slice(0, 10);
  const max = new Date(Date.parse(`${today}T00:00:00Z`) + 2 * 366 * 86_400_000).toISOString().slice(0, 10);
  if (v < today) throw badRequest('Der Termin liegt in der Vergangenheit.');
  if (v > max) throw badRequest('Der Termin liegt mehr als zwei Jahre in der Zukunft.');
  return v;
}

const deDate = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;

export async function requestTranslation(ctx: Ctx, input: { chapterId?: unknown; language?: unknown; reason?: unknown; neededBy?: unknown }, user: User) {
  if (typeof input.chapterId !== 'string' || typeof input.language !== 'string') throw badRequest('chapterId und language sind Pflicht.');
  if (input.reason !== undefined && input.reason !== null && typeof input.reason !== 'string') throw badRequest('reason muss Text sein.');
  // Begründung (ADR-080): optional, kurz; leer zählt als keine
  const reason = typeof input.reason === 'string' ? input.reason.replace(/\s+/g, ' ').trim().slice(0, 300) || null : null;
  const neededBy = neededByOf(input.neededBy);
  const { chapterId, language } = input;
  const languages = parseJson<string[]>((await ctx.db.get('SELECT languages FROM projects WHERE id = ?', ctx.projectId))?.languages, []);
  if (!languages.includes(language)) throw badRequest(`Sprache „${language}“ ist keine Zielsprache des Projekts.`);
  const chapter = await ctx.db.get('SELECT id, title FROM chapters WHERE id = ? AND project_id = ?', chapterId, ctx.projectId);
  if (!chapter) throw notFound(`Kapitel ${chapterId}`);
  const state = await stateOf(ctx, chapterId, language);
  if (state === 'done') throw badRequest('Dieses Kapitel liegt bereits aktuell übersetzt vor.');
  let count = 0;
  await ctx.db.tx(async () => {
    const fresh = await ctx.db.run(
      'INSERT INTO translation_requests (project_id, chapter_id, language, user_id, created_at, reason, needed_by) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING',
      ctx.projectId, chapterId, language, user.id, now(), reason, neededBy,
    );
    // wiederholter Wunsch derselben Person: zählt nicht erneut, eine (neue) Begründung ergänzt bzw. ersetzt die bisherige
    if (!fresh.changes && reason) {
      await ctx.db.run('UPDATE translation_requests SET reason = ? WHERE project_id = ? AND chapter_id = ? AND language = ? AND user_id = ?', reason, ctx.projectId, chapterId, language, user.id);
      await audit(ctx, user.id, 'translation.request_reason', 'chapter', chapterId, { language });
    }
    // ebenso ein (neuer) Termin
    if (!fresh.changes && neededBy) {
      await ctx.db.run('UPDATE translation_requests SET needed_by = ? WHERE project_id = ? AND chapter_id = ? AND language = ? AND user_id = ?', neededBy, ctx.projectId, chapterId, language, user.id);
      await audit(ctx, user.id, 'translation.request_needed_by', 'chapter', chapterId, { language, neededBy });
    }
    count = Number((await ctx.db.get('SELECT COUNT(*) AS n FROM translation_requests WHERE project_id = ? AND chapter_id = ? AND language = ?', ctx.projectId, chapterId, language))?.n ?? 0);
    if (!fresh.changes) return;
    await audit(ctx, user.id, 'translation.requested', 'chapter', chapterId, { language, count, withReason: !!reason });
    // erster Wunsch: Hinweis im Kapitel an Autorin/Autor und Einreichende der neuesten Fassung (wie Leser-Rückmeldungen).
    // „Erster“ entscheidet das Einfügen der Hinweis-Zeile je Kapitel und Sprache – nicht die Zählung, die bei gleichzeitigen
    // Wünschen verschiedener Personen in beiden Transaktionen 1 ergeben kann
    const first = await ctx.db.run(
      'INSERT INTO translation_request_notices (project_id, chapter_id, language, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING',
      ctx.projectId, chapterId, language, now(),
    );
    if (first.changes) {
      const v = await ctx.db.get('SELECT generated_by, submitted_by FROM generated_chapter_versions WHERE chapter_id = ? ORDER BY version_no DESC LIMIT 1', chapterId);
      const to = [v?.generated_by, v?.submitted_by].filter((x): x is string => typeof x === 'string' && x !== 'system' && x !== user.id);
      const name = LANGUAGES[language] ?? language;
      const why = `${neededBy ? ` Benötigt bis ${deDate(neededBy)}.` : ''}${reason ? ` Begründung: „${reason}“` : ''}`;
      if (to.length) await systemNotice(ctx, chapterId, `Übersetzung gewünscht: „${chapter.title}“ auf ${name}${state === 'outdated' ? ' (vorhandene Übersetzung ist veraltet)' : ''} – angefordert aus der Leseransicht.${why}`, to, 'translation_request');
    }
  });
  const mine = await ctx.db.get('SELECT reason, needed_by FROM translation_requests WHERE project_id = ? AND chapter_id = ? AND language = ? AND user_id = ?', ctx.projectId, chapterId, language, user.id);
  return { chapterId, language, requested: true, count, state, reason: (mine?.reason as string | null) ?? null, neededBy: (mine?.needed_by as string | null) ?? null };
}

/** Eigene offene Wünsche (für die Leseransicht) */
export async function myTranslationRequests(ctx: Ctx, userId: string) {
  const rows = await ctx.db.all('SELECT chapter_id, language, reason, needed_by FROM translation_requests WHERE project_id = ? AND user_id = ?', ctx.projectId, userId);
  return rows.map((r) => ({ chapterId: r.chapter_id as string, language: r.language as string, reason: (r.reason as string | null) ?? null, neededBy: (r.needed_by as string | null) ?? null }));
}

/** Wünsche gesammelt je Kapitel und Sprache, meistgewünschte zuerst; erledigte (aktuell übersetzt) nur mit `all` */
export async function listTranslationRequests(ctx: Ctx, all = false) {
  const rows = await ctx.db.all(
    `SELECT r.chapter_id, r.language, c.title, COUNT(*) AS n, MIN(r.created_at) AS first_at, MAX(r.created_at) AS last_at, MIN(r.needed_by) AS needed_by
     FROM translation_requests r JOIN chapters c ON c.id = r.chapter_id WHERE r.project_id = ? GROUP BY r.chapter_id, r.language, c.title`, ctx.projectId,
  );
  // Begründungen ohne Namen (die Redaktion sieht, warum, nicht wer), neueste zuerst
  const reasons = await ctx.db.all('SELECT chapter_id, language, reason, created_at FROM translation_requests WHERE project_id = ? AND reason IS NOT NULL ORDER BY created_at DESC', ctx.projectId);
  const today = now().slice(0, 10);
  const out = [];
  for (const r of rows) {
    const state = await stateOf(ctx, r.chapter_id as string, r.language as string);
    if (state === 'done' && !all) continue;
    out.push({
      chapterId: r.chapter_id as string, title: String(r.title), language: r.language as string, languageName: LANGUAGES[r.language as string] ?? String(r.language),
      count: Number(r.n), firstRequestedAt: r.first_at as string, lastRequestedAt: r.last_at as string, state,
      // frühester Termin aller Wünsche; überfällig, solange nicht erledigt (ADR-086)
      neededBy: (r.needed_by as string | null) ?? null, overdue: !!r.needed_by && String(r.needed_by) < today && state !== 'done',
      reasons: reasons.filter((x) => x.chapter_id === r.chapter_id && x.language === r.language).map((x) => ({ text: String(x.reason), requestedAt: x.created_at as string })),
    });
  }
  // Wünsche mit Termin zuerst (frühester oben, überfällige damit ganz oben), danach meistgewünschte
  return out.sort((a, b) => (a.neededBy && b.neededBy ? a.neededBy.localeCompare(b.neededBy) : a.neededBy ? -1 : b.neededBy ? 1 : 0)
    || b.count - a.count || b.lastRequestedAt.localeCompare(a.lastRequestedAt));
}

/**
 * Nach der Freigabe einer Übersetzung: alle, die sie gewünscht haben, erhalten einen Hinweis mit Link in die Leseransicht.
 * Läuft in der Transaktion der Freigabe; die Wünsche bleiben für die Statistik erhalten (Stand „erledigt“).
 */
export async function notifyTranslationReady(ctx: Ctx, chapterId: string, language: string, title: string, actor: string) {
  const rows = await ctx.db.all('SELECT user_id FROM translation_requests WHERE project_id = ? AND chapter_id = ? AND language = ?', ctx.projectId, chapterId, language);
  const name = LANGUAGES[language] ?? language;
  for (const r of rows) {
    if (r.user_id === actor) continue;
    await projectNotice(ctx, r.user_id as string, `Ihre gewünschte Übersetzung ist da: „${title}“ auf ${name}.`, 'translation_ready', `/lesen/${chapterId}?lang=${language}`);
  }
  return rows.length;
}
