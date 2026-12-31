// Schreibstil (ADR-040) und Bilder aus Text (ADR-041)
import type { FastifyInstance } from 'fastify';
import { languageToolStatus } from '../services/languageTool.js';
import { getSettings, type Ctx } from '../context.js';
import { deleteRuleSet, importValeStyle, listRuleSets, updateRuleSet, valeFiles } from '../services/ruleSets.js';
import { deleteDiagramTemplate, generateDiagrams, listDiagramTemplates, saveDiagram, saveDiagramTemplate } from '../services/diagrams.js';
import { styleHistory, applyChapterTexts, copyStyleRules, exportStyleRules, importStyleRules, getStyleRules, updateStyleRules, autofixChapterVersion, chapterStyleSummary, checkChapterVersion, checkSnippets, checkText, getTone, rewriteText } from '../services/style.js';
import { applyGuidanceFixes, assistantSuggestions, chapterGuidance, createChapterFromAssistant, guidanceSummary } from '../services/guidance.js';
import { effectivePhrases, projectLibraries, rewriteEstimate, setProjectLibraries } from '../services/style.js';
import { feedbackInsights, feedbackSummary, feedbackToTask, listFeedback, submitFeedback, updateFeedback } from '../services/feedback.js';
import { createChapterTemplate, deleteChapterTemplate, duplicateChapterTemplate, exportChapterTemplates, importChapterTemplates, listChapterTemplates, updateChapterTemplate } from '../services/chapterTemplates.js';
import { readerGlossary, readerLanguage, readerLanguages, readerMe, readerRelated, readerRelatedMap, readerSearch, readerTranslations, readerVersion, recordVisit, setBookmark, setChapterLinks } from '../services/reader.js';
import { getGuidanceSettings, updateGuidanceSettings } from '../services/guidanceBase.js';
import { myTranslationRequests, requestTranslation } from '../services/translationRequests.js';
import { readerFaqEntries } from '../services/faqTranslations.js';
import { buildDigest, getDigestSettings, sendDigests, updateDigestSettings } from '../services/digest.js';
import { badRequest, Problem } from '../problem.js';
import { userOf } from './helpers.js';

export function styleRoutes(app: FastifyInstance, _ctx: Ctx) {
  app.post<{ Body: { text?: unknown; language?: unknown; product?: unknown; roles?: unknown } }>('/style/check', async (req) => (userOf(req.ctx, req), checkText(req.ctx, req.body?.text, req.body?.language, { product: req.body?.product, roles: req.body?.roles })));
  // Tonalität je Produktart und Rolle (ADR-102, S-02); geändert wird sie über PUT /style/rules (tone)
  app.get('/style/tone', async (req) => (userOf(req.ctx, req), getTone(req.ctx)));
  // lokale Grammatikprüfung (ADR-108, G-04): eingerichtet und erreichbar?
  // zuschaltbare Regelsätze (ADR-109, S-06): Regelbasiertes Schreiben, STE, Vale-Stile
  app.get('/style/rule-sets', async (req) => (userOf(req.ctx, req), listRuleSets(req.ctx)));
  app.patch<{ Params: { key: string }; Body: any }>('/style/rule-sets/:key', async (req) => updateRuleSet(req.ctx, req.params.key, req.body ?? {}, userOf(req.ctx, req, 'admin')));
  app.delete<{ Params: { key: string } }>('/style/rule-sets/:key', async (req, reply) => {
    await deleteRuleSet(req.ctx, req.params.key, userOf(req.ctx, req, 'admin'));
    return reply.code(204).send();
  });
  // Vale-Stil: JSON { name, language, files: [{ name, content }] } oder multipart (Feld „file“: .yml oder .zip; name, language als Abfrageparameter)
  app.post<{ Querystring: { name?: string; language?: string }; Body: any }>('/style/rule-sets/vale', async (req, reply) => {
    const user = userOf(req.ctx, req, 'admin');
    let input: { name?: unknown; language?: unknown; files?: unknown } = req.body ?? {};
    if (req.isMultipart()) {
      const file = await req.file();
      if (!file) throw badRequest('Feld „file“ fehlt.');
      const data = await file.toBuffer();
      const max = (await getSettings(req.ctx.db)).import.maxUploadBytes;
      if (data.length > max) throw new Problem(413, 'Content Too Large', `Datei überschreitet ${max} Bytes.`);
      input = { name: req.query.name || file.filename.replace(/\.(zip|ya?ml)$/i, ''), language: req.query.language, files: await valeFiles(file.filename, data) };
    }
    return reply.code(201).send(await importValeStyle(req.ctx, input, user));
  });
  app.get('/style/language-tool', async (req) => (userOf(req.ctx, req), languageToolStatus(req.ctx.config.languageTool)));
  // Umformulieren verändert nichts Gespeichertes; KI-Nutzung erfordert Bearbeitungsrecht
  app.post<{ Body: any }>('/style/rewrite', async (req) => rewriteText(req.ctx, req.body ?? {}, userOf(req.ctx, req, 'edit').id));
  app.get<{ Params: { versionId: string } }>('/style/chapter-versions/:versionId/rewrite-estimate', async (req) => (userOf(req.ctx, req, 'edit'), rewriteEstimate(req.ctx, req.params.versionId)));
  app.get<{ Params: { versionId: string } }>('/style/chapter-versions/:versionId', async (req) => (userOf(req.ctx, req), checkChapterVersion(req.ctx, req.params.versionId)));
  app.get<{ Querystring: { chapterId?: string; page?: string; pageSize?: string; all?: string } }>('/style/snippets', async (req) => (userOf(req.ctx, req), checkSnippets(req.ctx, {
    chapterId: req.query.chapterId, page: Number(req.query.page) || undefined, pageSize: Number(req.query.pageSize) || undefined, onlyIssues: req.query.all !== 'true',
  })));
  // Bilder aus Text: Erzeugen speichert nichts (KI nur mit Bearbeitungsrecht), Speichern legt ein Bild ab
  app.post<{ Body: any }>('/diagrams/generate', async (req) => {
    const user = userOf(req.ctx, req, (req.body as { useAi?: unknown } | undefined)?.useAi === true ? 'edit' : 'read');
    return generateDiagrams(req.ctx, req.body ?? {}, user.id);
  });
  app.post<{ Body: any }>('/diagrams/save', async (req) => saveDiagram(req.ctx, req.body ?? {}, userOf(req.ctx, req, 'edit')));
  app.get('/style/chapters', async (req) => (userOf(req.ctx, req), chapterStyleSummary(req.ctx)));
  // Vorschau: Leserecht; Übernehmen (apply) nur mit Bearbeitungsrecht
  app.post<{ Params: { versionId: string }; Body: any }>('/style/chapter-versions/:versionId/autofix', async (req) => {
    const user = userOf(req.ctx, req, (req.body as { apply?: unknown } | undefined)?.apply === true ? 'edit' : 'read');
    return autofixChapterVersion(req.ctx, req.params.versionId, req.body ?? {}, user.id);
  });
  app.get('/diagram-templates', async (req) => (userOf(req.ctx, req), listDiagramTemplates(req.ctx)));
  app.post<{ Body: any }>('/diagram-templates', async (req, reply) => {
    const t = await saveDiagramTemplate(req.ctx, req.body ?? {}, userOf(req.ctx, req, 'edit'));
    return reply.code(201).send(t);
  });
  app.delete<{ Params: { templateId: string } }>('/diagram-templates/:templateId', async (req, reply) => {
    await deleteDiagramTemplate(req.ctx, req.params.templateId, userOf(req.ctx, req, 'edit'));
    return reply.code(204).send();
  });
  // Eigene Stilregeln je Projekt (ADR-044): lesen für alle, ändern nur Administration
  app.get('/style/rules', async (req) => (userOf(req.ctx, req), getStyleRules(req.ctx)));
  app.put<{ Body: any }>('/style/rules', async (req) => updateStyleRules(req.ctx, req.body ?? {}, userOf(req.ctx, req, 'admin')));
  // Umformulierungen (KI-Stapel) nach Prüfung übernehmen
  app.post<{ Params: { versionId: string }; Body: any }>('/style/chapter-versions/:versionId/apply', async (req) =>
    applyChapterTexts(req.ctx, req.params.versionId, req.body ?? {}, userOf(req.ctx, req, 'edit').id));
  // Stilregeln austauschen (ADR-047)
  app.get<{ Querystring: { format?: string } }>('/style/rules/export', async (req, reply) => {
    userOf(req.ctx, req);
    const f = await exportStyleRules(req.ctx, req.query.format ?? 'csv');
    return reply.header('Content-Type', f.contentType).header('Content-Disposition', `attachment; filename="${f.fileName}"`).send(f.body);
  });
  app.post<{ Body: any }>('/style/rules/import', async (req) => importStyleRules(req.ctx, req.body ?? {}, userOf(req.ctx, req, 'admin')));
  app.post<{ Body: any }>('/style/rules/copy', async (req) => {
    const user = userOf(req.ctx, req, 'admin');
    return copyStyleRules(req.ctx, req.body ?? {}, req.globalUser ?? user, user);
  });
  // Stilwert-Verlauf (ADR-048)
  app.get<{ Querystring: { chapterId?: string; days?: string } }>('/style/history', async (req) =>
    (userOf(req.ctx, req), styleHistory(req.ctx, { chapterId: req.query.chapterId, days: Number(req.query.days) || undefined })));
  // Stilregel-Bibliotheken (ADR-050): Abonnements des Projekts und wirksame Regeln
  app.get('/style/libraries', async (req) => (userOf(req.ctx, req), projectLibraries(req.ctx)));
  app.put<{ Body: any }>('/style/libraries', async (req) => setProjectLibraries(req.ctx, req.body ?? {}, userOf(req.ctx, req, 'admin')));
  app.get('/style/rules/effective', async (req) => (userOf(req.ctx, req), effectivePhrases(req.ctx)));
  // Anleitungs-Check (ADR-051)
  app.get('/guidance', async (req) => (userOf(req.ctx, req), guidanceSummary(req.ctx)));
  app.get<{ Params: { versionId: string } }>('/guidance/chapter-versions/:versionId', async (req) => (userOf(req.ctx, req), chapterGuidance(req.ctx, req.params.versionId)));
  app.post<{ Params: { versionId: string }; Body: any }>('/guidance/chapter-versions/:versionId/apply', async (req) =>
    applyGuidanceFixes(req.ctx, req.params.versionId, req.body ?? {}, userOf(req.ctx, req, 'edit').id));
  // Kapitel-Assistent (ADR-052)
  app.get<{ Querystring: { topic?: string; chapterId?: string } }>('/chapter-assistant/suggestions', async (req) =>
    (userOf(req.ctx, req), assistantSuggestions(req.ctx, { topic: req.query.topic, chapterId: req.query.chapterId || undefined })));
  app.post<{ Body: any }>('/chapter-assistant', async (req, reply) =>
    reply.code(201).send(await createChapterFromAssistant(req.ctx, (req.body ?? {}) as Record<string, unknown>, userOf(req.ctx, req, 'edit').id)));
  // Kapitelvorlagen (ADR-055)
  // Kapitelvorlagen: mitgeliefert (ADR-055) und eigene je Projekt (ADR-059)
  app.get('/chapter-assistant/templates', async (req) => (userOf(req.ctx, req), listChapterTemplates(req.ctx)));
  // Duplizieren, Export/Import (ADR-067) – vor der Pfadvariante registriert, damit „export“/„import“ keine ID sind
  app.get<{ Querystring: { ids?: string } }>('/chapter-templates/export', async (req, reply) => {
    userOf(req.ctx, req);
    const data = await exportChapterTemplates(req.ctx, req.query.ids ? req.query.ids.split(',').filter(Boolean) : undefined);
    return reply.header('Content-Disposition', `attachment; filename="kapitelvorlagen-${data.exportedAt.slice(0, 10)}.json"`).send(data);
  });
  app.post<{ Body: any }>('/chapter-templates/import', async (req, reply) => reply.code(201).send(await importChapterTemplates(req.ctx, (req.body ?? {}) as Record<string, unknown>, userOf(req.ctx, req, 'edit'))));
  // ID im Body: auch mitgelieferte Vorlagen (nicht in der Tabelle) lassen sich kopieren; eigene prüft own() gegen das Projekt
  app.post<{ Body: { id?: unknown } }>('/chapter-templates/duplicate', async (req, reply) => {
    const user = userOf(req.ctx, req, 'edit');
    if (typeof req.body?.id !== 'string' || !req.body.id) throw badRequest('id ist Pflicht.');
    return reply.code(201).send(await duplicateChapterTemplate(req.ctx, req.body.id, user));
  });
  // Leseransicht: Suche und Glossar (ADR-066)
  app.get<{ Querystring: { q?: string; drafts?: string; lang?: string } }>('/reader/search', async (req) => (userOf(req.ctx, req), readerSearch(req.ctx, req.query.q, req.query.drafts === 'true', req.query.lang)));
  app.get<{ Querystring: { lang?: string } }>('/reader/glossary', async (req) => (userOf(req.ctx, req), readerGlossary(req.ctx, req.query.lang)));
  // Sprachen beim Lesen (ADR-071)
  app.get('/reader/languages', async (req) => (userOf(req.ctx, req), readerLanguages(req.ctx)));
  // häufige Fragen in der Lesesprache: freigegebene Übersetzungen, sonst deutsch (ADR-077)
  app.get<{ Querystring: { lang?: string } }>('/reader/faq', async (req) => (userOf(req.ctx, req), readerFaqEntries(req.ctx, await readerLanguage(req.ctx, req.query.lang))));
  app.get<{ Querystring: { lang?: string; drafts?: string } }>('/reader/translations', async (req) => (userOf(req.ctx, req), readerTranslations(req.ctx, req.query.drafts === 'true', req.query.lang)));
  app.get<{ Params: { versionId: string }; Querystring: { lang?: string } }>('/reader/versions/:versionId', async (req) => (userOf(req.ctx, req), readerVersion(req.ctx, req.params.versionId, req.query.lang)));
  // „Siehe auch“ für alle Kapitel auf einmal (Druck, ADR-072)
  app.get<{ Querystring: { lang?: string; drafts?: string; outline?: string } }>('/reader/related', async (req) => (userOf(req.ctx, req), readerRelatedMap(req.ctx, req.query.drafts === 'true', req.query.lang, req.query.outline || undefined)));
  // Verwandte Kapitel und FAQ (ADR-069), Lesezeichen und Verlauf (ADR-070)
  app.get<{ Params: { chapterId: string }; Querystring: { drafts?: string; lang?: string } }>('/reader/related/:chapterId', async (req) => (userOf(req.ctx, req), readerRelated(req.ctx, req.params.chapterId, req.query.drafts === 'true', req.query.lang)));
  app.put<{ Params: { chapterId: string }; Body: any }>('/chapters/:chapterId/related', async (req) => setChapterLinks(req.ctx, req.params.chapterId, req.body ?? {}, userOf(req.ctx, req, 'edit')));
  app.get('/reader/me', async (req) => {
    const user = userOf(req.ctx, req);
    return { ...(await readerMe(req.ctx, user.id)), translationRequests: await myTranslationRequests(req.ctx, user.id) };
  });
  // Übersetzung wünschen (ADR-075): jede Person mit Lesezugriff
  app.post<{ Body: any }>('/reader/translation-requests', async (req) => requestTranslation(req.ctx, req.body ?? {}, userOf(req.ctx, req)));
  app.post<{ Body: any }>('/reader/visits', async (req) => recordVisit(req.ctx, userOf(req.ctx, req).id, req.body ?? {}));
  app.put<{ Params: { chapterId: string }; Body: { note?: unknown } }>('/reader/bookmarks/:chapterId', async (req) => setBookmark(req.ctx, userOf(req.ctx, req).id, req.params.chapterId, true, req.body ?? {}));
  app.delete<{ Params: { chapterId: string } }>('/reader/bookmarks/:chapterId', async (req) => setBookmark(req.ctx, userOf(req.ctx, req).id, req.params.chapterId, false));
  app.post<{ Body: any }>('/chapter-templates', async (req, reply) => reply.code(201).send(await createChapterTemplate(req.ctx, (req.body ?? {}) as Record<string, unknown>, userOf(req.ctx, req, 'edit'))));
  app.patch<{ Params: { chapterTemplateId: string }; Body: any }>('/chapter-templates/:chapterTemplateId', async (req) =>
    updateChapterTemplate(req.ctx, req.params.chapterTemplateId, (req.body ?? {}) as Record<string, unknown>, userOf(req.ctx, req, 'edit')));
  app.delete<{ Params: { chapterTemplateId: string } }>('/chapter-templates/:chapterTemplateId', async (req, reply) => {
    await deleteChapterTemplate(req.ctx, req.params.chapterTemplateId, userOf(req.ctx, req, 'edit'));
    return reply.code(204).send();
  });
  // Anleitungs-Check als Freigabebedingung (ADR-057): lesen für alle, ändern nur Administration
  app.get('/guidance/settings', async (req) => (userOf(req.ctx, req), getGuidanceSettings(req.ctx)));
  app.put<{ Body: any }>('/guidance/settings', async (req) => updateGuidanceSettings(req.ctx, req.body ?? {}, userOf(req.ctx, req, 'admin')));
  // Rückmeldungen aus der Leseransicht (ADR-054): abgeben mit Leserecht, bearbeiten mit Bearbeitungsrecht
  app.post<{ Params: { chapterId: string }; Body: any }>('/chapters/:chapterId/feedback', async (req, reply) =>
    reply.code(201).send(await submitFeedback(req.ctx, req.params.chapterId, req.body ?? {}, userOf(req.ctx, req))));
  app.get<{ Querystring: { status?: string; chapterId?: string } }>('/feedback', async (req) => (userOf(req.ctx, req), listFeedback(req.ctx, req.query)));
  app.get('/feedback/summary', async (req) => (userOf(req.ctx, req), feedbackSummary(req.ctx)));
  app.patch<{ Params: { feedbackId: string }; Body: any }>('/feedback/:feedbackId', async (req) => updateFeedback(req.ctx, req.params.feedbackId, req.body ?? {}, userOf(req.ctx, req, 'edit')));
  // Auswertung der Rückmeldungen (ADR-058)
  app.get<{ Querystring: { days?: string } }>('/feedback/insights', async (req) => (userOf(req.ctx, req), feedbackInsights(req.ctx, { days: Number(req.query.days) || undefined })));
  app.post<{ Params: { feedbackId: string }; Body: any }>('/feedback/:feedbackId/task', async (req, reply) =>
    reply.code(201).send(await feedbackToTask(req.ctx, req.params.feedbackId, req.body ?? {}, userOf(req.ctx, req, 'edit'))));
  // Wöchentliche Übersicht (ADR-064): Einstellung (Administration), Vorschau für die angemeldete Person, sofort senden
  app.get('/digest/settings', async (req) => (userOf(req.ctx, req), getDigestSettings(req.ctx)));
  app.put<{ Body: any }>('/digest/settings', async (req) => updateDigestSettings(req.ctx, req.body ?? {}, userOf(req.ctx, req, 'admin')));
  app.get('/digest/preview', async (req) => buildDigest(req.ctx, userOf(req.ctx, req).id));
  app.post('/digest/send', async (req) => (userOf(req.ctx, req, 'admin'), sendDigests(req.ctx, { force: true })));
}
