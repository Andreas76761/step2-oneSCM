# ADR-130 Sammelfreigabe übersetzter häufiger Fragen

**Status:** akzeptiert, umgesetzt in Etappe 129 (erweitert ADR-077, ADR-124)

## Kontext
Nach einer Stapelübersetzung (ADR-124) lagen viele FAQ-Entwürfe vor, die einzeln aufgeklappt und freigegeben werden mussten.

## Entscheidung
- **Prüfliste je Sprache** (`GET /faq/translations/approvable`, Berechtigung approve): alle aktuellen Entwürfe mit deutscher Frage, Übersetzung und – aufklappbar – beiden Antworten nebeneinander. Je Eintrag steht, ob die angemeldete Person ihn freigeben darf: nicht bei Prüfbefunden und nicht bei eigener letzter Bearbeitung (Vier-Augen-Prinzip).
- **Sammelfreigabe** (`POST /faq/translations/approve` mit `language` und 1–200 `faqIds`): jeder Eintrag wird einzeln mit allen Regeln der Einzelfreigabe freigegeben; nicht freigebbare werden mit Begründung zurückgemeldet, die übrigen trotzdem freigegeben.
- **Oberfläche:** Karte „Übersetzungen freigeben“ unter Stammdaten › FAQ für Personen mit Freigaberecht – freigebbare Einträge sind vorausgewählt, gesperrte zeigen den Grund.

## Konsequenzen
- Schnelle Freigabe vieler Übersetzungen, ohne die Prüfregeln aufzuweichen.
