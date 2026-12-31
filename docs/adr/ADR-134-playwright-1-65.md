# ADR-134 Playwright 1.65 und Barrierefreiheitsprüfung mit axe 4.14

**Status:** akzeptiert, umgesetzt in Etappe 130 (ersetzt die vorübergehende Festlegung der CI auf Ubuntu 24.04 aus Etappe 106)

## Kontext
GitHubs `ubuntu-latest` ist Ubuntu 26.04; Playwright 1.56 konnte dort keinen Browser installieren, die CI war deshalb auf `ubuntu-24.04` festgelegt.

## Entscheidung
- E2E-Tests mit `@playwright/test` 1.65.2 (unterstützt Ubuntu 26.04) und `@axe-core/playwright` 4.14; die CI läuft wieder auf `ubuntu-latest`.
- axe 4.14 prüft zusätzlich *label-content-name-mismatch* (WCAG 2.5.3): Der zugängliche Name eines Bedienelements muss seine sichtbare Beschriftung enthalten. Zwei Stellen wurden angepasst („Notiz speichern: …“, „… übersetzen“ statt „… bearbeiten“ bei fehlender FAQ-Übersetzung).
- Tests prüfen Ergebnisse bevorzugt am Zustand der Seite statt an kurzlebigen Hinweisen.

## Konsequenzen
- CI ohne Sonderfestlegung des Betriebssystems; strengere Barrierefreiheitsprüfung.
