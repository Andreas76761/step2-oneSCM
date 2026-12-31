import fs from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { withProject } from '../src/services/projects.js';
import { remindTranslationRequests } from '../src/services/translationRequests.js';
import { client, FM, importFile } from './api-helpers.js';
import { freshDatabase, tempDir } from './helpers.js';

describe('Etappe 131 (Etappe 30 aus main)', () => {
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
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

  it('[T-462] Termin-Erinnerung an die Redaktion (einmal je Termin, erneut bei früherem Termin, überschritten); Filter der Wunschliste', async () => {
    const built = await build('reminders');
    const call = client(built);
    try {
      const mk = make(call);
      const a = await mk('Inventur zählen', 'Mit dieser Anleitung zählen Sie den Bestand.', ['Öffnen Sie **Inventur**', 'Klicken Sie auf **Zählen**']);
      const b = await mk('Retoure buchen', 'Mit dieser Anleitung buchen Sie eine Retoure.', ['Öffnen Sie **Retouren**', 'Klicken Sie auf **Buchen**']);
      const c = await mk('Charge buchen', 'Mit dieser Anleitung buchen Sie eine Charge.', ['Öffnen Sie **Chargen**', 'Klicken Sie auf **Buchen**']);
      await call('PATCH', '/projects/p_default', { languages: ['pl', 'en'] });
      await call('POST', '/reader/translation-requests', { chapterId: a.chapterId, language: 'pl', neededBy: day(2) }, 'u-leser');
      await call('POST', '/reader/translation-requests', { chapterId: b.chapterId, language: 'pl', neededBy: day(20) }, 'u-leser');
      await call('POST', '/reader/translation-requests', { chapterId: c.chapterId, language: 'en' }, 'u-leser');
      const notices = async () => (await call('GET', '/notifications', undefined, 'u-redaktion')).json.items.filter((n: any) => n.type === 'translation_due');
      const run = () => remindTranslationRequests(built.ctx, (id) => withProject(built.ctx, id));
      // Termin in zwei Tagen (Vorlauf 3 Tage): eine Erinnerung; b (20 Tage) und c (ohne Termin) nicht
      expect(await run()).toBe(1);
      let n = await notices();
      expect(n).toHaveLength(1);
      expect(n[0].text).toContain('Übersetzungstermin naht: „Inventur zählen“ auf Polnisch wird bis');
      // kein zweites Mal für denselben Termin
      expect(await run()).toBe(0);
      // früherer Termin eines weiteren Wunsches: erneut
      await call('POST', '/reader/translation-requests', { chapterId: a.chapterId, language: 'pl', neededBy: day(1) }, 'u-fachpruefung');
      expect(await run()).toBe(1);
      // überschritten (b in der Vergangenheit): Hinweis „überschritten“
      await built.ctx.db.run('UPDATE translation_requests SET needed_by = ? WHERE chapter_id = ?', day(-1), b.chapterId);
      expect(await run()).toBe(1);
      n = await notices();
      expect(n.some((x: any) => x.text.includes('Übersetzungstermin überschritten: „Retoure buchen“ auf Polnisch'))).toBe(true);
      // erledigt (freigegebene Übersetzung der aktuellen Fassung): keine Erinnerung mehr, auch bei neuem Termin
      const tr = (await call('POST', '/translations', { chapterId: a.chapterId, language: 'pl' }, 'u-redaktion')).json;
      const d = (await call('GET', `/translations/${tr.id}`)).json;
      for (const blk of d.sections.flatMap((s: any) => s.blocks)) await call('PATCH', `/translation-blocks/${blk.id}`, { text: blk.sourceText.replace(/^(\s*\d+[.)]\s+)?/gm, (m: string) => `${m}PL `) }, 'u-redaktion');
      await call('PATCH', `/translations/${tr.id}`, { title: 'Liczenie inwentarza' }, 'u-redaktion');
      expect((await call('POST', `/translations/${tr.id}/approve`, { comment: 'ok' }, 'u-freigabe')).status).toBe(200);
      await built.ctx.db.run('UPDATE translation_requests SET needed_by = ? WHERE chapter_id = ?', day(0), a.chapterId);
      expect(await run()).toBe(0);
      // Filter der Wunschliste
      const list = (q: string) => call('GET', `/translation-requests${q}`).then((r) => r.json.map((x: any) => x.chapterId));
      expect(await list('')).toEqual([b.chapterId, c.chapterId]);
      expect(await list('?due=overdue')).toEqual([b.chapterId]);
      expect(await list('?due=dated')).toEqual([b.chapterId]);
      expect(await list('?language=en')).toEqual([c.chapterId]);
      expect(await list('?all=true&due=dated')).toEqual([b.chapterId, a.chapterId]); // frühester Termin zuerst (gestern vor heute)
      expect((await call('GET', '/translation-requests?due=bald')).status).toBe(400);
    } finally {
      await built.app.close();
    }
  });

  it('[T-463] Tatsächliche Nutzung neben der Schätzung nach Kapitel- und FAQ-Stapel; Aufwandsvorschau der KI-Umformulierung und der KI-Stapelkorrektur', async () => {
    const built = await build('usage');
    const call = client(built);
    try {
      const mk = make(call);
      await mk('Inventur zählen', 'Mit dieser Anleitung zählen Sie den Bestand.', ['Öffnen Sie **Inventur**', 'Klicken Sie auf **Zählen**']);
      await call('PATCH', '/projects/p_default', { languages: ['pl'] });
      await call('POST', '/faq', { question: 'Wie zähle ich?', answer: 'Öffnen Sie die Inventur.', status: 'published' }, 'u-redaktion');
      const preview = (await call('GET', '/translation-batches/preview?language=pl')).json;
      const started = (await call('POST', '/translation-batches', { language: 'pl' }, 'u-redaktion')).json;
      expect(started.estimate).toEqual(preview.estimate);
      const fq = (await call('POST', '/faq/translation-batches', { language: 'pl' }, 'u-redaktion')).json;
      expect(fq.estimate.calls).toBe(2);
      await built.ctx.jobs.idle();
      process.env.LLM_PRICE_INPUT_PER_MTOK = '3';
      process.env.LLM_PRICE_OUTPUT_PER_MTOK = '15';
      try {
        const done = (await call('GET', `/translation-batches/${started.id}`)).json;
        expect(done.status).toBe('completed');
        expect(done.usage.inputTokens).toBeGreaterThan(0);
        expect(done.usage.outputTokens).toBeGreaterThan(0);
        expect(done.usage).toMatchObject({ currency: 'USD' });
        expect(done.usage.cost).toBeCloseTo((done.usage.inputTokens * 3 + done.usage.outputTokens * 15) / 1e6, 2);
        const fdone = (await call('GET', `/faq/translation-batches/${fq.id}`)).json;
        expect(fdone.usage.inputTokens).toBeGreaterThan(0);
      } finally {
        delete process.env.LLM_PRICE_INPUT_PER_MTOK;
        delete process.env.LLM_PRICE_OUTPUT_PER_MTOK;
      }
      // KI-Umformulierung eines Kapitels: Vorschau mit Absätzen und Schätzung, gespeichert am Auftrag
      await importFile(built, 'benutzer.md', `${FM}# Benutzer anlegen\n\n## Zweck\n\nMit dieser Anleitung legen Sie einen Benutzer an.\n\n## Schritte\n\n1. Öffnen Sie die Benutzerverwaltung.\n2. Klicken Sie auf Neu.\n`);
      const chapters = (await call('GET', '/chapters')).json;
      const imported = chapters.find((x: any) => x.title.includes('Benutzer'));
      const v = (await call('POST', `/chapters/${imported.id}/generate`, {}, 'u-redaktion')).json;
      expect((await call('GET', `/chapter-versions/${v.id}/rewrite-jobs/preview`, undefined, 'u-leser')).status).toBe(403);
      const rp = (await call('GET', `/chapter-versions/${v.id}/rewrite-jobs/preview`, undefined, 'u-redaktion')).json;
      expect(rp.estimate.calls).toBe(rp.blocks);
      if (rp.blocks > 0) {
        const job = (await call('POST', `/chapter-versions/${v.id}/rewrite-jobs`, {}, 'u-redaktion')).json;
        expect(job.estimate).toEqual(rp.estimate);
        expect(job.usage).toMatchObject({ inputTokens: 0, outputTokens: 0, cost: null });
        await built.ctx.jobs.idle();
      }
      // KI-Stapelkorrektur Schreibstil: ein Aufruf je umformulierbarem Absatz
      const se = (await call('GET', `/style/chapter-versions/${v.id}/rewrite-estimate`, undefined, 'u-redaktion')).json;
      expect(se.blocks).toBeGreaterThan(0);
      expect(se.estimate).toMatchObject({ calls: se.blocks });
      expect((await call('GET', `/style/chapter-versions/${v.id}/rewrite-estimate`, undefined, 'u-leser')).status).toBe(403);
    } finally {
      await built.app.close();
    }
  });

  it('[T-467] Zusammenführung Termin und Zyklus: erfüllter Wunsch erinnert nicht, erneuter Wunsch bringt seinen eigenen Termin mit', async () => {
    const built = await build('termin-zyklus');
    const call = client(built);
    try {
      const a = await make(call)('Lieferschein drucken', 'Mit dieser Anleitung drucken Sie einen Lieferschein.', ['Öffnen Sie **Lager**', 'Klicken Sie auf **Drucken**']);
      await call('PATCH', '/projects/p_default', { languages: ['en'] });
      expect((await call('POST', '/reader/translation-requests', { chapterId: a.chapterId, language: 'en', neededBy: day(10) }, 'u-leser')).json).toMatchObject({ count: 1, neededBy: day(10) });
      // übersetzen und freigeben: Wunsch erfüllt
      const tr = (await call('POST', '/translations', { chapterId: a.chapterId, language: 'en' }, 'u-redaktion')).json;
      for (const b of (await call('GET', `/translations/${tr.id}`)).json.sections.flatMap((s: any) => s.blocks)) await call('PATCH', `/translation-blocks/${b.id}`, { text: b.sourceText.replace(/^(\s*\d+[.)]\s+)?/gm, (m: string) => `${m}EN `) }, 'u-redaktion');
      await call('PATCH', `/translations/${tr.id}`, { title: 'Print delivery note' }, 'u-redaktion');
      expect((await call('POST', `/translations/${tr.id}/approve`, { comment: 'ok' }, 'u-freigabe')).status).toBe(200);
      // neue deutsche Fassung: Übersetzung veraltet – der erfüllte Wunsch mit altem Termin löst trotzdem keine Erinnerung aus
      await built.ctx.db.run("UPDATE generated_chapter_versions SET status = 'superseded' WHERE id = ?", a.versionId);
      await built.ctx.db.run("INSERT INTO generated_chapter_versions (id, chapter_id, version_no, status, title, based_on_version_id, generator, generated_by, generated_at, approved_at) VALUES ('gv_tz2', ?, 2, 'approved', 'Lieferschein drucken', ?, 'test', 'u-redaktion', ?, ?)", a.chapterId, a.versionId, new Date().toISOString(), new Date().toISOString());
      const run = () => remindTranslationRequests(built.ctx, (id) => withProject(built.ctx, id), day(9));
      expect(await run()).toBe(0);
      expect((await call('GET', '/translation-requests')).json).toEqual([]);
      // erneuter Wunsch ohne Termin: wieder offen, der alte Termin gilt nicht mehr
      expect((await call('POST', '/reader/translation-requests', { chapterId: a.chapterId, language: 'en' }, 'u-leser')).json).toMatchObject({ count: 1, state: 'outdated', neededBy: null });
      expect((await call('GET', '/translation-requests')).json[0]).toMatchObject({ chapterId: a.chapterId, count: 1, neededBy: null, overdue: false });
      expect(await run()).toBe(0);
      // Termin nachgetragen: zählt nicht doppelt, erinnert
      expect((await call('POST', '/reader/translation-requests', { chapterId: a.chapterId, language: 'en', neededBy: day(10) }, 'u-leser')).json).toMatchObject({ count: 1, neededBy: day(10) });
      expect(await run()).toBe(1);
    } finally {
      await built.app.close();
    }
  });
});
