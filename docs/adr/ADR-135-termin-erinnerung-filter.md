# ADR-135 Termin-Erinnerung und Filter der Übersetzungswünsche

**Status:** akzeptiert, umgesetzt in Etappe 131 (erweitert ADR-132)

## Kontext
Seit Etappe 130 tragen Übersetzungswünsche einen optionalen Termin. Die Redaktion sah ihn nur, wenn sie die Seite „Übersetzungen“ öffnete; in langen Listen ließen sich dringende Wünsche schwer herausfiltern.

## Entscheidung
- **Erinnerung:** Ein stündlicher Hintergrundjob (`translation-reminders`, wie die Planungserinnerung) prüft alle Wünsche mit Termin. Liegt der früheste Termin je Kapitel und Sprache innerhalb des Vorlaufs (`TRANSLATION_REMINDER_DAYS`, Standard 3 Tage) oder ist er überschritten und die Übersetzung der aktuellen Fassung noch nicht freigegeben, erhält die Redaktion (Autor/Einreicher der neuesten Fassung, sonst alle mit Bearbeitungsrecht) einen Hinweis im Kapitel – „Übersetzungstermin naht“ bzw. „… überschritten“.
- **Einmal je Termin:** `translation_request_notices.reminded_for` (Migration 038) hält den Termin fest, für den erinnert wurde. Ein neuer, früherer Termin erinnert erneut; erledigte Wünsche nie.
- **Filter:** `GET /translation-requests?language=&due=all|dated|overdue`; die Oberfläche filtert nach Sprache und Termin („mit Termin“, „überfällig (n)“). Der Link „überfällig“ in der Wochenübersicht öffnet die Liste direkt gefiltert (`/uebersetzungen?wuensche=ueberfaellig`).

## Konsequenzen
- Dringende Übersetzungen gehen nicht mehr unter; je Termin genau ein Hinweis, kein Spam.
