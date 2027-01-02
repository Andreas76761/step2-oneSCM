import fs from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { client } from './api-helpers.js';
import { freshDatabase, tempDir } from './helpers.js';

describe('Etappe 132 (Länderreview in der Prüfliste der Kapitel-Sammelfreigabe)', () => {
  const dataDir = tempDir();
  afterAll(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const build = (name: string) => freshDatabase(dataDir, name).then((database) => buildApp({
    dataDir, database, logger: false, webDist: null, authMode: 'demo', llm: { provider: 'demo', model: 'demo-extractive' },
  } as any));

  it('[T-468] Kapitel-Sammelfreigabe: offenes oder zurückgegebenes Länderreview sperrt schon in der Prüfliste, freigegebenes nicht', async () => {
    const built = await build('bulk-approve-review');
    const call = client(built);
    try {
      const c = (await call('POST', '/chapter-assistant', { title: 'Auftrag anlegen', purpose: 'Mit dieser Anleitung legen Sie einen Auftrag an.', steps: ['Öffnen Sie **Verkauf**', 'Klicken Sie auf **Neu**'], result: 'Erledigt.' }, 'u-redaktion')).json;
      expect((await call('POST', `/chapter-versions/${c.versionId}/submit`, {}, 'u-redaktion')).status).toBe(200);
      expect((await call('POST', `/chapter-versions/${c.versionId}/approve`, { comment: 'ok' }, 'u-freigabe')).status).toBe(200);
      await call('PATCH', '/projects/p_default', { languages: ['en'] });
      const tr = (await call('POST', '/translations', { chapterId: c.chapterId, language: 'en' }, 'u-redaktion')).json;
      const d = (await call('GET', `/translations/${tr.id}`)).json;
      for (const blk of d.sections.flatMap((s: any) => s.blocks)) await call('PATCH', `/translation-blocks/${blk.id}`, { text: blk.sourceText.replace(/^(\s*\d+[.)]\s+)?/gm, (m: string) => `${m}EN `) }, 'u-redaktion');
      await call('PATCH', `/translations/${tr.id}`, { title: 'Create order' }, 'u-redaktion');
      const entry = async () => (await call('GET', '/translations/approvable?language=en', undefined, 'u-freigabe')).json.find((t: any) => t.translationId === tr.id);
      expect(await entry()).toMatchObject({ blocked: null });
      expect((await entry()).blockedDetail).toBeUndefined();

      // Offenes Länderreview: gesperrt, mit dem Grund aus dem Review
      const rev = (await call('POST', `/translations/${tr.id}/reviews`, { reviewer: 'u-fachpruefung', market: 'GB' }, 'u-redaktion')).json;
      expect(await entry()).toMatchObject({ blocked: 'review', blockedDetail: expect.stringContaining('noch offen') });
      // Die Sammelfreigabe lehnt es weiterhin mit Begründung ab
      const res = (await call('POST', '/translations/approve', { language: 'en', translationIds: [tr.id], comment: 'Sammelfreigabe' }, 'u-freigabe')).json;
      expect(res.approved).toEqual([]);
      expect(res.skipped[0].detail).toContain('Länderreview');

      // Zurückgegeben: weiter gesperrt, anderer Grund
      expect((await call('POST', `/translation-reviews/${rev.id}/decision`, { decision: 'return', comment: 'bitte korrigieren' }, 'u-fachpruefung')).json.status).toBe('returned');
      expect(await entry()).toMatchObject({ blocked: 'review', blockedDetail: expect.stringContaining('zurück an Übersetzung') });

      // Neues Review, vom Land freigegeben: wieder freigebbar
      const rev2 = (await call('POST', `/translations/${tr.id}/reviews`, { reviewer: 'u-fachpruefung', market: 'GB' }, 'u-redaktion')).json;
      expect((await call('POST', `/translation-reviews/${rev2.id}/decision`, { decision: 'approve' }, 'u-fachpruefung')).json.status).toBe('approved');
      expect(await entry()).toMatchObject({ blocked: null });
      const ok = (await call('POST', '/translations/approve', { language: 'en', translationIds: [tr.id], comment: 'Sammelfreigabe' }, 'u-freigabe')).json;
      expect(ok.approved).toEqual([tr.id]);
    } finally {
      await built.app.close();
    }
  });
});
