import fs from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { client } from './api-helpers.js';
import { freshDatabase, tempDir } from './helpers.js';

describe('Etappe 130 (Etappe 29 aus main)', () => {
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
  /** Übersetzung von Hand vollständig füllen (optional mit verändertem Text, z. B. abweichender Zahl) */
  const translate = async (call: ReturnType<typeof client>, chapterId: string, user: string, title: string | null, tweak = (t: string) => t) => {
    const tr = (await call('POST', '/translations', { chapterId, language: 'en' }, user)).json;
    const d = (await call('GET', `/translations/${tr.id}`)).json;
    for (const blk of d.sections.flatMap((s: any) => s.blocks)) await call('PATCH', `/translation-blocks/${blk.id}`, { text: tweak(blk.sourceText.replace(/^(\s*\d+[.)]\s+)?/gm, (m: string) => `${m}EN `)) }, user);
    if (title) await call('PATCH', `/translations/${tr.id}`, { title }, user);
    return tr.id as string;
  };

  it('[T-460] Kapitel-Sammelfreigabe: Prüfliste je Sprache, Freigabe ausgewählter Übersetzungen mit Kommentar und Vier-Augen-Prinzip; Aufwandsvorschau der Stapelübersetzung', async () => {
    const built = await build('chapter-bulk-approve');
    const call = client(built);
    try {
      const mk = make(call);
      const a = await mk('Auftrag anlegen', 'Mit dieser Anleitung legen Sie einen Auftrag an.', ['Öffnen Sie **Verkauf**', 'Klicken Sie auf **Neu**']);
      const b = await mk('Bestand prüfen', 'Mit dieser Anleitung prüfen Sie den Bestand.', ['Öffnen Sie **Lager**', 'Klicken Sie auf **Bestand**']);
      const c = await mk('Charge buchen', 'Mit dieser Anleitung buchen Sie eine Charge.', ['Öffnen Sie **Chargen**', 'Klicken Sie auf **Buchen**']);
      const d = await mk('Differenz klären', 'Mit dieser Anleitung klären Sie eine Differenz.', ['Öffnen Sie **Inventur**', 'Klicken Sie auf **Klären**']);
      await call('PATCH', '/projects/p_default', { languages: ['en'] });
      // Aufwandsvorschau vor der Stapelübersetzung (ADR-133): Absätze, Zeichen, Token; Kosten nur mit Preisangaben
      const pv = (await call('GET', '/translation-batches/preview?language=en')).json;
      expect(pv).toMatchObject({ pending: 4 });
      expect(pv.blocks).toBeGreaterThan(4);
      expect(pv.estimate).toMatchObject({ calls: pv.blocks + 4, estimatedCost: null, currency: null });
      expect(pv.estimate.characters).toBeGreaterThan(100);
      expect(pv.estimate.inputTokens).toBeGreaterThan(pv.estimate.characters / 4);
      process.env.LLM_PRICE_INPUT_PER_MTOK = '3';
      process.env.LLM_PRICE_OUTPUT_PER_MTOK = '15';
      try {
        const priced = (await call('GET', '/translation-batches/preview?language=en')).json.estimate;
        expect(priced.currency).toBe('USD');
        expect(priced.estimatedCost).toBeCloseTo((priced.inputTokens * 3 + priced.outputTokens * 15) / 1e6, 2);
      } finally {
        delete process.env.LLM_PRICE_INPUT_PER_MTOK;
        delete process.env.LLM_PRICE_OUTPUT_PER_MTOK;
      }
      // a: vollständig (Redaktion); b: angelegt, nichts übersetzt; c: vollständig (Administration); d: mit Prüfbefund (Zahl)
      const ta = await translate(call, a.chapterId, 'u-redaktion', 'Create order');
      const tb = (await call('POST', '/translations', { chapterId: b.chapterId, language: 'en' }, 'u-redaktion')).json.id;
      const tc = await translate(call, c.chapterId, 'u-admin', 'Post batch');
      const td = await translate(call, d.chapterId, 'u-redaktion', 'Resolve difference', (t) => `${t} 42`);
      // Rechte und Eingaben
      expect((await call('GET', '/translations/approvable?language=en', undefined, 'u-redaktion')).status).toBe(403);
      expect((await call('GET', '/translations/approvable?language=xx', undefined, 'u-freigabe')).status).toBe(400);
      expect((await call('POST', '/translations/approve', { language: 'en', translationIds: [ta] }, 'u-freigabe')).status).toBe(400); // ohne Kommentar
      expect((await call('POST', '/translations/approve', { language: 'en', translationIds: [], comment: 'ok' }, 'u-freigabe')).status).toBe(400);
      // Prüfliste: je Person, nach deutschem Titel
      const forApprover = (await call('GET', '/translations/approvable?language=en', undefined, 'u-freigabe')).json;
      expect(forApprover.map((t: any) => [t.translationId, t.blocked])).toEqual([[ta, null], [tb, 'incomplete'], [tc, null], [td, 'issues']]);
      expect(forApprover[0]).toMatchObject({ chapterId: a.chapterId, sourceTitle: 'Auftrag anlegen', title: 'Create order' });
      const forAdmin = (await call('GET', '/translations/approvable?language=en', undefined, 'u-admin')).json;
      expect(forAdmin.find((t: any) => t.translationId === tc).blocked).toBe('own_edit');
      // frühere Bearbeitung zählt auch, wenn jemand anderes den Absatz danach überschreibt (Audit-Protokoll)
      const blk = (await call('GET', `/translations/${ta}`)).json.sections.flatMap((x: any) => x.blocks)[0];
      await call('PATCH', `/translation-blocks/${blk.id}`, { text: `${blk.text} ` }, 'u-admin');
      await call('PATCH', `/translation-blocks/${blk.id}`, { text: blk.text }, 'u-redaktion');
      expect((await call('GET', '/translations/approvable?language=en', undefined, 'u-admin')).json.find((t: any) => t.translationId === ta).blocked).toBe('own_edit');
      // Vier-Augen-Prinzip auch beim direkten Aufruf
      const own = (await call('POST', '/translations/approve', { language: 'en', translationIds: [tc], comment: 'ok' }, 'u-admin')).json;
      expect(own.approved).toEqual([]);
      expect(own.skipped[0].detail).toContain('Vier-Augen-Prinzip');
      // Sammelfreigabe: a und c gehen durch, b/d/unbekannt mit Begründung
      const r = (await call('POST', '/translations/approve', { language: 'en', translationIds: [ta, tb, tc, td, 'tr_unbekannt', ta], comment: 'Sammelfreigabe November' }, 'u-freigabe')).json;
      expect(r.approved).toEqual([ta, tc]);
      expect(r.skipped.map((x: any) => x.translationId)).toEqual([tb, td, 'tr_unbekannt']);
      expect(r.skipped[0].detail).toContain('nicht übersetzt');
      expect(r.skipped[1].detail).toContain('Prüfbefund');
      expect((await call('GET', `/translations/${ta}`)).json).toMatchObject({ status: 'approved', approvedBy: 'u-freigabe' });
      expect((await call('GET', '/reader/translations?lang=en')).json.translated).toEqual(expect.arrayContaining([a.chapterId, c.chapterId]));
      expect((await call('GET', '/translations/approvable?language=en', undefined, 'u-freigabe')).json.map((t: any) => t.translationId)).toEqual([tb, td]);
      // fremdes Projekt sieht nichts
      const other = (await call('POST', '/projects', { name: 'Fremd' })).json;
      await call('PATCH', `/projects/${other.id}`, { languages: ['en'] }, 'u-admin', other.id);
      expect((await call('POST', '/translations/approve', { language: 'en', translationIds: [tb], comment: 'x' }, 'u-admin', other.id)).json.skipped[0].detail).toContain('nicht gefunden');
      // FAQ-Vorschau mit Aufwand: je Eintrag zwei Aufrufe
      await call('POST', '/faq', { question: 'Wie lege ich einen Auftrag an?', answer: 'Öffnen Sie den Verkauf.', status: 'published' }, 'u-redaktion');
      expect((await call('GET', '/faq/translation-batches/preview?language=en', undefined, 'u-redaktion')).json.estimate).toMatchObject({ calls: 2, characters: 'Wie lege ich einen Auftrag an?'.length + 'Öffnen Sie den Verkauf.'.length });
    } finally {
      await built.app.close();
    }
  });

  it('[T-461] Übersetzungswunsch mit Termin: Prüfung, Sortierung nach Termin, überfällig, Hinweis und Wochenübersicht', async () => {
    const built = await build('request-needed-by');
    const call = client(built);
    try {
      const mk = make(call);
      const a = await mk('Inventur zählen', 'Mit dieser Anleitung zählen Sie den Bestand.', ['Öffnen Sie **Inventur**', 'Klicken Sie auf **Zählen**']);
      const b = await mk('Retoure buchen', 'Mit dieser Anleitung buchen Sie eine Retoure.', ['Öffnen Sie **Retouren**', 'Klicken Sie auf **Buchen**']);
      await call('PATCH', '/projects/p_default', { languages: ['pl'] });
      const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
      // ungültige Termine
      for (const neededBy of ['2026-13-01', 'morgen', '2026-02-30', day(-1), day(800), 20261201]) {
        expect((await call('POST', '/reader/translation-requests', { chapterId: a.chapterId, language: 'pl', neededBy }, 'u-leser')).status).toBe(400);
      }
      // Wunsch mit Termin: Hinweis an die Redaktion nennt ihn
      const r1 = (await call('POST', '/reader/translation-requests', { chapterId: a.chapterId, language: 'pl', neededBy: day(30), reason: 'Inventur' }, 'u-leser')).json;
      expect(r1).toMatchObject({ count: 1, neededBy: day(30), reason: 'Inventur' });
      const note = (await call('GET', '/notifications', undefined, 'u-redaktion')).json.items.find((n: any) => n.type === 'translation_request');
      expect(note.text).toContain(`Benötigt bis ${day(30).slice(8, 10)}.${day(30).slice(5, 7)}.${day(30).slice(0, 4)}.`);
      // weiterer Wunsch mit früherem Termin: der früheste gilt; erneuter Wunsch derselben Person ersetzt ihren Termin
      await call('POST', '/reader/translation-requests', { chapterId: a.chapterId, language: 'pl', neededBy: day(20) }, 'u-fachpruefung');
      expect((await call('POST', '/reader/translation-requests', { chapterId: a.chapterId, language: 'pl', neededBy: day(10) }, 'u-leser')).json).toMatchObject({ count: 2, neededBy: day(10) });
      // b ohne Termin, aber mit mehr Wünschen: steht trotzdem hinter dem Wunsch mit Termin
      for (const u of ['u-leser', 'u-fachpruefung', 'u-admin']) await call('POST', '/reader/translation-requests', { chapterId: b.chapterId, language: 'pl' }, u);
      let list = (await call('GET', '/translation-requests')).json;
      expect(list.map((r: any) => [r.chapterId, r.count, r.neededBy, r.overdue])).toEqual([[a.chapterId, 2, day(10), false], [b.chapterId, 3, null, false]]);
      expect((await call('GET', '/reader/me', undefined, 'u-leser')).json.translationRequests).toEqual(expect.arrayContaining([{ chapterId: a.chapterId, language: 'pl', reason: 'Inventur', neededBy: day(10) }]));
      // Termin überschritten → überfällig, auch in der Wochenübersicht
      await built.ctx.db.run("UPDATE translation_requests SET needed_by = ? WHERE chapter_id = ? AND user_id = 'u-leser'", day(-3), a.chapterId);
      list = (await call('GET', '/translation-requests')).json;
      expect(list[0]).toMatchObject({ chapterId: a.chapterId, neededBy: day(-3), overdue: true });
      const p = (await call('GET', '/digest/preview', undefined, 'u-redaktion')).json;
      expect(p).toMatchObject({ overdueTranslationRequests: 1 });
      expect(p.translationRequests[0]).toMatchObject({ chapterId: a.chapterId, overdue: true, neededBy: day(-3) });
      expect(p.text).toContain('5 Übersetzungswünsche offen, 1 mit überschrittenem Termin');
    } finally {
      await built.app.close();
    }
  });
});
