// Mehrsprachigkeit (ADR-020)
import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../context.js';
import {
  approveTranslation, createTranslation, editTranslationBlock, exportTranslation, getTranslation, languageInfo, listTranslations, projectLanguages, setTranslationTitle, startMachineTranslation,
} from '../services/translations.js';
import { listTranslationRequests } from '../services/translationRequests.js';
import {
  approvableTranslations, approveTranslations, cancelChapterBatch, chapterBatchPreview, getChapterBatch, listChapterBatches, startChapterBatch,
} from '../services/chapterTranslationBatches.js';
import { userOf } from './helpers.js';

export function translationRoutes(app: FastifyInstance, _ctx: Ctx) {
  app.get('/languages', async (req) => (userOf(req.ctx, req), { ...languageInfo(), projectLanguages: await projectLanguages(req.ctx) }));
  // gewünschte Übersetzungen aus der Leseransicht, meistgewünschte zuerst (ADR-075)
  app.get<{ Querystring: { all?: string; language?: string; due?: string } }>('/translation-requests', async (req) => (userOf(req.ctx, req),
    listTranslationRequests(req.ctx, req.query.all === 'true', { language: req.query.language || undefined, due: (req.query.due || undefined) as any })));
  // Kapitel als Stapel übersetzen (ADR-129)
  app.get<{ Querystring: { language?: string } }>('/translation-batches', async (req) => (userOf(req.ctx, req), listChapterBatches(req.ctx, req.query.language || undefined)));
  app.get<{ Querystring: { language?: string } }>('/translation-batches/preview', async (req) => (userOf(req.ctx, req), chapterBatchPreview(req.ctx, req.query.language)));
  app.post<{ Body: { language?: string } }>('/translation-batches', async (req, reply) => {
    const b = await startChapterBatch(req.ctx, req.body ?? {}, userOf(req.ctx, req, 'edit'));
    return reply.code(202).send(b);
  });
  app.get<{ Params: { batchId: string } }>('/translation-batches/:batchId', async (req) => (userOf(req.ctx, req), getChapterBatch(req.ctx, req.params.batchId)));
  app.post<{ Params: { batchId: string } }>('/translation-batches/:batchId/cancel', async (req) => cancelChapterBatch(req.ctx, req.params.batchId, userOf(req.ctx, req, 'edit')));
  // Sammelfreigabe je Sprache (ADR-131)
  app.get<{ Querystring: { language?: string } }>('/translations/approvable', async (req) => approvableTranslations(req.ctx, req.query.language, userOf(req.ctx, req, 'approve')));
  app.post<{ Body: any }>('/translations/approve', async (req) => approveTranslations(req.ctx, req.body ?? {}, userOf(req.ctx, req, 'approve')));
  app.get<{ Querystring: { chapterId?: string } }>('/translations', async (req) => (userOf(req.ctx, req), listTranslations(req.ctx, req.query.chapterId)));
  app.post<{ Body: { chapterId?: string; language?: string } }>('/translations', async (req, reply) => {
    const user = userOf(req.ctx, req, 'edit');
    reply.code(201);
    return createTranslation(req.ctx, req.body ?? {}, user.id);
  });
  app.get<{ Params: { translationId: string } }>('/translations/:translationId', async (req) => (userOf(req.ctx, req), getTranslation(req.ctx, req.params.translationId)));
  app.patch<{ Params: { translationId: string }; Body: { title?: string } }>('/translations/:translationId', async (req) => {
    const user = userOf(req.ctx, req, 'edit');
    return setTranslationTitle(req.ctx, req.params.translationId, req.body?.title, user.id);
  });
  app.post<{ Params: { translationId: string } }>('/translations/:translationId/machine', async (req, reply) => {
    const user = userOf(req.ctx, req, 'edit');
    reply.code(202);
    return startMachineTranslation(req.ctx, req.params.translationId, user.id);
  });
  app.patch<{ Params: { translationBlockId: string }; Body: { text?: string } }>('/translation-blocks/:translationBlockId', async (req) => {
    const user = userOf(req.ctx, req, 'edit');
    return editTranslationBlock(req.ctx, req.params.translationBlockId, req.body ?? {}, user.id);
  });
  app.post<{ Params: { translationId: string }; Body: { comment?: string } }>('/translations/:translationId/approve', async (req) => {
    const user = userOf(req.ctx, req, 'approve');
    return approveTranslation(req.ctx, req.params.translationId, req.body ?? {}, user.id);
  });
  app.get<{ Params: { translationId: string }; Querystring: { format?: string } }>('/translations/:translationId/export', async (req, reply) => {
    userOf(req.ctx, req);
    const f = await exportTranslation(req.ctx, req.params.translationId, req.query.format ?? 'md');
    reply.header('Content-Type', f.type).header('Content-Disposition', `attachment; filename="${f.fileName}"`);
    return f.data;
  });
}
