import fs from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { failChapterBatch, runChapterBatch } from '../src/services/chapterTranslationBatches.js';
import { createTranslation } from '../src/services/translations.js';
import { withProject } from '../src/services/projects.js';
import { client } from './api-helpers.js';
import { freshDatabase, tempDir } from './helpers.js';

describe('Etappe 129 (Etappe 28 aus main)', () => {
  const dataDir = tempDir();
  afterAll(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const build = (name: string) => freshDatabase(dataDir, name).then((database) => buildApp({
    dataDir, database, logger: false, webDist: null, authMode: 'demo', llm: { provider: 'demo', model: 'demo-extractive' },
  } as any));
  const make = (call: ReturnType<typeof client>) => async (title: string, purpose: string, steps: string[]) => {
    const c = (await call('POST', '/chapter-assistant', { title, purpose, steps, result: 'Erledigt.' }, 'u-redaktion')).json;
    expect((await call('POST', `/chapter-versions/${c.versionId}/submit`, {}, 'u-redaktion')).status).toBe(200);
    expect((await call('POST', `/chapter-versions/${c.versionId}/approve`, { comment: 'ok' }, 'u-freigabe')).status).toBe(200);
    return c as { chapterId: string; versionId: string };
  };

  it('[T-458] Kapitel als Stapel übersetzen: fehlende und veraltete Kapitel einer Sprache anlegen und per KI vorübersetzen, Fortschritt, Hinweis', async () => {
    const built = await build('chapter-batch');
    const call = client(built);
    try {
      const mk = make(call);
      const a = await mk('Lieferschein drucken', 'Mit dieser Anleitung drucken Sie einen Lieferschein.', ['Öffnen Sie **Lager**', 'Klicken Sie auf **Drucken**']);
      const b = await mk('Auftrag anlegen', 'Mit dieser Anleitung legen Sie einen Auftrag an.', ['Öffnen Sie **Verkauf**', 'Klicken Sie auf **Neu**']);
      const c = await mk('Retoure buchen', 'Mit dieser Anleitung buchen Sie eine Retoure.', ['Öffnen Sie **Retouren**', 'Klicken Sie auf **Buchen**']);
      await call('PATCH', '/projects/p_default', { languages: ['en', 'fr'] });
      // a: aktuell übersetzt (Entwurf genügt) – bleibt unberührt; b: freigegebene Übersetzung, dann neue deutsche Freigabe → veraltet
      const ta = (await call('POST', '/translations', { chapterId: a.chapterId, language: 'en' }, 'u-redaktion')).json;
      const tb = (await call('POST', '/translations', { chapterId: b.chapterId, language: 'en' }, 'u-redaktion')).json;
      const d = (await call('GET', `/translations/${tb.id}`)).json;
      for (const blk of d.sections.flatMap((s: any) => s.blocks)) await call('PATCH', `/translation-blocks/${blk.id}`, { text: blk.sourceText.replace(/^(\s*\d+[.)]\s+)?/gm, (m: string) => `${m}EN `) }, 'u-redaktion');
      await call('PATCH', `/translations/${tb.id}`, { title: 'Create order' }, 'u-redaktion');
      expect((await call('POST', `/translations/${tb.id}/approve`, { comment: 'ok' }, 'u-freigabe')).status).toBe(200);
      const ts = new Date().toISOString();
      await built.ctx.db.run("UPDATE generated_chapter_versions SET status = 'superseded' WHERE id = ?", b.versionId);
      await built.ctx.db.run("INSERT INTO generated_chapter_versions (id, chapter_id, version_no, status, title, based_on_version_id, generator, generated_by, generated_at, approved_at) VALUES ('gv_b2', ?, 2, 'approved', 'Auftrag anlegen', ?, 'test', 'u-redaktion', ?, ?)", b.chapterId, b.versionId, ts, ts);
      // Rechte und Eingaben
      expect((await call('POST', '/translation-batches', { language: 'en' }, 'u-leser')).status).toBe(403);
      expect((await call('POST', '/translation-batches', {}, 'u-redaktion')).status).toBe(400);
      expect((await call('POST', '/translation-batches', { language: 'xx' }, 'u-redaktion')).status).toBe(400);
      // Vorschau: c fehlt, b veraltet
      const preview = (await call('GET', '/translation-batches/preview?language=en')).json;
      expect(preview).toMatchObject({ language: 'en', pending: 2, missing: 1, outdated: 1 });
      expect(preview.chapters.map((x: any) => [x.title, x.outdated])).toEqual([['Auftrag anlegen', true], ['Retoure buchen', false]]);
      // Start: 202, Hintergrundauftrag; danach je Kapitel ein vorübersetzter Entwurf der aktuellen Fassung
      const started = await call('POST', '/translation-batches', { language: 'en' }, 'u-redaktion');
      expect(started.status).toBe(202);
      expect(started.json).toMatchObject({ language: 'en', languageName: 'Englisch', total: 2 });
      await built.ctx.jobs.idle();
      const done = (await call('GET', `/translation-batches/${started.json.id}`)).json;
      expect(done).toMatchObject({ status: 'completed', total: 2, done: 2, failed: 0, skipped: 0 });
      expect(done.translated + done.flagged).toBe(2);
      expect(done.translationIds).toHaveLength(2);
      const list = (await call('GET', `/translations?chapterId=${c.chapterId}`)).json;
      expect(list).toEqual([expect.objectContaining({ language: 'en', status: 'draft', jobStatus: 'completed', outdated: false })]);
      expect(list[0].title).toBeTruthy();
      expect(list[0].translated).toBe(list[0].blocks);
      expect((await call('GET', `/translations?chapterId=${b.chapterId}`)).json.find((t: any) => t.chapterVersionId === 'gv_b2')).toMatchObject({ status: 'draft' });
      // a unverändert (kein zweiter Entwurf)
      expect((await call('GET', `/translations?chapterId=${a.chapterId}`)).json.map((t: any) => t.id)).toEqual([ta.id]);
      // Hinweis an die auftraggebende Person
      const notes = (await call('GET', '/notifications', undefined, 'u-redaktion')).json.items.filter((n: any) => n.type === 'translation_batch');
      expect(notes).toEqual([expect.objectContaining({ link: '/uebersetzungen?sprache=en', text: expect.stringContaining('KI-Übersetzung der Kapitel (Englisch) abgeschlossen') })]);
      // nichts mehr zu tun → 422; Abbruch beendeter Auftrag → 409; Liste je Sprache; fremdes Projekt → 404
      expect((await call('POST', '/translation-batches', { language: 'en' }, 'u-redaktion')).status).toBe(422);
      expect((await call('POST', `/translation-batches/${started.json.id}/cancel`, {}, 'u-redaktion')).status).toBe(409);
      expect((await call('GET', '/translation-batches?language=en')).json.map((x: any) => x.id)).toEqual([started.json.id]);
      expect((await call('GET', '/translation-batches?language=fr')).json).toEqual([]);
      const other = (await call('POST', '/projects', { name: 'Fremd' })).json;
      expect((await call('GET', `/translation-batches/${started.json.id}`, undefined, 'u-admin', other.id)).status).toBe(404);
      // Französisch: alle drei Kapitel fehlen
      expect((await call('GET', '/translation-batches/preview?language=fr')).json).toMatchObject({ pending: 3, missing: 3, outdated: 0 });
    } finally {
      await built.app.close();
    }
  });

  it('[T-458] Kapitel-Stapel nach Abbruch des Workers: eigene, halb übersetzte Übersetzung wird fortgesetzt statt übersprungen', async () => {
    const built = await build('chapter-batch-resume');
    const call = client(built);
    try {
      const c = await make(call)('Retoure buchen', 'Mit dieser Anleitung buchen Sie eine Retoure.', ['Öffnen Sie **Retouren**', 'Klicken Sie auf **Buchen**']);
      await call('PATCH', '/projects/p_default', { languages: ['en'] });
      const ctx = withProject(built.ctx, 'p_default');
      // Zustand nach Absturz: Übersetzung angelegt und dem Auftrag zugeordnet, KI-Lauf „processing“, done = 0
      const t = await createTranslation(ctx, { chapterId: c.chapterId, language: 'en' }, 'u-redaktion');
      await ctx.db.run("UPDATE translations SET job_status = 'processing' WHERE id = ?", t.id);
      const ts = new Date().toISOString();
      await ctx.db.run(
        "INSERT INTO chapter_translation_batches (id, project_id, language, status, total, chapter_ids, translation_ids, created_by, created_at) VALUES ('ctb_x', 'p_default', 'en', 'processing', 1, ?, ?, 'u-redaktion', ?)",
        JSON.stringify([c.chapterId]), JSON.stringify([t.id]), ts,
      );
      // fehlgeschlagener Job: eigener Entwurf wieder startbar
      await failChapterBatch(ctx, 'ctb_x', 'Worker beendet');
      expect((await call('GET', `/translations/${t.id}`)).json).toMatchObject({ jobStatus: 'failed' });
      // erneuter Lauf (Wiederholung des Jobs): dieselbe Übersetzung wird fertig übersetzt
      await ctx.db.run("UPDATE chapter_translation_batches SET status = 'processing' WHERE id = 'ctb_x'");
      await runChapterBatch(ctx, 'ctb_x');
      const b = (await call('GET', '/translation-batches/ctb_x')).json;
      expect(b).toMatchObject({ status: 'completed', done: 1, skipped: 0, failed: 0, translationIds: [t.id] });
      expect(b.translated + b.flagged).toBe(1);
      const list = (await call('GET', `/translations?chapterId=${c.chapterId}`)).json;
      expect(list).toEqual([expect.objectContaining({ id: t.id, jobStatus: 'completed' })]);
      expect(list[0].translated).toBe(list[0].blocks);
    } finally {
      await built.app.close();
    }
  });

  it('[T-459] FAQ-Sammelfreigabe: Entwürfe einer Sprache prüfen und ausgewählte freigeben – ohne Prüfbefund, Vier-Augen-Prinzip', async () => {
    const built = await build('faq-bulk-approve');
    const call = client(built);
    try {
      await call('PATCH', '/projects/p_default', { languages: ['en'] });
      const q = (question: string, answer: string) => call('POST', '/faq', { question, answer, status: 'published' }, 'u-redaktion').then((r) => r.json);
      const f1 = await q('Wie drucke ich einen Lieferschein erneut?', 'Öffnen Sie den Lieferschein und drucken Sie ihn erneut.');
      const f2 = await q('Wo finde ich offene Aufträge?', 'Unter Verkauf finden Sie alle offenen Aufträge.');
      const f3 = await q('Wie viele Plätze hat das Lager?', 'Das Lager hat 40 Plätze.');
      const f4 = await q('Wer hilft bei Problemen?', 'Die Lagerleitung hilft.');
      await call('PUT', `/faq/${f1.id}/translations/en`, { question: 'How do I reprint a delivery note?', answer: 'Open the delivery note and print it again.' }, 'u-redaktion');
      await call('PUT', `/faq/${f2.id}/translations/en`, { question: 'Where do I find open orders?', answer: 'Under Sales you find all open orders.' }, 'u-admin');
      await call('PUT', `/faq/${f3.id}/translations/en`, { question: 'How many bins does the warehouse have?', answer: 'The warehouse has 50 bins.' }, 'u-redaktion');
      await call('PUT', `/faq/${f4.id}/translations/en`, { question: 'Who helps with problems?', answer: 'The warehouse manager helps.' }, 'u-redaktion');
      await call('PATCH', `/faq/${f4.id}`, { answer: 'Die Lagerleitung hilft – Telefon intern 112.' }, 'u-redaktion'); // f4 veraltet: nicht in der Liste
      // Rechte
      expect((await call('GET', '/faq/translations/approvable?language=en', undefined, 'u-redaktion')).status).toBe(403);
      expect((await call('POST', '/faq/translations/approve', { language: 'en', faqIds: [f1.id] }, 'u-redaktion')).status).toBe(403);
      expect((await call('GET', '/faq/translations/approvable?language=xx', undefined, 'u-freigabe')).status).toBe(400);
      // Liste für u-admin (Bearbeitungs- und Freigaberecht): f1 freigebbar, f2 eigene Bearbeitung, f3 Prüfbefund
      const list = (await call('GET', '/faq/translations/approvable?language=en', undefined, 'u-admin')).json;
      expect(list.map((t: any) => [t.faqId, t.blocked])).toEqual([[f1.id, null], [f2.id, 'own_edit'], [f3.id, 'issues']]);
      expect(list[0]).toMatchObject({ sourceQuestion: 'Wie drucke ich einen Lieferschein erneut?', question: 'How do I reprint a delivery note?', mode: 'manual' });
      expect(list[2].issues).toEqual(['numbers_changed']);
      // Eingaben
      expect((await call('POST', '/faq/translations/approve', { language: 'en', faqIds: [] }, 'u-freigabe')).status).toBe(400);
      expect((await call('POST', '/faq/translations/approve', { language: 'en', faqIds: 'x' }, 'u-freigabe')).status).toBe(400);
      // Sammelfreigabe: nur f1 geht durch, die anderen mit Begründung
      const r = (await call('POST', '/faq/translations/approve', { language: 'en', faqIds: [f1.id, f2.id, f3.id, f1.id] }, 'u-admin')).json;
      expect(r.approved).toEqual([f1.id]);
      expect(r.skipped.map((x: any) => x.faqId)).toEqual([f2.id, f3.id]);
      expect(r.skipped[0].detail).toContain('Vier-Augen-Prinzip');
      expect(r.skipped[1].detail).toContain('Freigabe nicht möglich');
      expect((await call('GET', '/faq/translations')).json.entries).toMatchObject({ [f1.id]: { en: 'approved' }, [f2.id]: { en: 'draft' }, [f3.id]: { en: 'draft' }, [f4.id]: { en: 'outdated' } });
      expect((await call('GET', '/reader/faq?lang=en')).json.find((f: any) => f.id === f1.id)).toMatchObject({ translated: true, question: 'How do I reprint a delivery note?' });
      // eine andere Person gibt f2 frei
      expect((await call('POST', '/faq/translations/approve', { language: 'en', faqIds: [f2.id] }, 'u-freigabe')).json.approved).toEqual([f2.id]);
      expect((await call('GET', '/faq/translations/approvable?language=en', undefined, 'u-freigabe')).json.map((t: any) => [t.faqId, t.blocked])).toEqual([[f3.id, 'issues']]);
    } finally {
      await built.app.close();
    }
  });
});
