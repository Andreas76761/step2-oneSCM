-- Etappe 131: tatsächliche KI-Nutzung und Schätzung je Stapelauftrag (ADR-136); Termin-Erinnerung je Wunsch (ADR-135)
ALTER TABLE chapter_translation_batches ADD COLUMN input_tokens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE chapter_translation_batches ADD COLUMN output_tokens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE chapter_translation_batches ADD COLUMN estimate TEXT;
ALTER TABLE faq_translation_batches ADD COLUMN input_tokens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE faq_translation_batches ADD COLUMN output_tokens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE faq_translation_batches ADD COLUMN estimate TEXT;
ALTER TABLE rewrite_batches ADD COLUMN estimate TEXT;
-- Termin, für den zuletzt erinnert wurde (je Kapitel und Sprache höchstens einmal je Termin)
ALTER TABLE translation_request_notices ADD COLUMN reminded_for TEXT;
