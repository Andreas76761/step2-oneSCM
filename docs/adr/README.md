# ADR-Liste

| ADR | Titel | Status |
|---|---|---|
| [ADR-001](ADR-001-monorepo-typescript.md) | Monorepo mit React + TypeScript und Node.js + TypeScript | akzeptiert |
| [ADR-002](ADR-002-fastify.md) | Fastify als HTTP-Framework, Fehler als `application/problem+json` | akzeptiert |
| [ADR-003](ADR-003-datenbank.md) | SQLite für Demo/Test, PostgreSQL für Produktion, dialektneutrale Migrationen | akzeptiert, umgesetzt |
| [ADR-004](ADR-004-unveraenderlichkeit.md) | Unveränderliche Ursprungstexte und append-only Versionierung | akzeptiert |
| [ADR-005](ADR-005-markdown-parser.md) | Eigener, nicht ausführender Markdown-Struktur-Parser | akzeptiert |
| [ADR-006](ADR-006-aehnlichkeit.md) | Austauschbare Ähnlichkeits-Engine, TF-IDF-Kosinus | akzeptiert (E-05) |
| [ADR-007](ADR-007-extraktiver-generator.md) | Extraktiver Kapitelgenerator, LLM nur optional hinter Schnittstelle | akzeptiert (E-09) |
| [ADR-008](ADR-008-jobs-storage.md) | Persistente Jobqueue und Object-Store (Dateisystem oder S3-kompatibel) | akzeptiert, umgesetzt |
| [ADR-009](ADR-009-berechtigungen.md) | Trennung fachlicher Rollen und technischer Berechtigungen | akzeptiert (E-03, E-15) |
| [ADR-010](ADR-010-traceability.md) | Traceability aus OpenAPI `x-requirements` und Test-Registry | akzeptiert |
| [ADR-011](ADR-011-oidc.md) | Anmeldung über OpenID Connect (Bearer-JWT, PKCE in der UI) | akzeptiert, umgesetzt |
| [ADR-012](ADR-012-export-rendering.md) | Sicherer Export als HTML (marked, escaped) und PDF (pdfmake) | akzeptiert, umgesetzt |
| [ADR-013](ADR-013-ki-umformulierung.md) | KI-gestützte Umformulierung als Vorschlag mit Quellenbindung je Satz | akzeptiert, umgesetzt (E-16; Kapitel-Aufträge in Etappe 6) |
| [ADR-014](ADR-014-mandanten.md) | Mandanten/Projekte mit Mitgliedschaften und Mandantentrennung | akzeptiert, umgesetzt |
| [ADR-015](ADR-015-betrieb.md) | Betrieb: Health, Metriken, Rate-Limiting, Backup/Restore, Lasttest | akzeptiert, umgesetzt |
| [ADR-016](ADR-016-barrierefreiheit.md) | Barrierefreiheit (WCAG 2.2 AA) und responsive Oberfläche | akzeptiert, umgesetzt |
| [ADR-017](ADR-017-semantische-suche.md) | Semantische Suche und hybride Analyse mit Embeddings | akzeptiert, umgesetzt |
| [ADR-018](ADR-018-releases.md) | Handbuch-Releases und statische Online-Hilfe | akzeptiert, umgesetzt |
| [ADR-019](ADR-019-kollaboration.md) | Kollaboration: Kommentare, Aufgaben, Benachrichtigungen | akzeptiert, umgesetzt |
| [ADR-020](ADR-020-mehrsprachigkeit.md) | Mehrsprachigkeit mit Satz-Zuordnung und Freigabe je Sprache | akzeptiert, umgesetzt |
| [ADR-021](ADR-021-mehrsprachige-releases.md) | Mehrsprachige Releases mit Sprachumschalter und Rückfall auf Deutsch | akzeptiert, umgesetzt |
| [ADR-022](ADR-022-fremdsysteme.md) | Import aus Confluence-/HTML-Export, Word und Git-Repositories | akzeptiert, umgesetzt |
| [ADR-023](ADR-023-analytik.md) | Analytik: Kennzahlen-Zeitreihen, Freigabedauer, Projektbericht, BI-Export | akzeptiert, umgesetzt |
| [ADR-024](ADR-024-vektorindex.md) | Vektorindex: exakt, HNSW im Speicher oder pgvector | akzeptiert, umgesetzt |
| [ADR-025](ADR-025-mehrstufige-freigabe.md) | Mehrstufige Freigabe mit Vier-Augen-Prinzip, Fristen und Eskalation | akzeptiert, umgesetzt |
| [ADR-026](ADR-026-assistent.md) | Handbuch-Assistent: Antworten nur aus freigegebenen Absätzen mit Quellen | akzeptiert, umgesetzt |
| [ADR-027](ADR-027-betrieb-skalierung.md) | Betrieb & Performance: Import, Helm, OpenTelemetry, verteilte Rate-Limits | akzeptiert, umgesetzt |
| [ADR-028](ADR-028-integrationen.md) | Integrationen & API: API-Tokens, signierte Webhooks, Push-Webhooks, Confluence Cloud | akzeptiert, umgesetzt |
| [ADR-029](ADR-029-bilder-medien.md) | Bilder & Medien: inhaltsadressiert, Alternativtext als Pflicht, in allen Ausgaben | akzeptiert, umgesetzt |
| [ADR-030](ADR-030-kontexthilfe.md) | Kontexthilfe für oneSCM: Kontext-IDs, Deep-Links, Hilfe-Widget | akzeptiert, umgesetzt |
| [ADR-031](ADR-031-release-pipeline.md) | Release-Pipeline: GHCR-Image, SBOM, cosign, Helm-OCI, Release-Notes | akzeptiert, umgesetzt |
| [ADR-032](ADR-032-stammdaten-gliederungen.md) | Stammdaten und Gliederungen je Variante, einklappbare Navigation | akzeptiert, umgesetzt |
| [ADR-033](ADR-033-draft-manual.md) | Draft Manual: Zuordnung von Schnipseln, Kennzeichnung von Dopplungen, Lücken, Widersprüchen, Warnungen | akzeptiert, umgesetzt |
| [ADR-034](ADR-034-handbuch-varianten.md) | Handbuch-Varianten: vom Draft Manual zu Freigabe, Export und Veröffentlichung mit Verzeichnissen | akzeptiert, umgesetzt |
| [ADR-035](ADR-035-bedienkomfort.md) | Bedienkomfort: Drag & Drop, Gliederungsvergleich, globale Suche, Darstellung, mobile Ansicht | akzeptiert, umgesetzt |
| [ADR-036](ADR-036-betrieb-pflege.md) | Betrieb & Pflege: entfernte Quelldateien, bereinigtes SVG, Stammdaten-Import, Erinnerungen | akzeptiert, umgesetzt |
| [ADR-037](ADR-037-varianten-synchronisieren.md) | Varianten synchronisieren: Abgleich mit Blueprint, Schnipsel und fehlende Einträge übernehmen | akzeptiert, umgesetzt |
| [ADR-038](ADR-038-layout-word.md) | Firmen-Layout für PDF, HTML, Online-Hilfe; Word-Export mit Formatvorlagen | akzeptiert, umgesetzt |
| [ADR-039](ADR-039-volltextsuche.md) | Volltextsuche mit Suchindex (SQLite FTS5, PostgreSQL tsvector) | akzeptiert, umgesetzt |
| [ADR-040](ADR-040-schreibstil.md) | Schreibstil: Regelprüfung, gelb markierte Sätze, Umformulierung und Präsens | akzeptiert, umgesetzt |
| [ADR-041](ADR-041-bilder-aus-text.md) | Bilder aus Text: ASCII-Bild, Klickstrecke, Prozessbild, Infografik | akzeptiert, umgesetzt |
| [ADR-042](ADR-042-bilder-word-werkstatt.md) | Bilder in Word und Werkstatt, Screenshots markieren, Diagramme nachbearbeiten und als Vorlage speichern | akzeptiert, umgesetzt |
| [ADR-043](ADR-043-schreibstil-werkstatt.md) | Schreibstil in der Werkstatt, Stilwert je Kapitel, Stapelkorrektur | akzeptiert, umgesetzt |
| [ADR-044](ADR-044-stilregeln-ki-stapel.md) | Eigene Stilregeln je Projekt, KI-Stapelumformulierung, Suchgewichtung | akzeptiert, umgesetzt |
| [ADR-045](ADR-045-benutzerverwaltung.md) | Benutzerverwaltung: anlegen, sperren, Projektzugriffe | akzeptiert, umgesetzt |
| [ADR-046](ADR-046-screenshot-editor.md) | Screenshot-Editor: Pfeile, Textfelder, Unschärfe | akzeptiert, umgesetzt |
| [ADR-047](ADR-047-rollenvorlagen-stilregeln-austausch.md) | Rollenvorlagen; Stilregeln exportieren, importieren, aus Projekten übernehmen | akzeptiert, umgesetzt |
| [ADR-048](ADR-048-stilwert-verlauf.md) | Stilwert-Verlauf je Kapitel und Projekt | akzeptiert, umgesetzt |
| [ADR-049](ADR-049-screenshot-zuschnitt-lupe.md) | Screenshot-Editor: Zuschneiden, Lupe, Verschieben | akzeptiert, umgesetzt |
| [ADR-050](ADR-050-stilregel-bibliotheken.md) | Stilregel-Bibliotheken für mehrere Projekte | akzeptiert, umgesetzt |
| [ADR-051](ADR-051-anleitungs-check.md) | Anleitungs-Check: Leserfreundlichkeit je Kapitel | akzeptiert, umgesetzt |
| [ADR-052](ADR-052-kapitel-assistent.md) | Kapitel-Assistent: geführte Erstellung mit Vorschlägen aus Quellen | akzeptiert, umgesetzt |
| [ADR-053](ADR-053-einfache-oberflaeche.md) | Einfache Oberfläche: Startseite und Menü nach Arbeitsablauf | akzeptiert, umgesetzt |
| [ADR-054](ADR-054-leseransicht-rueckmeldungen.md) | Leseransicht und Rückmeldungen von Lesern | akzeptiert, umgesetzt |
| [ADR-055](ADR-055-kapitelvorlagen.md) | Kapitelvorlagen im Assistenten, Platzhalter-Prüfung | akzeptiert, umgesetzt |
| [ADR-056](ADR-056-einfuehrung.md) | Einführung beim ersten Start | akzeptiert, umgesetzt |
| [ADR-057](ADR-057-check-vor-freigabe.md) | Anleitungs-Check vor der Freigabe (optional als Bedingung) | akzeptiert, umgesetzt |
| [ADR-058](ADR-058-rueckmeldungen-auswerten.md) | Rückmeldungen auswerten, Aufgabe aus Rückmeldung | akzeptiert, umgesetzt |
| [ADR-059](ADR-059-eigene-kapitelvorlagen.md) | Eigene Kapitelvorlagen je Projekt | akzeptiert, umgesetzt |
| [ADR-060](ADR-060-druckansicht.md) | Druck- und PDF-Ansicht des Handbuchs | akzeptiert, umgesetzt |
| [ADR-061](ADR-061-online-hilfe-rueckmeldung.md) | Rückmeldungen in der Online-Hilfe (anonym, geschützt) | akzeptiert, umgesetzt |
| [ADR-062](ADR-062-vorlagen-bearbeiten.md) | Eigene Kapitelvorlagen vollständig bearbeiten | akzeptiert, umgesetzt |
| [ADR-063](ADR-063-druck-deckblatt.md) | Druck mit Deckblatt und Seitenzahlen | akzeptiert, umgesetzt |
| [ADR-064](ADR-064-wochenuebersicht.md) | Wöchentliche Übersicht für die Redaktion | akzeptiert, umgesetzt |
| [ADR-065](ADR-065-druck-variante-rolle.md) | Druck je Variante und Rolle im Firmen-Layout | akzeptiert, umgesetzt |
| [ADR-066](ADR-066-suche-glossar-lesen.md) | Suche und Glossar in der Leseransicht | akzeptiert, umgesetzt |
| [ADR-067](ADR-067-vorlagen-teilen.md) | Kapitelvorlagen duplizieren, exportieren und importieren | akzeptiert, umgesetzt |
| [ADR-068](ADR-068-schnelles-laden.md) | Schnelles Laden: Code-Splitting, vorkomprimierte Dateien, Caching | akzeptiert, umgesetzt |
| [ADR-069](ADR-069-siehe-auch-faq.md) | „Siehe auch“ und passende häufige Fragen | akzeptiert, umgesetzt |
| [ADR-070](ADR-070-lesezeichen-verlauf.md) | Lesezeichen und Verlauf in der Leseransicht | akzeptiert, umgesetzt |
| [ADR-071](ADR-071-sprachen-beim-lesen.md) | Sprachen beim Lesen | akzeptiert, umgesetzt |
| [ADR-072](ADR-072-siehe-auch-druck-hilfe.md) | „Siehe auch“ und FAQ im Druck und in der Online-Hilfe | akzeptiert, umgesetzt |
| [ADR-073](ADR-073-lesezeichen-notizen.md) | Lesezeichen mit eigenen Notizen | akzeptiert, umgesetzt |
| [ADR-074](ADR-074-leseransicht-mehrsprachig.md) | Beschriftungen der Leseransicht in der Lesesprache | akzeptiert, umgesetzt |
| [ADR-075](ADR-075-uebersetzung-anfordern.md) | Übersetzung aus der Leseransicht anfordern | akzeptiert, umgesetzt |
| [ADR-076](ADR-076-notiz-im-kapitel.md) | Notizen direkt im Kapitel | akzeptiert, umgesetzt |
| [ADR-077](ADR-077-faq-uebersetzen.md) | Häufige Fragen übersetzen | akzeptiert, umgesetzt |
| [ADR-078](ADR-078-weitere-sprachen.md) | Alle Projektsprachen vollständig beschriftet | akzeptiert, umgesetzt |
| [ADR-079](ADR-079-onescm-metadaten.md) | oneSCM_Metadaten: Labels, Chunks und gespeicherte Fragen und Antworten | akzeptiert, umgesetzt |
| [ADR-080](ADR-080-katalog-onescm-datenschutz.md) | Labelkatalog nach echtem oneSCM, erweiterte Datenschutzprüfung | akzeptiert, umgesetzt |
| [ADR-081](ADR-081-jira-update-zugriff.md) | Jira-Import als Datei, Update-Eingang, Zugriffsmatrix | akzeptiert, umgesetzt |
| [ADR-082](ADR-082-zuordnung-domaene-ordner.md) | Zuordnung Domäne → Gliederungspunkt → Ordner, Menüpunkte Contract Management 3.1–3.5 | akzeptiert, umgesetzt |
| [ADR-083](ADR-083-releaseletter-lektorat.md) | Releaseletter und Release-Abgleich aus Jira-Tickets, Warnhinweis-Schema, Übersetzungsprüfung, feste Übersetzungen | akzeptiert, umgesetzt |
| [ADR-084](ADR-084-gliederung-wissen.md) | Gliederungs-Vorschlag je Chunk, Kapitel ↔ Quellen, Wissensnotizen, Ausschlussliste, Zielkapitel je Dopplung | akzeptiert, umgesetzt |
| [ADR-085](ADR-085-bilder-ausgabe.md) | Bildarchiv mit Bildnummer, Versionen und Platzhaltern; Quick Guide, One Pager, Lesefassung, Übergänge | akzeptiert, umgesetzt |
| [ADR-086](ADR-086-pptx-pdf-fundstellen.md) | PowerPoint und PDF einlesen, Fundstelle je Chunk, Bild → Gliederungsstelle aus dem Folientext | akzeptiert, umgesetzt |
| [ADR-087](ADR-087-teilstuecke-ueberschriften.md) | Teilstücke langer Chunks (300–800 Zeichen, 1 Satz Überlappung) und Quellen je Überschrift | akzeptiert, umgesetzt |
| [ADR-088](ADR-088-dubletten-formatuebergreifend.md) | Dubletten über alle Formate je Abschnitt, inkrementell nach jedem Import, Entscheidung führende Fassung / kein Duplikat | akzeptiert, umgesetzt |
| [ADR-089](ADR-089-fragen-alle-quellen.md) | Fragen über alle Quellen mit Belegen (hybride Suche, Top 20 → Top 6), erneut fragen, Export | akzeptiert, umgesetzt |
| [ADR-090](ADR-090-video-untertitel-ocr.md) | Video, Untertitel (Zeitmarke je Absatz), Standbilder bei Änderung mit rotem Rahmen, Texterkennung gescannter PDF-Seiten – nur lokale Werkzeuge | akzeptiert, umgesetzt |
| [ADR-091](ADR-091-antwortqualitaet.md) | Antwortqualität: Testfragen mit erwarteten Quellen, Prüfläufe mit Treffer@k, MRR, Beleg, Lückenfragen, Vergleich und Export | akzeptiert, umgesetzt |
| [ADR-092](ADR-092-punktmodell-befragung-deckung.md) | Punktmodell Muss/Soll im Anleitungs-Check (F-08), Expertenbefragung zu Wissenslücken (F-16), Deckungsmatrix der Bilder (F-30) | akzeptiert, umgesetzt |
| [ADR-093](ADR-093-varianten-klickstrecke.md) | Varianten einer Maske mit passender Fassung je Ausgabe (F-22), Klickstrecke aus Screenshots mit parallelen Wegen 3a/3b (F-24) | akzeptiert, umgesetzt |
| [ADR-094](ADR-094-leistung-installationspaket.md) | Leistung bei großen Beständen (Präfix-Filter für Dubletten, Zwischenspeicher für Wortstämme) und Installationspaket für Windows offline und Linux/macOS | akzeptiert, umgesetzt |
| [ADR-095](ADR-095-datenschutz-bild-labels.md) | Datenschutz im Bild (Namen, User-ID, Adresse, FIN verpixelt, an/aus, Original bleibt), mehrere Labels und Kapitel je Bild | akzeptiert, umgesetzt |
| [ADR-096](ADR-096-kapitelsteuerung-historie.md) | Kapitelanweisung je Kapitel und Unterkapitel mit Vorrang für Generator, KI, Check und Agenten; Kapitel ergänzen; Version „gültig ab“; Historie abgelöster Funktionen | akzeptiert, umgesetzt |
| [ADR-097](ADR-097-grammatik-sprachstil.md) | Hausregeln (Typografie, Zahlen, Produktname), Englisch und Sprache je Regel, erlaubte Begriffe, Lesbarkeit mit Sollwerten, „nicht übersetzen“, Bildunterschriften, Anweisung für Varianten | akzeptiert, umgesetzt |
| [ADR-098](ADR-098-pipeline-backlog-intern.md) | Pipeline (Jira-Tickets in Bearbeitung je Gliederung mit Erstelldatum, Stream, Produktionsdatum, vorab dokumentiert), Backlog, Intern (Testing, Reporting, Systeme, Migration, Rollout, Other) in App, Datenbank und Arbeitsordner | akzeptiert, umgesetzt |
| [ADR-099](ADR-099-rag-retrieval-v2.md) | RAG-Retrieval v2: deutsche Morphologie und Komposita, Abfrageerweiterung aus Terminologie, BM25 + Vektor per RRF, Relevanzschwelle mit Enthaltung, MMR; nDCG@6 im Prüflauf; lokale KI-/Embedding-Dienste | akzeptiert, umgesetzt |
| [ADR-100](ADR-100-triage-agenten.md) | Agent TRIAGE nach dem Einlesen: Pflichtlabels (Version, Status, Domäne, Rolle, Sprache, Sparte, Markt, Detaillevel, zu prüfen) und Kapitelzuordnung mit neuen Unterkapiteln „neu“; Detaillevel steuern die Kapitel; Inhalts-Dashboard; Agenten in der App mit ORCHESTRATOR und GOAL | akzeptiert, umgesetzt |
| [ADR-101](ADR-101-uebersetzung.md) | Übersetzung: Übersetzungsspeicher, weitere Prüfungen, Länderreview mit MQM, Glossar je Sprache, XLIFF 1.2/Excel, Rückübersetzung, de-CH/fr-CH, Rahmentexte je Sprache, Releaseletter DE↔EN, Hinweis auf Bildvarianten | akzeptiert, umgesetzt |
| [ADR-102](ADR-102-tonalitaet-tickets-releasevergleich.md) | Tonalität je Produktart und Rolle mit Prüfregel und KI-Ton, Ticket-Einstufung (genehmigt, in Prüfung, intern, Background), Releaseletter aus dem Projektvergleich, Zukunfts-Inhalte in Export und Release | akzeptiert, umgesetzt |
| [ADR-103](ADR-103-kapitelbewertung-fehlerliste.md) | Kapitelbewertung mit fünf Kriterien und Ampel, Plausibilität Text ↔ Quellen je Aussage (belegt, unbelegt, Widerspruch, fehlend), Fehlerliste in der App mit Abgleich FEHLERLISTE.csv | akzeptiert, umgesetzt |
| [ADR-104](ADR-104-aenderungsvorschlaege-word-lektorat.md) | Änderungsvorschläge: Word-Prüffassung mit „Fertig, wenn …“ zurücklesen, KI-Lektorat mit Wortvergleich, interne Kommentare nie im Export, Drei-Spalten-Ansicht | akzeptiert, umgesetzt |
| [ADR-105](ADR-105-textvarianten-pruefprofile.md) | Textvarianten je Kapitel (Endanwender, Fachtext, Kurzfassung ~¼, Exportprofil) und vier Prüferprofile (fachlich, Redaktion, Compliance, Endanwender) mit Wert, Ampel und optional lokalem KI-Dienst | akzeptiert, umgesetzt |
| [ADR-106](ADR-106-vorher-nachher-pptx-zwischenbilder.md) | Vorher/Nachher-Belege mit Schieberegler und Gegenüberstellung, Ausgabe als PowerPoint, Klickstrecke als BPMN 2.0, Zwischenbilder kurzer Zustände aus Videos | akzeptiert, umgesetzt |
| [ADR-107](ADR-107-textbausteine-uebersicht.md) | Textbausteine (Single Sourcing) mit Fassungen, Verwendung und Aktualisieren in Entwürfen; Zwischenspeicher der Übersicht oneSCM_Metadaten | akzeptiert, umgesetzt |
| [ADR-108](ADR-108-languagetool-ansprechperson-markt.md) | Lokale Grammatikprüfung mit LanguageTool als Java-Dienst; Ansprechperson je Land/Markt mit Vertretung für das Länderreview | akzeptiert, umgesetzt |
| [ADR-109](ADR-109-regelsaetze-benachrichtigung.md) | Zuschaltbare Regelsätze (Regelbasiertes Schreiben, Simplified Technical English, Vale-Stile); Benachrichtigung zum Länderreview | akzeptiert, umgesetzt |
| [ADR-110](ADR-110-ui-begriffe-mo-pruefungen.md) | UI-Begriffe in der Terminologie („MO-Prüfungen“ im Fließtext, „MO Checks“ in Menüpfaden und Anführungszeichen); SYNONYME.csv übernehmen | akzeptiert, umgesetzt |
| [ADR-111](ADR-111-icons-lucide.md) | Einheitliche SVG-Icons mit Lucide statt Emoji (Navigation, Startseite, Hauptschaltflächen) | akzeptiert, umgesetzt |
| [ADR-112](ADR-112-designvorlagen.md) | Designvorlagen für den HTML-Export: Quick Reference Guide (A4 quer) und Handbuch-Kapitel (A4 hoch) mit Lucide-Icons, ohne Marke Dritter | akzeptiert, umgesetzt |
| [ADR-113](ADR-113-pdf-im-design.md) | PDF im Design: lokaler Browser (Chromium, Chrome, Edge) druckt die Designvorlagen ohne Netz | akzeptiert, umgesetzt |
| [ADR-114](ADR-114-designvorlagen-anpassen.md) | Designvorlagen anpassen: Haupt-, Akzent- und Warnfarbe mit Kontrastprüfung, Schriften, Logo-Position, Vorschau | akzeptiert, umgesetzt |
| [ADR-115](ADR-115-designvorlagen-word.md) | Designvorlagen als Word-Dokument: Querformat mit zwei Spalten bzw. Kopfzeile und Formatvorlagen, Icons als SVG mit PNG-Ersatz, Nummerierung je Liste | akzeptiert, umgesetzt |
| [ADR-116](ADR-116-designvorlagen-powerpoint.md) | Designvorlagen als PowerPoint (16:9): Titelfolie mit Überblick, Karten bzw. Kennzahlen und Abschnittsfolien, Fortsetzung, Nummerierung mit Startwert | akzeptiert, umgesetzt |
| [ADR-117](ADR-117-lesestil-handbuch-kapitel.md) | Lesestil „Handbuch-Kapitel“ für Leseransicht, Druck und Online-Hilfe (Farben, Schriften, Balken, Boxen der Designvorlage) | akzeptiert, umgesetzt |
| [ADR-118](ADR-118-barrierefreies-pdf.md) | Barrierefreies PDF im Design (Tags, Lesezeichen) mit Prüfbericht nach jedem PDF-Export | akzeptiert, umgesetzt |
| [ADR-119](ADR-119-kontexthilfe-lesestil.md) | Kontexthilfe im Lesestil „Handbuch-Kapitel“; Hinweisboxen mit Icon und Beschriftung; Rückmeldung mit Icons statt Emoji | akzeptiert, umgesetzt |
| [ADR-120](ADR-120-barrierefreiheit-word-powerpoint.md) | Barrierefreiheit für Word und PowerPoint: Prüfbericht, Icons dekorativ, Sprache, Folientitel als Platzhalter | akzeptiert, umgesetzt |
| [ADR-121](ADR-121-barrierefreiheit-html.md) | Prüfbericht Barrierefreiheit für den HTML-Export; Standard-HTML mit Hauptbereich | akzeptiert, umgesetzt |
| [ADR-122](ADR-122-icons-rollen-sparten.md) | Lucide-Icons für Rollen, Sparten und Label-Gruppen statt Emoji (ändert E-11) | akzeptiert, umgesetzt |
| [ADR-123](ADR-123-sparten-regelwerk-vormerkungen.md) | Sparten nur PKW und VAN; Regelwerk mit Regeln allgemein und je Kapitel; Kapitel „Intern“ und „In Planung“ für vorgemerkte Textabschnitte | akzeptiert, umgesetzt |
| [ADR-124](ADR-124-faq-stapeluebersetzung.md) | Häufige Fragen als Stapel übersetzen | akzeptiert, umgesetzt (aus main, Etappe 106) |
| [ADR-125](ADR-125-wunsch-mit-begruendung.md) | Übersetzungswunsch mit Begründung | akzeptiert, umgesetzt (aus main, Etappe 106) |
| [ADR-126](ADR-126-wochenuebersicht-uebersetzungen.md) | Wochenübersicht mit Übersetzungen | akzeptiert, umgesetzt (aus main, Etappe 106) |
| [ADR-127](ADR-127-sprachnamen-grammatisch.md) | Sprachnamen grammatisch | akzeptiert, umgesetzt (aus main, Etappe 106) |
| [ADR-128](ADR-128-schreibweisen-s04.md) | Schreibweisen aus S-04: Kulanzfrist, Fahrgestellnummer, FI-Beleg, Belegart, Systemnamen | akzeptiert, umgesetzt (Etappe 111) |
| [ADR-129](ADR-129-kapitel-stapeluebersetzung.md) | Kapitel als Stapel übersetzen | akzeptiert, umgesetzt |
| [ADR-130](ADR-130-faq-sammelfreigabe.md) | Sammelfreigabe übersetzter häufiger Fragen | akzeptiert, umgesetzt |
| [ADR-131](ADR-131-kapitel-sammelfreigabe.md) | Sammelfreigabe von Kapitelübersetzungen | akzeptiert, umgesetzt |
| [ADR-132](ADR-132-wunsch-mit-termin.md) | Übersetzungswunsch mit Termin | akzeptiert, umgesetzt |
| [ADR-133](ADR-133-aufwandsvorschau.md) | Aufwandsvorschau für KI-Stapelaufträge | akzeptiert, umgesetzt |
| [ADR-134](ADR-134-playwright-1-65.md) | Playwright 1.65 und axe 4.14 | akzeptiert, umgesetzt |
| [ADR-135](ADR-135-termin-erinnerung-filter.md) | Termin-Erinnerung und Filter der Übersetzungswünsche | akzeptiert, umgesetzt |
| [ADR-136](ADR-136-tatsaechliche-nutzung.md) | Tatsächliche KI-Nutzung und Aufwandsvorschau der Umformulierung | akzeptiert, umgesetzt |
