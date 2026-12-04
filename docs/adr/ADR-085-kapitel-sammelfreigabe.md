# ADR-085 Sammelfreigabe von Kapitelübersetzungen

**Status:** akzeptiert, umgesetzt in Etappe 29 (erweitert ADR-020, ADR-083, ADR-084)

## Kontext
Nach einer Kapitel-Stapelübersetzung (ADR-083) lagen viele Entwürfe vor, die einzeln geöffnet und mit Kommentar freigegeben werden mussten.

## Entscheidung
- **Prüfliste je Sprache** (`GET /translations/approvable`, Berechtigung approve): alle Entwürfe der aktuellen deutschen Fassung mit Stand (übersetzte Absätze, Prüfbefunde, Titel) und einem Grund, falls die angemeldete Person sie nicht im Stapel freigeben kann: *nicht vollständig übersetzt*, *Prüfbefund*, *Titel fehlt*, *eigene Bearbeitung*.
- **Sammelfreigabe** (`POST /translations/approve` mit `language`, 1–200 `translationIds` und Pflicht-`comment`): jede Übersetzung durchläuft die Regeln der Einzelfreigabe; nicht freigebbare werden mit Begründung gemeldet.
- **Vier-Augen-Prinzip im Stapel:** Wer eine Übersetzung angelegt, den KI-Lauf ausgelöst oder einen Absatz bearbeitet hat, gibt sie nicht im Stapel frei. Die Einzelfreigabe bleibt unverändert; im Stapel wird weniger einzeln hingesehen, daher die strengere Regel.
- **Oberfläche:** Karte „Kapitelübersetzungen freigeben“ auf der Seite „Übersetzungen“ – freigebbare Einträge vorausgewählt, Kommentar Pflicht, Freigabe erst nach dem Laden der gewählten Sprache und in Teilen zu je 200.

## Konsequenzen
- Schnelle Freigabe vieler Kapitel; die inhaltlichen Prüfregeln gelten unverändert.
