# 3. Repository-Struktur

```text
.
├── README.md                      Start, Test, Betrieb
├── CHANGELOG.md
├── package.json                   npm-Workspaces (apps/server, apps/web, e2e)
├── Dockerfile / docker-compose.yml
├── .github/workflows/ci.yml       Node 22 + 24: Typecheck, Unit/API-Tests, Build, E2E; Helm; Release-Prüfung (Versionen, actionlint, Image)
├── .github/workflows/release.yml  Tag vX.Y.Z → GHCR-Image, SBOM, cosign, Helm-OCI, GitHub-Release (ADR-031)
├── reference/                     unverändertes Projektpaket (Masterprompt, Referenz-UI)
├── deploy/helm/onescm/       Helm-Chart (ADR-027)
├── docs/
│   ├── 01-gap-analyse.md
│   ├── 02-p0-reihenfolge.md
│   ├── 03-repository-struktur.md
│   ├── 04-offene-entscheidungen.md    P0-Entscheidungen + Widersprüche im Auftrag
│   ├── 05-datenmodell.md
│   ├── adr/                            Architecture Decision Records
│   └── traceability.md                 generierte Matrix (npm run traceability)
├── openapi/openapi.yaml           OpenAPI 3.1.1, /api/v1, x-requirements je Operation
├── traceability/
│   ├── requirements.json          User Stories (P0/P1/P2)
│   └── tests.json                 Test-ID → Story-IDs → Testdatei
├── demo-data/                     fiktive Markdown-Quellen (keine Echtdaten)
├── apps/server/                   Node.js + TypeScript (Fastify)
│   ├── migrations/                SQL-Migrationen (001_init.sql …)
│   ├── src/
│   │   ├── app.ts / index.ts      HTTP-App, Fehler als application/problem+json
│   │   ├── config.ts              Konfiguration (Env), Standardwerte der Entscheidungen
│   │   ├── auth.ts                Anmeldung: OIDC (Bearer-JWT) oder Demo-Modus
│   │   ├── db.ts                  Datenbankschnittstelle, Adapter SQLite/PostgreSQL, Migrationen
│   │   ├── storage.ts             Object-Store: lokales Dateisystem oder S3-kompatibel
│   │   ├── jobs.ts                persistente Jobqueue (Tabelle jobs)
│   │   ├── llm.ts                 KI-Anbieter: Anthropic, OpenAI-kompatibel, Demo (ADR-013)
│   │   ├── ops.ts                 Betrieb: Request-ID, Readiness, Metriken, Rate-Limiting (ADR-015)
│   │   ├── cli.ts                 Betriebswerkzeuge: backup / restore
│   │   ├── embeddings.ts          Embedding-Anbieter: lokal, OpenAI-kompatibel (ADR-017)
│   │   ├── notify.ts              Benachrichtigungskanäle Webhook/E-Mail (ADR-019)
│   │   ├── domain/                reine Fachlogik, ohne I/O (unit-testbar)
│   │   │   ├── reference.ts       Rollen, Sparten, Icons, Evidenzstatus
│   │   │   ├── markdown.ts        Struktur-Extraktion
│   │   │   ├── classify.ts        Rollen/Sparten/Markt/Release
│   │   │   ├── similarity.ts      TF-IDF-Kosinus, Kandidatenindex
│   │   │   ├── contradictions.ts  Widerspruchsregeln
│   │   │   ├── privacy.ts         Datenschutzmuster
│   │   │   ├── generator.ts       Kapitelstruktur (extraktiv)
│   │   │   ├── rewrite.ts         KI-Umformulierung: Anfrage, Antwort, Satzprüfung
│   │   │   ├── translate.ts       Übersetzung: Satzzerlegung, Anfrage, Prüfung (ADR-020)
│   │   │   ├── media.ts           Bildformate, Bildverweise im Markdown (ADR-029)
│   │   │   ├── outline.ts         Gliederungen: Einlesen, Nummerierung, Variantenprüfung (ADR-032)
│   │   │   ├── svg.ts             SVG-Bereinigung nach Positivliste (ADR-036)
│   │   │   ├── style.ts           Schreibstil: Satzzerlegung, Stilregeln, Korrekturen (ADR-040)
│   │   │   ├── guidance.ts        Anleitungs-Check: Aufbau, Schritte, Menüpfade, Abkürzungen, Platzhalter (ADR-051, ADR-055)
│   │   │   ├── chapterTemplates.ts Kapitelvorlagen je Aufgabentyp (ADR-055)
│   │   │   ├── diagrams.ts        Bilder aus Text: Struktur, ASCII/SVG-Zeichnung (ADR-041)
│   │   │   └── gate.ts            Qualitätsgate
│   │   ├── services/              Anwendungslogik mit DB (u. a. insights: Evidenz/Optimierung, render: HTML/PDF, terminology, compare: Versionsvergleich, rewrite/rewriteBatch: KI-Vorschläge und Kapitel-Aufträge, projects: Mandanten, backup, semantic: Suche/Index, vectorIndex: exakt/HNSW/pgvector, releases, collaboration, translations, connections: Git-Quellen, analytics: Kennzahlen/Bericht/BI-Export, workflow: mehrstufige Freigabe, assistant: Handbuch-Assistent, tokens/webhooks: Integrationen, media: Bilder, contextHelp: Kontexthilfe, outlines: Gliederungen/Draft Manual/Planung/Vergleich/Erinnerungen, masterData: Abkürzungen/FAQ/Bildverzeichnis, masterDataImport: CSV/Excel, variants/variantSnippets/appendixRender: Handbuch-Varianten und Verzeichnisse, search/searchIndex: Volltextsuche, variantSync: Varianten abgleichen, layout/docx: Firmen-Layout und Word-Export, style: Schreibstil inkl. Stilwert je Kapitel und Stapelkorrektur, diagrams: Bilder aus Text und Diagramm-Vorlagen, users: Benutzerverwaltung, roleTemplates: Rollenvorlagen, styleLibraries: Stilregel-Bibliotheken, guidance/guidanceBase: Anleitungs-Check, Kapitel-Assistent und Freigabebedingung, feedback: Leser-Rückmeldungen und Auswertung, chapterTemplates: eigene Kapitelvorlagen inkl. Export/Import, digest: wöchentliche Übersicht inkl. Übersetzungswünsche und veralteter Übersetzungen, reader: Lesen in Sprachen, Siehe auch, Lesezeichen, Suche; translationRequests: Übersetzungswünsche mit Begründung, faqTranslations: FAQ-Übersetzungen und KI-Stapelübersetzung, metadata: oneSCM_Metadaten mit Labels, Chunks und gespeicherten Fragen und Antworten, accessMatrix: Zugriffsmatrix, domainMap: Zuordnung Domäne → Gliederung → Ordner, releaseLetters: Release-Abgleich und Releaseletter, metadataOutline: Gliederungs-Vorschlag und Kapitel ↔ Quellen, metadataHeadings: Quellen je Überschrift, metadataDuplicates: Dubletten über alle Formate je Abschnitt, metadataAsk: Fragen über alle Quellen, erneut fragen, Export, mediaTools: lokale Transkription, Standbilder und Texterkennung, metadataQuality: Antwortqualität mit Testfragen und Prüfläufen, metadataSurveys: Expertenbefragung zu Wissenslücken, clickpaths: Klickstrecke aus Screenshots, imageRedaction: Datenschutz im Bild (Erkennung, Verpixeln, Original bleibt), metadataAsk mit domain/retrieval: Suche v2 (Morphologie, Komposita, Abfrageerweiterung, BM25 + Vektor per RRF, Relevanzschwelle, MMR), ruleSets: Regelsätze (Regelbasiertes Schreiben, STE-Grundregeln, Vale-Stile), structure: Kapitelsteuerung (Kapitelanweisung, Kapitel ergänzen, Version, Historie; auch für Varianten), workAreas: Pipeline, Backlog und Intern (Jira-Abgleich, Vorab-Dokumentation, Übernahme ins Handbuch, Export für den Arbeitsordner), triage mit domain/triage: Agent TRIAGE (Pflichtlabels, Kapitelzuordnung, neue Unterkapitel „neu“, Inhalts-Dashboard), agents: Agenten in der App (Aufgaben, Entscheidungen, ORCHESTRATOR, GOAL, Export für den Arbeitsordner), translationWorkflow: Übersetzungsspeicher, Glossar je Sprache, XLIFF/Excel, Länderreview mit MQM, Rückübersetzung, Releaseletter DE↔EN (Rahmentexte in domain/frameTexts), assessment: Kapitelbewertung und Plausibilität je Aussage (domain/assessment), languageErrors: Fehlerliste mit FEHLERLISTE.csv, revisions: Änderungsvorschläge aus Word-Prüffassung und KI-Lektorat (Zuordnung und Wortvergleich in domain/revision), textVariants: Endanwender, Fachtext, Kurzfassung (domain/textVariants), textModules: Textbausteine (Single Sourcing), languageTool: lokale Grammatikprüfung mit LanguageTool (HTTP-API v2), ruleSets: zuschaltbare Regelsätze und Vale-Stile je Projekt, metadataCache: Zwischenspeicher der Übersicht oneSCM_Metadaten, imageComparisons: Vorher/Nachher-Belege, PowerPoint-Ausgabe (domain/pptxWriter), Klickstrecke als BPMN (domain/bpmn), Zwischenbilder (domain/frames), profileReviews: vier Prüferprofile (domain/reviewProfiles), ticketClasses: Ticket-Einstufung genehmigt/in Prüfung/intern/Background, releaseComparison: Projektvergleich zweier Releases und Letter-Entwurf daraus (Tonalität in domain/tone, Reihenfolge von Versionen in domain/releaseOrder), questionCatalog: Rückfragen-Katalog, knowledgeNotes: Wissensnotizen, duplicateTargets: Zielkapitel je Dopplung, imageArchive: Bildarchiv mit Bildnummer, Versionen, Platzhaltern, Bildabdeckung und Gliederungsstelle aus der Folie, transitions: Übergänge „Weiter mit …“, sourceUpdates: Update-Eingang, Glossar, „Siehe auch“, FAQ-Vorschläge, Lesezeichen und Verlauf der Leseransicht, chapterTranslationBatches: Kapitel als Stapel übersetzen und gesammelt freigeben, llmEstimate: Aufwandsvorschau und tatsächliche Nutzung von KI-Stapelaufträgen)
│   │   └── routes/                HTTP-Routen je Ressource
│   ├── assets/help-widget.js      Einbettungsskript der Kontexthilfe (ADR-030)
│   ├── scripts/release.ts         Release-Werkzeug: check, bump, notes (ADR-031)
│   └── test/                      Vitest Unit- und API-Tests (SQLite; PostgreSQL mit TEST_DATABASE_URL)
├── apps/web/                      React + TypeScript (Vite)
│   ├── scripts/compress.mjs       Build-Dateien vorkomprimieren (Brotli/gzip, ADR-068)
│   └── src/pages/                 eine Seite je Navigationspunkt (Abschnitt 14), per React.lazy nachgeladen
└── e2e/                           Playwright (tests/app.spec.ts Abläufe, tests/a11y.spec.ts WCAG 2.2 AA mit axe)
```
