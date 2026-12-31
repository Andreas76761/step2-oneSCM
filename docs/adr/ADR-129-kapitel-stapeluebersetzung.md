# ADR-129 Kapitel als Stapel übersetzen

**Status:** akzeptiert, umgesetzt in Etappe 129 (erweitert ADR-020, ADR-124)

## Kontext
Kapitelübersetzungen wurden je Kapitel und Sprache einzeln angelegt und per KI vorübersetzt. Für ein neues Projekt mit vielen Kapiteln oder nach einer Freigaberunde mit vielen neuen deutschen Fassungen bedeutete das viele gleiche Klicks.

## Entscheidung
- **Auftrag je Sprache** (`POST /translation-batches`, Berechtigung edit): wählt alle freigegebenen Kapitel, deren **aktuelle** deutsche Freigabe in der Sprache noch keine Übersetzung hat – fehlend oder nur veraltet übersetzt. Bestehende Entwürfe und Freigaben der aktuellen Fassung bleiben unberührt.
- **Hintergrundjob** `chapter-translate-batch` (Tabelle `chapter_translation_batches`, Migration 036) wie die FAQ-Stapelübersetzung (ADR-124): je Kapitel wird die Übersetzung angelegt und direkt im Auftrag vorübersetzt (Absätze und Titel, Satz-Zuordnung, Prüfbefunde; Absätze mit personenbezogenen Daten gehen nicht an externe KI-Dienste). Fortschritt, Zähler *vollständig übersetzt*, *mit Prüfbefund oder offenen Absätzen*, *übersprungen*, *fehlgeschlagen*, Abbruch, Fortsetzung ab der letzten Position. Je Projekt und Sprache höchstens ein laufender Auftrag.
- **Vorschau** (`GET /translation-batches/preview`): Zahl und Liste der Kapitel, getrennt nach fehlend und veraltet.
- **Freigabe unverändert** je Kapitel und Sprache (alle Absätze übersetzt, keine Prüfbefunde, Titel, Kommentar).
- **Ergebnis-Hinweis** an die auftraggebende Person mit Link `/uebersetzungen?sprache=…`; die Karte „Kapitel als Stapel übersetzen“ auf der Seite „Übersetzungen“ zeigt Vorschau, Fortschritt und das letzte Ergebnis.

## Konsequenzen
- Ein neues Sprachprojekt ist mit einem Klick vorübersetzt; die Qualitätssicherung bleibt bei der Freigabe je Kapitel.
