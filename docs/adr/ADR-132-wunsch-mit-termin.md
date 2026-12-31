# ADR-132 Übersetzungswunsch mit Termin

**Status:** akzeptiert, umgesetzt in Etappe 130 (erweitert ADR-075, ADR-125, ADR-126)

## Kontext
Übersetzungswünsche ließen sich bisher nur nach Anzahl ordnen. Ein Wunsch für eine Schulung in zwei Wochen ging zwischen vielen Wünschen ohne Eile unter.

## Entscheidung
- **Optionaler Termin „benötigt bis“** (`neededBy`, JJJJ-MM-TT; Spalte `translation_requests.needed_by`, Migration 037): frühestens heute, höchstens zwei Jahre im Voraus. In der Leseransicht als Datumsfeld im Wunschformular, beschriftet in der Lesesprache. Ein erneuter Wunsch derselben Person ersetzt ihren Termin.
- **Redaktion:** je Kapitel und Sprache gilt der früheste Termin. Wünsche mit Termin stehen oben (frühester zuerst), danach die meistgewünschten. Ein Termin in der Vergangenheit ohne aktuelle Freigabe gilt als **überfällig** und wird hervorgehoben.
- Der erste Hinweis an die Redaktion nennt den Termin; die **Wochenübersicht** (ADR-126) zählt Wünsche mit überschrittenem Termin.

## Konsequenzen
- Dringende Übersetzungen werden sichtbar, ohne die Zählung nach Anzahl aufzugeben.
