-- Etappe 29: Übersetzungswunsch mit Termin (ADR-086) – optional „benötigt bis“ (Datum JJJJ-MM-TT)
ALTER TABLE translation_requests ADD COLUMN needed_by TEXT;
