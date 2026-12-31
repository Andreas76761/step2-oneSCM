# ADR-136 Tatsächliche KI-Nutzung und Aufwandsvorschau der Umformulierung

**Status:** akzeptiert, umgesetzt in Etappe 131 (erweitert ADR-133, ADR-044)

## Kontext
Seit Etappe 130 schätzen die Stapelübersetzungen ihren Aufwand vor dem Start. Ob die Schätzung stimmte, blieb offen; für die KI-Umformulierung ganzer Kapitel und die KI-Stapelkorrektur des Schreibstils gab es keine Vorschau.

## Entscheidung
- **Tatsächliche Nutzung:** Kapitel- und FAQ-Stapelübersetzungen summieren die Token laut Anbieter (`input_tokens`, `output_tokens`, Migration 038); die Schätzung beim Start wird am Auftrag gespeichert (`estimate`). Die Aufträge liefern `usage` (Token, Kosten bei Preisangaben) und `estimate`; die Oberfläche zeigt „Verbrauch: … (geschätzt: …) · Kosten …“ unter dem letzten Auftrag. Die KI-Umformulierung ganzer Kapitel speichert ebenfalls ihre Schätzung und zeigt den Verbrauch so an.
- **Vorschau der Umformulierung:** `GET /chapter-versions/{id}/rewrite-jobs/preview` (geeignete Absätze; der Prompt enthält Absatz und Quelltexte, daher doppelte Zeichenzahl und 400 Token fester Anteil je Aufruf) und `GET /style/chapter-versions/{id}/rewrite-estimate` (umformulierbare, nicht gesperrte Absätze ohne Bild; 300 Token je Aufruf).
- Der Demo-Anbieter meldet bei Übersetzungen einen geschätzten Verbrauch, damit die Anzeige auch ohne echten Dienst Werte zeigt.

## Konsequenzen
- Schätzung und Wirklichkeit stehen nebeneinander; die Faustregeln lassen sich an echten Daten prüfen.
