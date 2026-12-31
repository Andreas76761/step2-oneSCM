// Übersetzungswünsche (ADR-075): Leser fordern für ein Kapitel ohne (aktuelle) Übersetzung eine Übersetzung an; die Redaktion
// sieht die Wünsche gesammelt nach Termin und Anzahl und erhält beim ersten Wunsch je Kapitel und Sprache einen Hinweis im Kapitel.
import { audit, type Ctx, type User } from '../context.js';
import { now, parseJson } from '../db.js';
import { LANGUAGES } from '../domain/translate.js';
import { badRequest, notFound } from '../problem.js';
import { collaborators, projectNotice, systemNotice } from './collaboration.js';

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
/** Termin „benötigt bis“ (ADR-132): JJJJ-MM-TT, frühestens heute, höchstens zwei Jahre im Voraus; leer = keiner */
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
  // Begründung (ADR-125): optional, kurz; leer zählt als keine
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
    // ein früherer, schon erfüllter Wunsch derselben Person wird wieder offen
    const fresh = await ctx.db.run(
      `INSERT INTO translation_requests (project_id, chapter_id, language, user_id, created_at, reason, needed_by) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (project_id, chapter_id, language, user_id) DO UPDATE SET created_at = excluded.created_at, fulfilled_at = NULL, reason = COALESCE(excluded.reason, translation_requests.reason), needed_by = excluded.needed_by
       WHERE translation_requests.fulfilled_at IS NOT NULL`,
      ctx.projectId, chapterId, language, user.id, now(), reason, neededBy,
    );
    // wiederholter (noch offener) Wunsch derselben Person: zählt nicht erneut, eine (neue) Begründung ergänzt bzw. ersetzt die bisherige
    if (!fresh.changes && reason) {
      await ctx.db.run('UPDATE translation_requests SET reason = ? WHERE project_id = ? AND chapter_id = ? AND language = ? AND user_id = ?', reason, ctx.projectId, chapterId, language, user.id);
      await audit(ctx, user.id, 'translation.request_reason', 'chapter', chapterId, { language });
    }
    // ebenso ein (neuer) Termin
    if (!fresh.changes && neededBy) {
      await ctx.db.run('UPDATE translation_requests SET needed_by = ? WHERE project_id = ? AND chapter_id = ? AND language = ? AND user_id = ?', neededBy, ctx.projectId, chapterId, language, user.id);
      await audit(ctx, user.id, 'translation.request_needed_by', 'chapter', chapterId, { language, neededBy });
    }
    count = Number((await ctx.db.get('SELECT COUNT(*) AS n FROM translation_requests WHERE project_id = ? AND chapter_id = ? AND language = ? AND fulfilled_at IS NULL', ctx.projectId, chapterId, language))?.n ?? 0);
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
  const rows = await ctx.db.all('SELECT chapter_id, language, reason, needed_by FROM translation_requests WHERE project_id = ? AND user_id = ? AND fulfilled_at IS NULL', ctx.projectId, userId);
  return rows.map((r) => ({ chapterId: r.chapter_id as string, language: r.language as string, reason: (r.reason as string | null) ?? null, neededBy: (r.needed_by as string | null) ?? null }));
}

/** Filter der Wunschliste (ADR-135): Sprache und Termin (alle, nur mit Termin, nur überfällige) */
export interface RequestFilter { language?: string; due?: 'all' | 'dated' | 'overdue' }

/** Offene Wünsche gesammelt je Kapitel und Sprache, Termine und meistgewünschte zuerst; mit `all` auch erfüllte (für die Statistik) */
export async function listTranslationRequests(ctx: Ctx, all = false, filter: RequestFilter = {}) {
  if (filter.due && !['all', 'dated', 'overdue'].includes(filter.due)) throw badRequest('due muss all, dated oder overdue sein.');
  const rows = await ctx.db.all(
    `SELECT r.chapter_id, r.language, c.title, COUNT(*) AS n, MIN(r.created_at) AS first_at, MAX(r.created_at) AS last_at, MIN(r.needed_by) AS needed_by
     FROM translation_requests r JOIN chapters c ON c.id = r.chapter_id WHERE r.project_id = ?${all ? '' : ' AND r.fulfilled_at IS NULL'} GROUP BY r.chapter_id, r.language, c.title`, ctx.projectId,
  );
  // Begründungen ohne Namen (die Redaktion sieht, warum, nicht wer), neueste zuerst
  const reasons = new Map<string, { text: string; requestedAt: string }[]>();
  for (const x of await ctx.db.all(`SELECT chapter_id, language, reason, created_at FROM translation_requests WHERE project_id = ? AND reason IS NOT NULL${all ? '' : ' AND fulfilled_at IS NULL'} ORDER BY created_at DESC`, ctx.projectId)) {
    const k = `${x.chapter_id}|${x.language}`;
    const list = reasons.get(k);
    const item = { text: String(x.reason), requestedAt: x.created_at as string };
    if (list) list.push(item);
    else reasons.set(k, [item]);
  }
  const today = now().slice(0, 10);
  const out = [];
  for (const r of rows) {
    const state = await stateOf(ctx, r.chapter_id as string, r.language as string);
    if (state === 'done' && !all) continue;
    out.push({
      chapterId: r.chapter_id as string, title: String(r.title), language: r.language as string, languageName: LANGUAGES[r.language as string] ?? String(r.language),
      count: Number(r.n), firstRequestedAt: r.first_at as string, lastRequestedAt: r.last_at as string, state,
      // frühester Termin aller Wünsche; überfällig, solange nicht erledigt (ADR-132)
      neededBy: (r.needed_by as string | null) ?? null, overdue: !!r.needed_by && String(r.needed_by) < today && state !== 'done',
      reasons: reasons.get(`${r.chapter_id}|${r.language}`) ?? [],
    });
  }
  // Wünsche mit Termin zuerst (frühester oben, überfällige damit ganz oben), danach meistgewünschte
  return out.filter((r) => (!filter.language || r.language === filter.language)
    && (filter.due === 'dated' ? !!r.neededBy : filter.due === 'overdue' ? r.overdue : true)).sort((a, b) => (a.neededBy && b.neededBy ? a.neededBy.localeCompare(b.neededBy) : a.neededBy ? -1 : b.neededBy ? 1 : 0)
    || b.count - a.count || b.lastRequestedAt.localeCompare(a.lastRequestedAt));
}

/**
 * Nach der Freigabe einer Übersetzung: wer sie (noch offen) gewünscht hat, erhält einen Hinweis mit Link in die
 * Leseransicht; die Wünsche gelten als erfüllt und bleiben für die Statistik erhalten. Gilt nur, wenn die Übersetzung
 * damit aktuell ist – nicht bei der Freigabe einer Übersetzung zu einer älteren Fassung. Läuft in der Transaktion der Freigabe.
 */
export async function notifyTranslationReady(ctx: Ctx, chapterId: string, language: string, title: string, actor: string) {
  if ((await stateOf(ctx, chapterId, language)) !== 'done') return 0;
  const rows = await ctx.db.all('SELECT user_id FROM translation_requests WHERE project_id = ? AND chapter_id = ? AND language = ? AND fulfilled_at IS NULL', ctx.projectId, chapterId, language);
  const name = LANGUAGES[language] ?? language;
  for (const r of rows) {
    if (r.user_id === actor) continue;
    await projectNotice(ctx, r.user_id as string, `Ihre gewünschte Übersetzung ist da: „${title}“ auf ${name}.`, 'translation_ready', `/lesen/${chapterId}?lang=${language}`);
  }
  await ctx.db.run('UPDATE translation_requests SET fulfilled_at = ? WHERE project_id = ? AND chapter_id = ? AND language = ? AND fulfilled_at IS NULL', now(), ctx.projectId, chapterId, language);
  // der nächste Wunsch (wenn die Übersetzung veraltet) benachrichtigt die Redaktion wieder
  await ctx.db.run('DELETE FROM translation_request_notices WHERE project_id = ? AND chapter_id = ? AND language = ?', ctx.projectId, chapterId, language);
  return rows.length;
}

/** Vorlauf der Termin-Erinnerung in Tagen (TRANSLATION_REMINDER_DAYS, Standard 3) */
export const reminderDays = () => Math.max(0, Math.min(30, Number(process.env.TRANSLATION_REMINDER_DAYS ?? 3) || 0));

/**
 * Termin-Erinnerung (ADR-135): naht der früheste Termin eines Wunsches (innerhalb des Vorlaufs) oder ist er überschritten und die
 * Übersetzung der aktuellen Fassung noch nicht freigegeben, erhält die Redaktion einen Hinweis im Kapitel – je Kapitel, Sprache und
 * Termin genau einmal (`translation_request_notices.reminded_for`; ein neuer, früherer Termin erinnert erneut).
 */
export async function remindTranslationRequests(ctx: Ctx, forProject: (id: string) => Ctx, today = now().slice(0, 10)) {
  const until = new Date(Date.parse(`${today}T00:00:00Z`) + reminderDays() * 86_400_000).toISOString().slice(0, 10);
  const rows = await ctx.db.all(
    `SELECT r.project_id, r.chapter_id, r.language, MIN(r.needed_by) AS needed_by, COUNT(*) AS n, c.title
     FROM translation_requests r JOIN chapters c ON c.id = r.chapter_id JOIN projects p ON p.id = r.project_id
     WHERE r.needed_by IS NOT NULL AND r.fulfilled_at IS NULL AND p.archived_at IS NULL GROUP BY r.project_id, r.chapter_id, r.language, c.title HAVING MIN(r.needed_by) <= ?`,
    until,
  );
  let sent = 0;
  for (const r of rows) {
    const pctx = forProject(r.project_id as string);
    const neededBy = String(r.needed_by);
    if ((await stateOf(pctx, r.chapter_id as string, r.language as string)) === 'done') continue;
    await pctx.db.tx(async () => {
      await pctx.db.run('INSERT INTO translation_request_notices (project_id, chapter_id, language, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING', r.project_id, r.chapter_id, r.language, now());
      const res = await pctx.db.run(
        'UPDATE translation_request_notices SET reminded_for = ? WHERE project_id = ? AND chapter_id = ? AND language = ? AND (reminded_for IS NULL OR reminded_for > ?)',
        neededBy, r.project_id, r.chapter_id, r.language, neededBy,
      );
      if (!res.changes) return;
      const v = await pctx.db.get('SELECT generated_by, submitted_by FROM generated_chapter_versions WHERE chapter_id = ? ORDER BY version_no DESC LIMIT 1', r.chapter_id);
      let to = [v?.generated_by, v?.submitted_by].filter((x): x is string => typeof x === 'string' && x !== 'system');
      if (!to.length) to = (await collaborators(pctx)).filter((u) => u.permissions.includes('edit') || u.permissions.includes('admin')).map((u) => u.id);
      const name = LANGUAGES[r.language as string] ?? r.language;
      const when = deDate(neededBy);
      const wishes = Number(r.n) === 1 ? '1 Wunsch' : `${r.n} Wünsche`;
      const body = neededBy < today
        ? `Übersetzungstermin überschritten: „${r.title}“ auf ${name} wurde bis ${when} benötigt und ist noch nicht freigegeben (${wishes}).`
        : `Übersetzungstermin naht: „${r.title}“ auf ${name} wird bis ${when} benötigt und ist noch nicht freigegeben (${wishes}).`;
      if (to.length) await systemNotice(pctx, r.chapter_id as string, body, to, 'translation_due');
      await audit(pctx, 'system', 'translation.request_reminded', 'chapter', r.chapter_id as string, { language: r.language, neededBy, recipients: to });
      sent++;
    });
  }
  ctx.jobs.wake();
  return sent;
}

/** Stündliche Prüfung (eine Kette je Installation, wie die Planungserinnerung) */
export async function ensureTranslationReminderJob(ctx: Ctx, next = false) {
  if (!next && (await ctx.db.get("SELECT id FROM jobs WHERE type = 'translation-reminders' AND status IN ('queued','running')"))) return;
  await ctx.jobs.enqueue('translation-reminders', {}, 1, next ? 3_600_000 : 100_000);
}
