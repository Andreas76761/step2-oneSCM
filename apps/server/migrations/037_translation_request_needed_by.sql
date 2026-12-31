-- Etappe 130: Übersetzungswunsch mit Termin (ADR-132) – optional „benötigt bis“ (Datum JJJJ-MM-TT)
ALTER TABLE translation_requests ADD COLUMN needed_by TEXT;
