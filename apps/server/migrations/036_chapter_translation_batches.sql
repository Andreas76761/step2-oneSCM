-- Etappe 129: Kapitel als Stapel übersetzen (ADR-129) – je Projekt und Sprache ein Hintergrundauftrag
CREATE TABLE chapter_translation_batches (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  language TEXT NOT NULL,
  status TEXT NOT NULL,                  -- queued | processing | completed | cancelled | failed
  total INTEGER NOT NULL DEFAULT 0,
  done INTEGER NOT NULL DEFAULT 0,
  translated INTEGER NOT NULL DEFAULT 0, -- Entwurf vollständig übersetzt, ohne Prüfbefund
  flagged INTEGER NOT NULL DEFAULT 0,    -- Entwurf mit Prüfbefund oder unübersetzten Absätzen
  skipped INTEGER NOT NULL DEFAULT 0,    -- inzwischen übersetzt oder ohne freigegebene Fassung
  failed INTEGER NOT NULL DEFAULT 0,
  chapter_ids TEXT NOT NULL DEFAULT '[]', -- beim Start ausgewählte Kapitel (ohne Übersetzung der aktuellen Freigabe)
  translation_ids TEXT NOT NULL DEFAULT '[]', -- angelegte Übersetzungen
  error TEXT,
  cancel_requested INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE INDEX idx_chapter_translation_batches_project ON chapter_translation_batches (project_id, created_at);
CREATE UNIQUE INDEX uq_chapter_translation_batches_active ON chapter_translation_batches (project_id, language) WHERE status IN ('queued', 'processing');
