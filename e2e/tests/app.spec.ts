import fs from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import { expect, test } from '@playwright/test';

const NAV = ['Dashboard', 'Quellen', 'Textcluster', 'Widersprüche', 'Dopplungen', 'Kapitelgenerator', 'Kapitelwerkstatt', 'Rollenansichten', 'Spartenansichten', 'Optimierungen', 'Terminologie', 'Evidenz', 'Freigabe', 'Export', 'Traceability', 'Einstellungen'];

test('[T-201] Navigation, Import einer MD-Datei und Quellenliste', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Start');
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });
  // Selteneres liegt unter „Weitere“ (ADR-053)
  await nav.getByRole('button', { name: 'Weitere' }).click();
  for (const item of NAV) {
    await nav.getByRole('link', { name: item, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 }).first()).toHaveText(item);
  }
  await nav.getByRole('link', { name: 'Quellen', exact: true }).click();
  await page.getByTestId('file-input').setInputFiles({
    name: 'e2e_hinweis.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('# 9. E2E-Kapitel\n\n## 9.1 Test\n\nDieser Text wurde im E2E-Test für alle Sparten importiert.\n'),
  });
  await expect(page.getByRole('status').filter({ hasText: 'Import abgeschlossen' })).toContainText('Import abgeschlossen');
  await expect(page.getByRole('cell', { name: 'e2e_hinweis.md' })).toBeVisible();
  await page.getByLabel('Suche', { exact: true }).fill('E2E-Test');
  await expect(page.getByRole('cell', { name: /im E2E-Test für alle Sparten/ })).toBeVisible();
  // Sparten-Icon + Label werden gemeinsam dargestellt (US-010)
  await expect(page.locator('tr', { hasText: 'im E2E-Test' }).locator('.badge', { hasText: 'Alle' }).locator('svg.ico')).toBeVisible();
  expect(errors).toEqual([]);
});

test('[T-202] Widerspruch entscheiden, Kapitel generieren, Icons in der Kapitelwerkstatt', async ({ page, request }) => {
  await page.goto('/widersprueche');
  const row = page.locator('tr', { hasText: 'Pflicht vs. Optional' });
  await row.getByRole('button', { name: 'Texte vergleichen' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Aussage A · #')).toBeVisible();
  await dialog.getByLabel('Entscheidung').selectOption('take_a');
  await dialog.getByLabel('Begründung').fill('Pflicht laut aktueller Prozessbeschreibung');
  await dialog.getByRole('button', { name: 'Entscheidung speichern' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'protokolliert' })).toContainText('protokolliert');

  // Übrige Blocker über die API klären
  const h = { 'X-User-Id': 'u-fachpruefung' };
  const open = await (await request.get('/api/v1/quality/findings?type=contradiction&status=open', { headers: h })).json();
  for (const f of open) {
    const outdated = /_alt|_v2/.test(f.a.path) ? 'a' : 'b';
    const res = await request.post(`/api/v1/quality/findings/${f.id}/decision`, { headers: h, data: { decision: 'outdated_source', outdated, reason: 'Veraltete Quelle' } });
    expect(res.ok()).toBeTruthy();
  }

  await page.getByRole('link', { name: 'Kapitelgenerator' }).click();
  const chapterRow = page.locator('tr', { hasText: '3. Benutzerverwaltung' });
  await chapterRow.getByRole('button', { name: 'Generieren' }).click();
  await expect(chapterRow.locator('.alert.ok')).toContainText('Version 1 erzeugt');
  await chapterRow.getByRole('button', { name: 'Werkstatt' }).click();

  await expect(page.getByRole('heading', { name: '1. Zweck' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '10. Quellen- und Freigabestatus' })).toBeVisible();
  const block = page.locator('article.block', { hasText: 'Ein Administrator muss den Benutzer freigeben' });
  await expect(block.locator('.badge', { hasText: 'HQ' }).locator('svg.ico')).toBeVisible();
  await block.getByRole('button', { name: 'Bearbeiten' }).click();
  await block.getByLabel('Text bearbeiten').fill('Ein Administrator muss den Benutzer freigeben, bevor dieser oneSCM nutzt.');
  await block.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.locator('article.block', { hasText: 'bevor dieser oneSCM nutzt' }).getByText('manuell bearbeitet')).toBeVisible();
  // Absatz über seine Kopfzeile auswählen – ein Klick in die Mitte trifft je nach Schriftbreite eine Schaltfläche („Bild erzeugen“)
  await page.locator('article.block', { hasText: 'bevor dieser oneSCM nutzt' }).locator('.block-meta').click();
  await page.getByRole('tab', { name: 'Historie' }).click();
  await expect(page.getByText('v2 edited')).toBeVisible();
  await page.getByRole('tab', { name: 'Quellen' }).click();
  await expect(page.locator('.ws-right')).toContainText('benutzerverwaltung/user_management.md');
});

test('[T-203] Freigabeworkflow in der UI: einreichen, freigeben; Terminologie pflegen; PDF-Export', async ({ page, request }) => {
  const h = { 'X-User-Id': 'u-admin' };
  const chapters = await (await request.get('/api/v1/chapters', { headers: h })).json();
  const ch = chapters.find((c: any) => c.title === '5. MO-Check');
  // Kapitel generieren und Lücken per API entfernen (Qualitätsgate)
  const v = await (await request.post(`/api/v1/chapters/${ch.id}/generate`, { headers: h })).json();
  for (const s of v.sections) {
    for (const b of s.blocks) {
      if (b.kind === 'gap') await request.delete(`/api/v1/content-blocks/${b.id}?reason=entfällt`, { headers: h });
      else if (b.scopeStatus === 'unconfirmed') await request.patch(`/api/v1/content-blocks/${b.id}`, { headers: h, data: { scopeStatus: 'confirmed' } });
    }
  }

  await page.goto('/freigabe');
  const versions = page.locator('.card', { hasText: 'Kapitelversionen' });
  await versions.locator('tr', { hasText: '5. MO-Check' }).click();
  await page.getByLabel('Hinweis an die Freigabe (optional)').fill('Bitte fachlich prüfen');
  await page.getByRole('button', { name: 'Zur Freigabe einreichen' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Zur Freigabe eingereicht' })).toContainText('Zur Freigabe eingereicht');
  await expect(versions.locator('tr', { hasText: '5. MO-Check' })).toContainText('eingereicht');
  await page.getByLabel('Kommentar (Pflicht)').fill('Fachlich geprüft');
  await page.getByRole('button', { name: 'Freigeben', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'freigegeben' })).toContainText('freigegeben');
  await expect(versions.locator('tr', { hasText: '5. MO-Check' })).toContainText('freigegeben');

  // Evidenzansicht der freigegebenen Version
  await page.getByRole('link', { name: 'Evidenz je Absatz ansehen →' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Evidenz');
  await expect(page.locator('.tile', { hasText: 'Nachweisquote' })).toContainText('100 %');

  // Terminologie pflegen
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Terminologie' }).click();
  await page.getByLabel('Bevorzugter Begriff').fill('Arbeitsliste');
  await page.getByLabel('Zu vermeiden (kommagetrennt)').fill('Aufgabenliste, To-do-Liste');
  await page.getByRole('button', { name: 'Anlegen' }).click();
  await expect(page.locator('tr', { hasText: 'Arbeitsliste' })).toContainText('To-do-Liste');

  // PDF-Export der freigegebenen Kapitel
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Export' }).click();
  await page.getByLabel('Format').selectOption('pdf');
  await page.getByRole('button', { name: 'Export erstellen' }).click();
  await expect(page.getByText(/PDF erstellt \(\d+ KB\)/)).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /herunterladen/ }).click();
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/);
});

test('[T-204] Versionsvergleich in der UI: Unterschiede zwischen zwei Kapitelversionen', async ({ page, request }) => {
  const h = { 'X-User-Id': 'u-admin' };
  const ch = (await (await request.get('/api/v1/chapters', { headers: h })).json()).find((c: any) => c.title === '4. Vertragsbearbeitung');
  await request.post(`/api/v1/chapters/${ch.id}/generate`, { headers: h });
  const v2 = await (await request.post(`/api/v1/chapters/${ch.id}/generate`, { headers: h })).json();
  const block = v2.sections.find((s: any) => s.code === 'purpose').blocks[0];
  await request.patch(`/api/v1/content-blocks/${block.id}`, { headers: h, data: { text: 'Das Autohaus erfasst in der Vertragsbearbeitung Serviceverträge.' } });

  await page.goto(`/werkstatt/${ch.id}`);
  await page.getByRole('link', { name: 'Versionen vergleichen' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Versionsvergleich');
  await expect(page.locator('.tile', { hasText: '✎ geändert' })).toContainText('1');
  const changed = page.getByRole('article', { name: /geändert: Zweck/ });
  await expect(changed.locator('.ddel')).toContainText('Serviceverträge für Fahrzeuge');
  await expect(changed.locator('.dadd')).toContainText('erfasst in der Vertragsbearbeitung Serviceverträge.');
  await page.getByLabel('unveränderte Absätze anzeigen').check();
  await expect(page.getByRole('article', { name: /unverändert/ }).first()).toBeVisible();
});

test('[T-205] KI-Vorschlag in der Kapitelwerkstatt: Satz-Evidenz prüfen und übernehmen', async ({ page, request }) => {
  const h = { 'X-User-Id': 'u-admin' };
  expect(await (await request.get('/api/v1/llm/status', { headers: h })).json()).toMatchObject({ enabled: true, provider: 'demo' });
  const ch = (await (await request.get('/api/v1/chapters', { headers: h })).json()).find((c: any) => c.title === '4. Vertragsbearbeitung');
  await request.post(`/api/v1/chapters/${ch.id}/generate`, { headers: h });

  await page.goto(`/werkstatt/${ch.id}`);
  const purpose = page.locator('.ws-section', { has: page.getByRole('heading', { name: '1. Zweck' }) }).getByRole('article').first();
  await purpose.getByRole('button', { name: 'KI-Vorschlag' }).click();
  const proposal = purpose.locator('.rewrite');
  await expect(proposal).toContainText('jeder Satz belegt');
  await expect(proposal.locator('.rewrite-sentences li').first()).toContainText('Abdeckung');
  await proposal.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(page.getByText(/KI-Vorschlag übernommen/)).toBeVisible();
  await expect(purpose.locator('.tag.st-ai_rewritten')).toHaveText('KI-umformuliert');
  await purpose.locator('.block-meta').first().click();
  await expect(page.getByRole('heading', { name: 'Satz-Evidenz (KI-umformuliert)' })).toBeVisible();
});

test('[T-206] Projekte: anlegen, wechseln, Daten getrennt, Mitglied hinzufügen', async ({ page }) => {
  await page.goto('/projekte');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Projekte');
  await page.getByLabel('Projektname').fill('E2E-Werkstatthandbuch');
  await page.getByRole('button', { name: 'Anlegen' }).click();
  await expect(page.getByText('Projekt „E2E-Werkstatthandbuch“ angelegt.')).toBeVisible();
  const row = page.getByRole('row', { name: /E2E-Werkstatthandbuch/ });
  await row.getByRole('button', { name: 'Mitglieder' }).click();
  await page.getByLabel('Benutzerkennung').fill('u-leser');
  await page.getByRole('checkbox', { name: 'Bearbeiten' }).check();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('cell', { name: /u-leser/ })).toBeVisible();

  // Wechsel über die Projektauswahl: neues Projekt ist leer
  await page.getByLabel('Projekt', { exact: true }).selectOption({ label: 'E2E-Werkstatthandbuch' });
  await page.waitForURL((u) => u.pathname === '/');
  await expect(page.getByLabel('Projekt', { exact: true })).not.toHaveValue('p_default');
  await page.goto('/quellen');
  await expect(page.getByText('Noch keine Importe.')).toBeVisible();
  // zurück ins Standardprojekt
  await page.getByLabel('Projekt', { exact: true }).selectOption('p_default');
  await page.waitForURL((u) => u.pathname === '/');
  await page.goto('/werkstatt');
  await expect(page.getByRole('button', { name: '4. Vertragsbearbeitung' })).toBeVisible();
});

test('[T-207] Ganzes Kapitel umformulieren: Fortschritt, Sammelprüfung, alle gültigen übernehmen; Nutzung in den Einstellungen', async ({ page, request }) => {
  const h = { 'X-User-Id': 'u-admin' };
  const ch = (await (await request.get('/api/v1/chapters', { headers: h })).json()).find((c: any) => c.title === '3. Benutzerverwaltung');
  await request.post(`/api/v1/chapters/${ch.id}/generate`, { headers: h });

  await page.goto(`/werkstatt/${ch.id}`);
  await page.getByRole('button', { name: 'Kapitel umformulieren' }).click();
  const panel = page.getByRole('region', { name: 'KI-Umformulierung des Kapitels' });
  await panel.getByRole('button', { name: 'Vorschläge für alle Absätze anfordern' }).click();
  await expect(panel.getByRole('heading', { name: /Sammelprüfung: \d+ offene Vorschläge/ })).toBeVisible();
  await expect(panel).toContainText('abgeschlossen');
  await panel.getByRole('button', { name: /Alle gültigen übernehmen/ }).click();
  await expect(page.getByText(/\d+ Vorschläge übernommen/)).toBeVisible();
  await expect(page.locator('.tag.st-ai_rewritten').first()).toBeVisible();

  await page.goto('/einstellungen');
  await expect(page.getByRole('cell', { name: 'demo/demo-extractive' })).toBeVisible();
});

test('[T-210] Semantische Suche auf der Quellenseite', async ({ page }) => {
  await page.goto('/quellen');
  const search = page.getByRole('search', { name: 'Semantische Suche' });
  await search.getByLabel('Semantische Suchanfrage').fill('Vertrag zur Prüfung senden');
  await search.getByRole('button', { name: 'Suchen' }).click();
  await expect(page.getByText(/\d+ Treffer · Modell local-hash-384 \(lokal\)/)).toBeVisible();
  const first = page.locator('.semantic-hits li').first();
  await expect(first).toContainText('Ähnlichkeit');
  await first.getByRole('button').click();
  await expect(page.getByRole('dialog')).toBeVisible();

  // Verfahren der Analyse wird gespeichert (und wieder zurückgesetzt)
  await page.goto('/einstellungen');
  await page.getByLabel('Verfahren (ADR-017)').selectOption('hybrid');
  await page.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(page.getByText('Einstellungen gespeichert.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Verfahren (ADR-017)')).toHaveValue('hybrid');
  await page.getByLabel('Verfahren (ADR-017)').selectOption('tfidf');
  await page.getByRole('button', { name: 'Speichern', exact: true }).click();
  await expect(page.getByText('Einstellungen gespeichert.')).toBeVisible();
});

test('[T-211] Handbuch-Version veröffentlichen, Änderungen ansehen, Online-Hilfe herunterladen', async ({ page }) => {
  await page.goto('/veroeffentlichung');
  await page.getByLabel('Versionsnummer').fill('2026.9');
  await page.getByRole('button', { name: 'Veröffentlichen' }).click();
  await expect(page.getByText(/Version 2026\.9 veröffentlicht \(\d+ Kapitel\)/)).toBeVisible();
  await expect(page.getByRole('table').getByText('neu').first()).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Online-Hilfe (ZIP)' }).first().click();
  expect((await download).suggestedFilename()).toBe('onescm-handbuch-2026.9-online-hilfe.zip');
});

test('[T-212] Diskussion am Absatz: Erwähnung und Aufgabe, Hinweise und Aufgaben der erwähnten Person', async ({ page, request }) => {
  const h = { 'X-User-Id': 'u-admin' };
  // Hinweise der Redaktion vor diesem Test: andere Abläufe (frühere Tests, Hintergrundaufträge) dürfen eigene Hinweise erzeugen
  const red = { 'X-User-Id': 'u-redaktion' };
  const unreadOf = async () => (await (await request.get('/api/v1/notifications?unread=true', { headers: red })).json()) as { unread: number; items: any[] };
  const before = new Set((await unreadOf()).items.map((n) => n.id));
  const ch = (await (await request.get('/api/v1/chapters', { headers: h })).json()).find((c: any) => c.title === '3. Benutzerverwaltung');
  await request.post(`/api/v1/chapters/${ch.id}/generate`, { headers: h });
  await page.goto(`/werkstatt/${ch.id}`);
  await page.getByRole('article').first().locator('.block-meta').first().click();
  await page.getByRole('tab', { name: 'Diskussion' }).click();
  await page.getByLabel('Kommentartext').fill('Bitte Formulierung prüfen @u-redaktion');
  await page.getByRole('button', { name: 'Senden' }).click();
  await expect(page.getByText('Kommentar gespeichert.')).toBeVisible();
  await page.getByLabel('Kommentartext').fill('Screenshot ergänzen');
  await page.getByLabel('Art des Eintrags').selectOption('task');
  await page.getByLabel('Zuständige Person').selectOption('u-redaktion');
  await page.getByRole('button', { name: 'Aufgabe anlegen' }).click();
  await expect(page.locator('.discussion').getByText('Aufgabe offen')).toBeVisible();

  // als Redaktion: Zähler, Hinweise, Aufgabe erledigen
  await page.getByLabel('Demo-Benutzer').selectOption('u-redaktion');
  // genau ein Hinweis „erwähnt“ und einer „zugewiesen“ aus diesem Test
  const fresh = (await unreadOf()).items.filter((n) => !before.has(n.id));
  expect(fresh.filter((n) => n.type === 'mention').map((n) => n.text)).toEqual([expect.stringContaining('Bitte Formulierung prüfen')]);
  expect(fresh.filter((n) => n.type === 'assigned').map((n) => n.text)).toEqual([expect.stringContaining('Screenshot ergänzen')]);
  const all = await unreadOf();
  if (all.unread !== 2) {
    const list = all.items.map((n) => `${n.type} ${n.createdAt}: ${n.text.slice(0, 120)}`).join(' | ');
    test.info().annotations.push({ type: 'weitere ungelesene Hinweise', description: list });
    console.log(`[T-212] weitere ungelesene Hinweise der Redaktion: ${list}`);
  }
  // der Zähler zeigt die Zahl der ungelesenen Hinweise laut Server
  const counter = page.getByRole('link', { name: /Aufgaben & Hinweise/ }).locator('.count');
  await expect(async () => expect(await counter.textContent()).toBe(String((await unreadOf()).unread))).toPass({ timeout: 40_000 });
  await page.getByRole('link', { name: /Aufgaben & Hinweise/ }).click();
  await expect(page.getByText(/hat Sie erwähnt/)).toBeVisible();
  await expect(page.locator('.card', { hasText: 'Meine offenen Aufgaben' }).getByText('Screenshot ergänzen')).toBeVisible();
  await page.getByRole('button', { name: 'Alle als gelesen markieren' }).click();
  await expect(page.getByRole('link', { name: /Aufgaben & Hinweise/ }).locator('.count')).toHaveCount(0);
});

test('[T-213] Übersetzung: Zielsprache festlegen, KI-Übersetzung mit Prüfung, Freigabe und Export', async ({ page, request }) => {
  const h = { 'X-User-Id': 'u-admin' };
  expect((await request.patch('/api/v1/projects/p_default', { headers: h, data: { languages: ['en'] } })).ok()).toBe(true);
  await page.goto('/uebersetzungen');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Übersetzungen');
  await page.getByRole('button', { name: '+ Englisch' }).click();
  await expect(page.getByText('Übersetzung Englisch angelegt.')).toBeVisible();
  await page.getByRole('button', { name: 'Unübersetzte Absätze mit KI übersetzen' }).click();
  await expect(page.getByLabel('Übersetzter Kapiteltitel')).toHaveValue(/\[EN\]/);
  await expect(page.getByText(/\d+ Sätze der Quelle zugeordnet/).first()).toBeVisible();
  await page.getByLabel('Kommentar zur Freigabe der Übersetzung').fill('Sprachlich geprüft');
  await page.getByRole('button', { name: 'Übersetzung freigeben' }).click();
  await expect(page.getByText('Übersetzung Englisch freigegeben.')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Markdown' }).click();
  expect((await download).suggestedFilename()).toMatch(/^onescm-en-.*\.md$/);
});

test('[T-214] Import aus Fremdsystemen: HTML-Datei hochladen, Git-Repository verbinden und abgleichen', async ({ page }) => {
  const { execFileSync } = await import('node:child_process');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  await page.goto('/quellen');
  await page.getByTestId('file-input').setInputFiles({
    name: 'confluence-seite.html',
    mimeType: 'text/html',
    buffer: Buffer.from('<html><head><title>Handbuch : 12. Kasse</title></head><body><div id="main-content"><h1>Zweck</h1><p>Die Kasse bucht Zahlungen aus Confluence.</p></div></body></html>'),
  });
  await expect(page.getByRole('status').filter({ hasText: 'Import abgeschlossen' })).toContainText('Import abgeschlossen');
  await page.getByLabel('Suche', { exact: true }).fill('aus Confluence');
  await expect(page.getByRole('cell', { name: /Die Kasse bucht Zahlungen aus Confluence/ })).toBeVisible();

  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'onescm-e2e-git-'));
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=E2E', '-c', 'user.email=e2e@example.org', ...args], { cwd: repo });
  git('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(repo, 'lager.md'), '# 13. Lager\n\n## 13.1 Zweck\n\nDas Lager kommt aus dem Git-Repository.\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'init');
  await page.getByRole('button', { name: 'Verbindung anlegen' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Handbuch-Repo');
  await dialog.getByLabel('Repository-URL (https)').fill(repo);
  await dialog.getByRole('button', { name: 'Anlegen und abgleichen' }).click();
  // Push-Webhook: URL und Geheimnis werden einmalig angezeigt
  const hook = page.getByRole('dialog', { name: 'Push-Webhook einrichten' });
  await expect(hook.getByLabel('Geheimnis')).toHaveValue(/^whsec_/);
  await expect(hook.getByLabel('Payload-URL')).toHaveValue(/\/api\/v1\/hooks\/source-connections\/conn_/);
  await hook.getByRole('button', { name: 'Eingetragen' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Abgleich „Handbuch-Repo“ abgeschlossen' })).toContainText('Abgleich „Handbuch-Repo“ abgeschlossen');
  await expect(page.locator('tr', { hasText: 'Handbuch-Repo' }).getByText('aktuell')).toBeVisible();
  await page.getByLabel('Suche', { exact: true }).fill('Git-Repository');
  await expect(page.getByRole('cell', { name: /Das Lager kommt aus dem Git-Repository/ })).toBeVisible();
  fs.rmSync(repo, { recursive: true, force: true });
});

test('[T-215] Analytik: Kennzahlen, Diagramme, Projektbericht und BI-Export', async ({ page }) => {
  await page.goto('/analytik');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Analytik');
  await expect(page.getByText('Nachweisabdeckung').first()).toBeVisible();
  await expect(page.getByRole('img', { name: /Befunde und Freigaben/ })).toBeVisible();
  let download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Projektbericht (PDF)' }).click();
  expect((await download).suggestedFilename()).toMatch(/^projektbericht-\d{4}-\d{2}-\d{2}\.pdf$/);
  download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Kapitelstatus als CSV' }).click();
  expect((await download).suggestedFilename()).toBe('chapters.csv');
  await page.getByLabel('Zeitraum').selectOption('30');
  await expect(page.getByRole('img', { name: /Qualität in Prozent/ })).toBeVisible();
});

test('[T-216] Mehrstufige Freigabe: Workflow festlegen, Zustimmung je Stufe, offene Entscheidungen', async ({ page, request }) => {
  const h = { 'X-User-Id': 'u-admin' };
  const ch = (await (await request.get('/api/v1/chapters', { headers: h })).json()).find((c: any) => c.title === '3. Benutzerverwaltung');
  const v = await (await request.post(`/api/v1/chapters/${ch.id}/generate`, { headers: { 'X-User-Id': 'u-redaktion' } })).json();
  for (const b of v.sections.flatMap((s: any) => s.blocks)) if (b.kind === 'gap') await request.delete(`/api/v1/content-blocks/${b.id}?reason=entfällt`, { headers: { 'X-User-Id': 'u-redaktion' } });
  await page.goto('/freigabe');
  // Workflow in der UI: zwei Stufen, Stufe 1 nur u-freigabe
  const editor = page.locator('.card', { hasText: 'Freigabeworkflow des Projekts' });
  await editor.getByRole('button', { name: '+ Stufe' }).click();
  await editor.getByLabel('Name der Stufe 1').fill('Fachprüfung');
  await editor.getByLabel('Zuständige der Stufe 1').selectOption(['u-freigabe']);
  await editor.getByRole('button', { name: '+ Stufe' }).click();
  await editor.getByLabel('Name der Stufe 2').fill('Compliance');
  await editor.getByRole('button', { name: 'Workflow speichern' }).click();
  await expect(page.getByText('Freigabeworkflow gespeichert – gilt für neue Einreichungen.')).toBeVisible();
  const submitted = await request.post(`/api/v1/chapter-versions/${v.id}/submit`, { headers: { 'X-User-Id': 'u-redaktion' }, data: {} });
  expect(submitted.ok()).toBe(true);

  // Stufe 1 als Freigabe
  await page.getByLabel('Demo-Benutzer').selectOption('u-freigabe');
  await page.goto('/freigabe');
  const mine = page.locator('.card', { hasText: 'Meine offenen Entscheidungen' });
  await mine.getByRole('row', { name: /Benutzerverwaltung/ }).click();
  await expect(page.getByText('Fachprüfung – aktuell')).toBeVisible();
  await page.getByLabel('Kommentar (Pflicht)').fill('Fachlich geprüft');
  await page.getByRole('button', { name: 'Zustimmen (Fachprüfung)' }).click();
  await expect(page.getByText('Zustimmung gespeichert.')).toBeVisible();
  await expect(page.getByText('Compliance – aktuell')).toBeVisible();

  // Stufe 2 als Administration
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  await page.goto('/freigabe');
  await page.locator('.card', { hasText: 'Meine offenen Entscheidungen' }).getByRole('row', { name: /Benutzerverwaltung/ }).click();
  await page.getByLabel('Kommentar (Pflicht)').fill('Compliance ok');
  await page.getByRole('button', { name: 'Zustimmen (Compliance)' }).click();
  await expect(page.getByText('Zustimmung gespeichert.')).toBeVisible();
  await expect(page.getByText('Fachprüfung – abgeschlossen')).toBeVisible();
  await expect(page.getByText('Compliance – abgeschlossen')).toBeVisible();
  // wieder einstufig für die übrigen Tests
  expect((await request.put('/api/v1/approval-workflow', { headers: h, data: { stages: [] } })).ok()).toBe(true);
});

test('[T-217] Handbuch-Assistent: Frage mit Quellenangabe, Bewertung, Wissenslücken', async ({ page }) => {
  await page.goto('/assistent');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Assistent');
  await page.getByLabel('Ihre Frage').fill('Ist eine Zurückweisung ohne Kommentar möglich?');
  await page.getByRole('button', { name: 'Fragen' }).click();
  const answer = page.locator('.card', { hasText: 'Antwort' });
  await expect(answer.getByText(/Zurückweisung ohne Kommentar ist nicht möglich/).first()).toBeVisible();
  await expect(answer.getByRole('link', { name: 'Quelle 1' })).toBeVisible();
  await expect(answer.locator('ol.sources')).toContainText('5. MO-Check');
  await answer.getByRole('button', { name: 'Nein' }).click();
  await expect(page.getByText('Danke für die Bewertung.')).toBeVisible();
  // Frage ohne Aussage im Handbuch → Wissenslücke
  await page.getByLabel('Ihre Frage').fill('Wie konfiguriere ich den Quantencomputer?');
  await page.getByRole('button', { name: 'Fragen' }).click();
  await expect(page.getByText('Das freigegebene Handbuch enthält dazu keine Aussage.')).toBeVisible();
  const gaps = page.locator('.card', { hasText: 'Wissenslücken' });
  await expect(gaps.getByRole('cell', { name: 'Wie konfiguriere ich den Quantencomputer?' })).toBeVisible();
  await expect(gaps.getByRole('cell', { name: /Zurückweisung ohne Kommentar/ })).toBeVisible();
});

test('[T-218] Integrationen: API-Token erstellen und verwenden, Webhook anlegen und testen', async ({ page, request }) => {
  await page.goto('/integrationen');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Integrationen');
  const tokens = page.locator('.card', { hasText: 'API-Tokens' });
  await tokens.getByLabel('Name').fill('E2E-Bot');
  await tokens.getByRole('button', { name: 'Token erstellen' }).click();
  const secret = page.getByRole('dialog', { name: 'API-Token „E2E-Bot“' });
  const token = (await secret.getByLabel('API-Token „E2E-Bot“').textContent())!.trim();
  expect(token).toMatch(/^oscm_/);
  await secret.getByRole('button', { name: 'Gespeichert' }).click();
  await expect(tokens.getByRole('cell', { name: 'E2E-Bot', exact: true })).toBeVisible();
  // Token funktioniert ohne Benutzerkopf
  const res = await request.get('/api/v1/chapters', { headers: { authorization: `Bearer ${token}` } });
  expect(res.ok()).toBe(true);

  await page.getByRole('button', { name: 'Webhook anlegen' }).click();
  const dlg = page.getByRole('dialog', { name: 'Webhook anlegen' });
  await dlg.getByLabel('Ziel-URL (https)').fill('http://127.0.0.1:9/hook');
  await dlg.getByLabel('import.finished').check();
  await dlg.getByRole('button', { name: 'Anlegen' }).click();
  await expect(page.getByRole('dialog', { name: 'Webhook-Geheimnis' }).getByLabel('Webhook-Geheimnis')).toContainText('whsec_');
  await page.getByRole('button', { name: 'Gespeichert' }).click();
  await page.getByRole('button', { name: 'Testen' }).click();
  await expect(page.getByText('Testereignis gesendet.')).toBeVisible();
  await expect(page.locator('.webhook').getByRole('cell', { name: 'ping' })).toBeVisible();
  // Widerruf
  page.once('dialog', (d) => void d.accept());
  await tokens.getByRole('button', { name: 'Token E2E-Bot widerrufen' }).click();
  await expect(tokens.getByText('widerrufen', { exact: true })).toBeVisible();
  expect((await request.get('/api/v1/chapters', { headers: { authorization: `Bearer ${token}` } })).status()).toBe(401);
});

/** Kleines gültiges PNG (einfarbig) */
function png(w: number, h: number, rgb: [number, number, number]) {
  const chunk = (type: string, data: Buffer) => {
    const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    td.copy(out, 4);
    out.writeUInt32BE(crc32(td), 8 + data.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => rgb).flat())]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))), chunk('IEND', Buffer.alloc(0))]);
}

test('[T-219] Bilder: Anzeige in der Kapitelwerkstatt, Bild mit Pflicht-Alternativtext einfügen', async ({ page, request }) => {
  const h = { 'X-User-Id': 'u-admin' };
  const up = await request.post('/api/v1/media', { headers: h, multipart: { file: { name: 'maske.png', mimeType: 'image/png', buffer: png(40, 20, [29, 99, 216]) } } });
  expect(up.status()).toBe(201);
  const { sha256 } = await up.json();
  const md = `---\nroles: [all]\ndivisions: [all]\nevidence_status: source_confirmed\n---\n# 11. E2E-Bilder\n\n## 11.1 Zweck\n\nDie Bildschirmmaske zeigt die Anmeldung.\n\n![Anmeldemaske im Browser](media:${sha256})\n`;
  expect((await request.post('/api/v1/imports', { headers: h, multipart: { file: { name: 'e2e_bilder.md', mimeType: 'text/markdown', buffer: Buffer.from(md) } } })).status()).toBe(202);
  let ch: any;
  await expect.poll(async () => (ch = (await (await request.get('/api/v1/chapters', { headers: h })).json()).find((c: any) => c.title === '11. E2E-Bilder'))).toBeTruthy();
  expect((await request.post(`/api/v1/chapters/${ch.id}/generate`, { headers: h })).ok()).toBe(true);

  await page.goto(`/werkstatt/${ch.id}`);
  const img = page.getByRole('img', { name: 'Anmeldemaske im Browser' });
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(40);

  // Bild in einen Absatz einfügen: Einfügen erst mit Alternativtext möglich
  const block = page.getByRole('article').filter({ hasText: 'Die Bildschirmmaske zeigt die Anmeldung.' });
  await block.getByRole('button', { name: 'Bearbeiten' }).click();
  await block.getByRole('button', { name: 'Bild einfügen' }).click();
  await block.getByLabel(/^Bilddatei/).setInputFiles({ name: 'knopf.png', mimeType: 'image/png', buffer: png(12, 6, [200, 30, 30]) });
  const insert = block.getByRole('button', { name: 'Einfügen' });
  await expect(insert).toBeDisabled();
  await block.getByLabel('Alternativtext (Pflicht)').fill('Knopf „Anmelden“');
  await insert.click();
  await expect(block.getByLabel('Text bearbeiten')).toHaveValue(/!\[Knopf „Anmelden“\]\(media:[a-f0-9]{64}\)$/);
  await block.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('img', { name: 'Knopf „Anmelden“' })).toBeVisible();
});

test('[T-220] Kontexthilfe: Front-Matter-Zuordnung, Freischaltung, Deep-Link, Hilfe-Widget in oneSCM mit Assistent', async ({ page, request }) => {
  const admin = { 'X-User-Id': 'u-admin' };
  const project = await (await request.post('/api/v1/projects', { headers: admin, data: { name: 'E2E-Kontexthilfe', visibility: 'open' } })).json();
  const as = (user: string) => ({ 'X-User-Id': user, 'X-Project-Id': project.id });
  const md = '---\nroles: [all]\ndivisions: [all]\nevidence_status: source_confirmed\nhelp_context: order.create\n---\n# 12. Aufträge anlegen\n\n## 12.1 Zweck\n\nAufträge legen Sie im Menü Verkauf an.\n';
  expect((await request.post('/api/v1/imports', { headers: as('u-admin'), multipart: { file: { name: 'auftraege.md', mimeType: 'text/markdown', buffer: Buffer.from(md) } } })).status()).toBe(202);
  let ch: any;
  await expect.poll(async () => (ch = (await (await request.get('/api/v1/chapters', { headers: as('u-admin') })).json()).find((c: any) => c.title === '12. Aufträge anlegen'))).toBeTruthy();
  const gen = await request.post(`/api/v1/chapters/${ch.id}/generate`, { headers: as('u-redaktion') });
  const v = await gen.json();
  expect(gen.ok(), JSON.stringify(v)).toBe(true);
  for (const b of v.sections.flatMap((s: any) => s.blocks)) if (b.kind === 'gap') await request.delete(`/api/v1/content-blocks/${b.id}?reason=entfällt`, { headers: as('u-redaktion') });
  expect((await request.post(`/api/v1/chapter-versions/${v.id}/submit`, { headers: as('u-redaktion'), data: {} })).ok()).toBe(true);
  expect((await request.post(`/api/v1/chapter-versions/${v.id}/approve`, { headers: as('u-freigabe'), data: { comment: 'ok' } })).ok()).toBe(true);
  expect((await request.post('/api/v1/releases', { headers: as('u-freigabe'), data: { version: 'e2e-hilfe' } })).status()).toBe(201);

  // Verwaltung im Projekt
  await page.goto('/');
  await page.evaluate((id) => localStorage.setItem('onescm.project', id), project.id);
  await page.goto('/kontexthilfe');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Kontexthilfe');
  const row = page.getByRole('row', { name: /order\.create/ });
  await expect(row).toContainText('Front-Matter');
  await page.getByRole('button', { name: 'Freischalten' }).click();
  await expect(page.getByText('Öffentliche Einbettung freigeschaltet.')).toBeVisible();
  await expect(page.getByLabel('Einbettungscode')).toContainText(`data-project="${project.id}"`);
  // Deep-Link
  await row.getByRole('link', { name: 'Ansehen' }).click();
  await expect(page).toHaveURL(/\/hilfe\/order\.create$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('12. Aufträge anlegen');
  await expect(page.getByText('Aufträge legen Sie im Menü Verkauf an.')).toBeVisible();
  await page.getByLabel('Rolle').selectOption({ index: 1 });
  await expect(page).toHaveURL(/\/hilfe\/order\.create\?role=/);

  // Hilfe-Widget auf einer (nachgebildeten) oneSCM-Seite; Einbettung per HELP_EMBED_ORIGINS erlaubt
  const base = new URL(page.url()).origin;
  await page.route((u) => u.origin === base && u.pathname.startsWith('/onescm/'), (route) => route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><html lang="de"><head><title>oneSCM</title></head><body><h1>Auftrag anlegen</h1><form data-onescm-help="order.create"><label>Kunde <input id="kunde"></label></form>
<button type="button" data-onescm-help="order.create">Hilfe</button><script src="${base}/help/widget.js" data-project="${project.id}" data-role="hq"></script></body></html>`,
  }));
  await page.goto(`${base}/onescm/auftrag`);
  await expect.poll(() => page.evaluate(() => typeof (window as any).OneScmHelp)).toBe('object');
  await page.getByRole('button', { name: 'Hilfe' }).click();
  const panel = page.getByRole('dialog', { name: 'oneSCM-Hilfe' });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Hilfe schließen' })).toBeFocused();
  const frame = page.frameLocator('#onescm-help-panel iframe');
  await expect(frame.getByRole('heading', { level: 1 })).toHaveText('12. Aufträge anlegen');
  await expect(frame.getByText('Version e2e-hilfe')).toBeVisible();
  await frame.getByLabel('Frage an den Handbuch-Assistenten').fill('Wo lege ich Aufträge an?');
  await frame.getByRole('button', { name: 'Fragen' }).click();
  await expect(frame.getByRole('status')).toContainText('Menü Verkauf');
  await panel.getByRole('button', { name: 'Hilfe schließen' }).click();
  await expect(panel).toBeHidden();
  await expect(page.getByRole('button', { name: 'Hilfe' })).toBeFocused();
  // F1 im Formularbereich öffnet die Hilfe zur Stelle
  await page.getByLabel('Kunde').focus();
  await page.keyboard.press('F1');
  await expect(panel).toBeVisible();

  // zurück ins Standardprojekt (für folgende Tests)
  await page.goto(`${base}/`);
  await page.evaluate(() => localStorage.setItem('onescm.project', 'p_default'));
});

test('[T-221] Navigation einklappbar, Stammdaten: Inhaltsverzeichnis anlegen, Draft Manual mit Kennzeichnung, Abkürzungen, FAQ, Planung', async ({ page }) => {
  await page.goto('/');
  // Navigation einklappen: nur Symbole, Zustand bleibt nach Neuladen
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });
  await page.getByRole('button', { name: 'Navigation einklappen' }).click();
  await expect(nav.getByText('Quellen', { exact: true })).toBeHidden();
  await expect(nav.getByRole('link', { name: 'Quellen', exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Navigation ausklappen' }).click();
  await expect(nav.getByText('Quellen', { exact: true })).toBeVisible();

  // Stammdaten-Untermenü unten, darunter Einstellungen
  const group = nav.getByRole('button', { name: 'Stammdaten' });
  await expect(group).toHaveAttribute('aria-expanded', 'false');
  await group.click();
  for (const item of ['Inhaltsverzeichnis', 'Abkürzungen', 'Glossar', 'Bildverzeichnis', 'FAQ', 'Planung']) await expect(nav.getByRole('link', { name: item, exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Einstellungen' })).toBeVisible();

  // Inhaltsverzeichnis: Gliederung aus der Kapitelstruktur, Variante Dealer/PKW/Blueprint
  await nav.getByRole('link', { name: 'Inhaltsverzeichnis', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Inhaltsverzeichnis');
  await page.getByRole('button', { name: 'Gliederung anlegen' }).click();
  const dlg = page.getByRole('dialog', { name: 'Gliederung anlegen' });
  await dlg.getByLabel('Name').fill('E2E Händler Pkw');
  await dlg.getByRole('checkbox', { name: /Dealer/ }).check();
  await dlg.getByRole('checkbox', { name: /PKW/ }).check();
  await dlg.getByRole('button', { name: 'Anlegen' }).click();
  await expect(page.getByText(/Gliederung „E2E Händler Pkw“ angelegt/)).toBeVisible();
  const tree = page.getByRole('list', { name: 'Gliederung' });
  await expect(tree.getByText('Vertragsbearbeitung')).toBeVisible();
  await page.getByLabel('Neues Kapitel').fill('E2E-Anhang');
  await page.getByRole('button', { name: 'Hinzufügen', exact: true }).click();
  await expect(tree.getByText('E2E-Anhang')).toBeVisible();
  await page.getByRole('button', { name: 'Als neue Version speichern' }).click();
  await expect(page.getByRole('heading', { name: 'E2E Händler Pkw – Version 2' })).toBeVisible();

  // Draft Manual: automatisch zuordnen, Kennzeichnungen sichtbar
  await page.getByRole('link', { name: 'Im Draft Manual öffnen' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Draft Manual');
  await page.getByRole('button', { name: 'Automatisch zuordnen' }).click();
  await expect(page.getByText(/Schnipsel automatisch zugeordnet/)).toBeVisible();
  const anhang = page.locator('.draft-node', { has: page.getByRole('heading', { name: /E2E-Anhang/ }) });
  await expect(anhang).toHaveClass(/gap/);
  await expect(anhang).toContainText('keine Textschnipsel zugeordnet');
  await expect(page.locator('.draft-snippet .flag').first()).toBeVisible();
  const legend = page.getByLabel('Legende');
  for (const l of ['Widerspruch', 'Dopplung', 'Warnung', 'Lücke']) await expect(legend).toContainText(l);
  // manuell zuordnen aus der Seitenleiste
  const side = page.locator('.draft-side');
  // „Ohne Kapitel“ gehört zu keiner Gliederung und bleibt nach der automatischen Zuordnung übrig
  const target = await side.getByLabel('Ziel').locator('option', { hasText: 'E2E-Anhang' }).getAttribute('value');
  await side.getByLabel('Ziel').selectOption(target!);
  await side.locator('.draft-snippet input[type=checkbox]').first().check();
  await side.getByRole('button', { name: /Zuordnen/ }).click();
  await expect(page.getByRole('status').filter({ hasText: '1 Schnipsel zugeordnet.' })).toBeVisible();
  await expect(anhang.locator('.draft-snippet')).toHaveCount(1);
  await expect(anhang).not.toHaveClass(/gap/);

  // Abkürzungen
  await nav.getByRole('link', { name: 'Abkürzungen', exact: true }).click();
  await page.getByLabel('Abkürzung', { exact: true }).fill('E2EX');
  await page.getByLabel('Bedeutung', { exact: true }).fill('Ende-zu-Ende-Test');
  await page.getByRole('button', { name: 'Hinzufügen', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'Ende-zu-Ende-Test' })).toBeVisible();

  // FAQ
  await nav.getByRole('link', { name: 'FAQ', exact: true }).click();
  await page.getByRole('button', { name: 'Frage hinzufügen' }).click();
  await page.getByLabel('Frage', { exact: true }).fill('Wo finde ich meine Verträge?');
  await page.getByLabel('Antwort (Markdown)').fill('Unter **Vertragsbearbeitung**.');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByText('Wo finde ich meine Verträge?').click();
  await expect(page.locator('.faq-entry strong', { hasText: 'Vertragsbearbeitung' })).toBeVisible();

  // Planung
  await nav.getByRole('link', { name: 'Planung', exact: true }).click();
  await page.getByLabel('Gliederung').selectOption({ label: 'E2E Händler Pkw – V2' });
  await page.getByLabel('Status von 1', { exact: true }).selectOption('done');
  await page.getByRole('row', { name: /^1 / }).getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Planung für 1 gespeichert.')).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Fortschritt in Prozent' })).not.toHaveAttribute('value', '0');
});

test('[T-222] Varianten-Handbuch aus dem Draft Manual, Varianten-Export, Suche, Darstellung, Gliederungsvergleich, Drag & Drop, Stammdaten-Import', async ({ page }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });

  // Draft Manual → Kapitel der Variante erzeugen, in der Werkstatt als eigene Gruppe
  await page.goto('/draft-manual');
  await page.getByLabel('Gliederung').selectOption({ label: 'E2E Händler Pkw – V2' });
  await page.getByRole('button', { name: 'Kapitel für Freigabe erzeugen' }).click();
  await expect(page.getByText(/Kapitelentwürfe erzeugt/)).toBeVisible();
  const variantTable = page.getByRole('table', { name: 'Kapitel der Variante' });
  await expect(variantTable.getByRole('cell', { name: /E2E-Anhang/ })).toBeVisible();
  await expect(variantTable.getByText('Entwurf erzeugt').first()).toBeVisible();
  expect(await axe()).toEqual([]);
  await variantTable.getByRole('link', { name: 'Werkstatt' }).first().click();
  await expect(page.getByRole('heading', { name: 'Variante: E2E Händler Pkw' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Kapitel der Quellen' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Quellen', exact: true })).toBeVisible();

  // Export: Handbuch der Variante mit Verzeichnissen wählbar
  await nav.getByRole('link', { name: 'Export' }).click();
  await page.getByRole('combobox', { name: 'Handbuch', exact: true }).selectOption({ label: 'Variante: E2E Händler Pkw – V2' });
  await expect(page.getByLabel(/Verzeichnisse anhängen/)).toBeChecked();

  // Globale Suche mit Tastenkürzel „/“
  await page.locator('main').click();
  await page.keyboard.press('/');
  await expect(page.getByRole('searchbox', { name: 'Suche im Projekt' })).toBeFocused();
  await page.keyboard.type('Vertrag');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Suche');
  await expect(page.getByRole('status').filter({ hasText: /nach Relevanz sortiert/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Vertragsbearbeitung/ }).first()).toBeVisible();
  await expect(page.locator('.search-hits mark').first()).toBeVisible();
  expect(await axe()).toEqual([]);

  // Darstellung: Dunkel bleibt nach Neuladen
  await page.getByLabel('Darstellung').selectOption('dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await axe()).toEqual([]);
  await page.getByLabel('Darstellung').selectOption('system');
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /./);

  // Gliederung: Versionsvergleich und Drag & Drop
  await nav.getByRole('button', { name: 'Stammdaten' }).click();
  await nav.getByRole('link', { name: 'Inhaltsverzeichnis', exact: true }).click();
  await page.getByRole('link', { name: /E2E Händler Pkw/ }).first().click();
  await expect(page.getByRole('heading', { name: 'E2E Händler Pkw – Version 2' })).toBeVisible();
  await page.getByLabel('Vergleichen mit').selectOption({ label: 'V1' });
  const cmp = page.getByRole('region', { name: 'Versionsvergleich' });
  await expect(cmp.getByRole('heading', { name: 'V1 → V2' })).toBeVisible();
  // E2E-Anhang entstand in V1, in V2 kamen Zuordnungen hinzu (automatisch/manuell im Draft Manual)
  await expect(cmp.getByRole('row', { name: /E2E-Anhang/ })).toContainText('geändert');
  await expect(cmp.getByRole('row', { name: /E2E-Anhang/ })).toContainText('Zuordnungen: +1');
  expect(await axe()).toEqual([]);
  const tree = page.getByRole('list', { name: 'Gliederung' });
  const items = tree.locator(':scope > li');
  await page.getByRole('button', { name: 'Vergleich schließen' }).click();
  const moved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes('/outline-nodes/'));
  // HTML5-Drag & Drop mit gemeinsamem DataTransfer (dragTo scrollt bei langen Listen zwischen Start und Ziel)
  const dt = await page.evaluateHandle(() => new DataTransfer());
  await items.filter({ hasText: 'E2E-Anhang' }).dispatchEvent('dragstart', { dataTransfer: dt });
  await items.first().dispatchEvent('dragover', { dataTransfer: dt });
  await items.first().dispatchEvent('drop', { dataTransfer: dt });
  expect((await moved).status()).toBe(200);
  await expect(page.getByText('Verschoben.', { exact: true })).toBeVisible();
  await expect(items.first()).toContainText('E2E-Anhang');
  await expect(items.first().locator('.num')).toHaveText('1');

  // Stammdaten-Import aus CSV mit Vorschau
  await nav.getByRole('link', { name: 'Abkürzungen', exact: true }).click();
  await page.getByRole('button', { name: 'Aus CSV/Excel importieren' }).click();
  const imp = page.locator('.card').filter({ has: page.getByText('Import aus CSV oder Excel', { exact: true }) });
  await imp.getByLabel('Datei').setInputFiles({ name: 'abk.csv', mimeType: 'text/csv', buffer: Buffer.from('Abkürzung;Bedeutung\nE2EI;Import aus CSV\nE2EX;Ende-zu-Ende-Test\n;ohne Kürzel\n') });
  await imp.getByRole('button', { name: 'Vorschau' }).click();
  await expect(imp.getByRole('status').filter({ hasText: /Vorschau: 3 Zeilen · 1 neu · 0 aktualisieren · 1 unverändert · 1 Fehler/ })).toBeVisible();
  expect(await axe()).toEqual([]);
  await imp.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(page.getByText(/Import übernommen: 1 neu/)).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Import aus CSV' })).toBeVisible();

  // Quellen: vollständiger Stand als Option beim Import
  await nav.getByRole('link', { name: 'Quellen', exact: true }).click();
  await expect(page.getByLabel(/vollständige Stand/)).not.toBeChecked();
});

test('[T-223] Varianten abgleichen, Firmen-Layout mit Kontrastprüfung, Word-Export, Volltextsuche mit Filter', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const h = { 'X-User-Id': 'u-admin' };
  // Markt-Variante mit einem Kapitel der Blueprint-Gliederung, noch ohne Inhalte
  const fr = await (await request.post('/api/v1/outlines', { headers: h, data: { name: 'E2E Markt FR', marketScope: 'markets', markets: ['FR'], nodes: [{ title: 'Vertragsbearbeitung' }] } })).json();

  // Varianten abgleichen: übernehmbare Schnipsel und fehlende Einträge aus der Blueprint-Gliederung
  await page.goto(`/draft-manual/${fr.id}`);
  await page.getByRole('button', { name: 'Mit anderer Gliederung abgleichen' }).click();
  await page.getByLabel('Übernehmen aus').selectOption({ label: 'E2E Händler Pkw – V2' });
  await expect(page.getByRole('status').filter({ hasText: /fehlen im Ziel/ })).toBeVisible();
  await expect(page.getByText('fehlt im Ziel – anlegen').first()).toBeVisible();
  expect(await axe()).toEqual([]);
  await page.getByRole('button', { name: /Auswahl übernehmen/ }).click();
  await expect(page.getByText(/Schnipsel übernommen, \d+ Einträge angelegt/)).toBeVisible();
  await expect(page.getByRole('heading', { name: /E2E-Anhang/ }).first()).toBeVisible();

  // Firmen-Layout: zu helle Hausfarbe wird abgelehnt, gültige gespeichert
  await page.goto('/einstellungen');
  await page.getByLabel('Firmenname', { exact: true }).fill('E2E Muster AG');
  await page.getByLabel('Hausfarbe als Farbwert').fill('#ffdd00');
  await expect(page.getByRole('status').filter({ hasText: /zu hell/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Layout speichern' })).toBeDisabled();
  await page.getByLabel('Hausfarbe als Farbwert').fill('#0b5394');
  await page.getByLabel(/Titelseite mit Logo/).check();
  await page.getByRole('textbox', { name: 'Vertraulichkeitshinweis' }).fill('VERTRAULICH');
  expect(await axe()).toEqual([]);
  await page.getByRole('button', { name: 'Layout speichern' }).click();
  await expect(page.getByText('Layout gespeichert.')).toBeVisible();

  // Word-Export
  await page.goto('/export');
  await page.getByLabel('Format').selectOption('docx');
  await page.getByRole('button', { name: 'Export erstellen' }).click();
  await expect(page.getByText(/Word-Dokument erstellt/)).toBeVisible();
  await expect(page.getByRole('button', { name: /\.docx herunterladen/ })).toBeVisible();

  // Volltextsuche: Wortanfang, Filter nach Bereich
  await page.goto('/suche?q=Vertragsbearb');
  await expect(page.getByRole('status').filter({ hasText: /nach Relevanz sortiert/ })).toBeVisible();
  await page.getByRole('group', { name: 'Bereich filtern' }).getByRole('button', { name: /^Kapitel \(/ }).click();
  await expect(page.getByRole('group', { name: 'Bereich filtern' }).getByRole('button', { name: /^Kapitel \(/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.search-hits li .tag').first()).toHaveText('Kapitel');
  expect(await axe()).toEqual([]);
});

test('[T-224] Schreibstil: gelb markierte Sätze bearbeiten, korrigieren, Präsens; Bilder aus Text erzeugen, auswählen und speichern', async ({ page }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });

  // Schreibstil: freies Textfeld
  await page.goto('/');
  await nav.getByRole('link', { name: 'Schreibstil' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Schreibstil');
  await page.getByRole('textbox', { name: 'Text' }).fill('Die Daten wurden eigentlich gespeichert. Klicken Sie auf Speichern. Die Liste wird angezeigt werden.');
  await page.getByRole('button', { name: 'Prüfen', exact: true }).click();
  await expect(page.locator('.style-sentence.warn')).toHaveCount(2);
  await expect(page.locator('.style-sentence.warn').first()).toHaveCSS('background-color', 'rgb(255, 243, 176)');
  expect(await axe()).toEqual([]);
  // gelb markierten Satz anklicken und einzeln korrigieren
  await page.locator('.style-sentence.warn').first().click();
  // Einzelkorrekturen sammeln sich im Entwurf (auch nach manueller Änderung)
  await page.getByRole('button', { name: '„werden“ (Präsens)' }).click();
  await page.getByRole('textbox', { name: 'Satz' }).fill('Die Daten werden eigentlich sicher gespeichert.');
  await page.getByRole('button', { name: 'streichen' }).click();
  await expect(page.getByRole('textbox', { name: 'Satz' })).toHaveValue('Die Daten werden sicher gespeichert.');
  await page.getByRole('textbox', { name: 'Satz' }).fill('Die Daten werden gespeichert.');
  await page.getByRole('button', { name: 'Übernehmen', exact: true }).click();
  await expect(page.locator('.style-sentence.warn')).toHaveCount(1);
  // ins Präsens umwandeln (Demo-KI) und Vorschlag übernehmen
  await page.getByRole('button', { name: 'In Präsens umwandeln' }).click();
  await expect(page.getByRole('heading', { name: 'Nachher' })).toBeVisible();
  await page.getByRole('button', { name: 'Vorschlag übernehmen' }).click();
  await expect(page.getByRole('textbox', { name: 'Text' })).toHaveValue('Die Daten werden gespeichert. Klicken Sie auf Speichern. Die Liste wird angezeigt.');
  await expect(page.locator('.style-sentence.warn')).toHaveCount(0);
  // Automatisch korrigieren wiederholt, bis nichts mehr greift (Tippfehler → Füllwort → gestrichen)
  await page.getByRole('textbox', { name: 'Text' }).fill('Die Liste wurde eigendlich angezeigt.');
  await page.getByRole('button', { name: 'Prüfen', exact: true }).click();
  await page.getByRole('button', { name: /Automatisch korrigieren/ }).click();
  await expect(page.getByRole('textbox', { name: 'Text' })).toHaveValue('Die Liste wird angezeigt.');
  await expect(page.getByRole('button', { name: /Automatisch korrigieren/ })).toBeDisabled();
  // Textschnipsel der Quellen (nur prüfen)
  await page.getByRole('tab', { name: 'Textschnipsel' }).click();
  await page.getByLabel('Kapitel der Quellen').selectOption({ index: 1 });
  await expect(page.getByRole('status').filter({ hasText: /Textschnipseln mit Hinweisen/ })).toBeVisible();
  expect(await axe()).toEqual([]);

  // Bilder aus Text
  await nav.getByRole('link', { name: 'Bilder' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bilder');
  await page.getByRole('button', { name: 'Beispiel einfügen' }).click();
  await page.getByRole('button', { name: 'Bilder erzeugen' }).click();
  await expect(page.getByRole('status').filter({ hasText: '4 Bild(er) erzeugt' })).toBeVisible();
  await expect(page.locator('.diagram-card img')).toHaveCount(4);
  await expect(page.locator('.diagram-card').first().getByText('ASCII-Text')).toBeVisible();
  expect(await axe()).toEqual([]);
  // Struktur bearbeiten und neu zeichnen
  await page.getByText(/Erkannte Struktur bearbeiten/).click();
  await page.getByRole('textbox', { name: 'Titel', exact: true }).fill('Auftrag erfassen');
  await page.getByRole('button', { name: 'Neu zeichnen' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'manuell bearbeitet' })).toBeVisible();
  await expect(page.locator('.diagram-card img').first()).toHaveAttribute('alt', /Auftrag erfassen/);
  // Prozessbild und Klickstrecke auswählen und speichern
  await page.getByRole('checkbox', { name: 'Prozessbild auswählen' }).check();
  await page.getByRole('checkbox', { name: 'Klickstrecke auswählen' }).check();
  await page.getByRole('button', { name: 'Ausgewählte speichern (2)' }).click();
  await expect(page.getByText('2 Bild(er) gespeichert.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Gespeicherte Bilder' })).toBeVisible();
  await expect(page.locator('code', { hasText: /^!\[Prozessbild: Auftrag erfassen\]\(media:[a-f0-9]{64}\)$/ })).toBeVisible();
  await page.goto('/stammdaten/bildverzeichnis');
  await expect(page.getByText('Prozessbild: Auftrag erfassen').or(page.locator('input[value="Prozessbild: Auftrag erfassen"]')).first()).toBeVisible();
});

test('[T-225] Werkstatt: Stil anzeigen und korrigieren, Stapelkorrektur, Bild aus Absatz mit PNG für Word; Diagramm nachbearbeiten, Vorlage, Screenshot markieren', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const h = { 'X-User-Id': 'u-admin' };
  const md = '---\nroles: [all]\ndivisions: [all]\nevidence_status: source_confirmed\n---\n# 12. E2E-Stil\n\n## 12.1 Zweck\n\nDie Auftragsdaten wurden eigentlich gespeichert.\n\nDie Liste war leer.\n\nÖffnen Sie **Verkauf > Aufträge**. Klicken Sie auf **Speichern**.\n';
  expect((await request.post('/api/v1/imports', { headers: h, multipart: { file: { name: 'e2e_stil.md', mimeType: 'text/markdown', buffer: Buffer.from(md) } } })).status()).toBe(202);
  let ch: any;
  await expect.poll(async () => (ch = (await (await request.get('/api/v1/chapters', { headers: h })).json()).find((c: any) => c.title === '12. E2E-Stil'))).toBeTruthy();
  expect((await request.post(`/api/v1/chapters/${ch.id}/generate`, { headers: h })).ok()).toBe(true);

  // Dashboard: Stilwert je Kapitel
  await page.goto('/dashboard');
  const styleCard = page.locator('.card', { has: page.getByRole('heading', { name: 'Schreibstil je Kapitel' }) });
  await expect(styleCard.getByRole('row', { name: /12\. E2E-Stil/ })).toBeVisible();
  expect(await axe()).toEqual([]);

  // Werkstatt: Stil anzeigen, gelben Satz direkt korrigieren
  await page.goto(`/werkstatt/${ch.id}`);
  await page.getByRole('button', { name: 'Stil anzeigen' }).click();
  await expect(page.getByRole('status').filter({ hasText: /Schreibstil: \d+ von \d+ Absätzen mit Problemen/ })).toBeVisible();
  const first = page.getByRole('article').filter({ hasText: 'Die Auftragsdaten wurden eigentlich gespeichert.' });
  await first.locator('.style-sentence.warn').click();
  await first.getByRole('button', { name: 'Alle Korrekturen im Satz' }).click();
  expect(await axe()).toEqual([]);
  await first.getByRole('button', { name: 'Übernehmen', exact: true }).click();
  await expect(page.getByText('Satz korrigiert.')).toBeVisible();
  await expect(page.getByRole('article').filter({ hasText: 'Die Auftragsdaten werden gespeichert.' })).toBeVisible();

  // Stapelkorrektur mit Vorschau
  await page.getByRole('button', { name: 'Stil korrigieren' }).click();
  const dlg = page.getByRole('dialog', { name: 'Schreibstil: Kapitel automatisch korrigieren' });
  // zwei Absätze: Präsens („war“ → „ist“) und Hausregel Menüpfad („>“ → „›“, ADR-097)
  await expect(dlg.getByRole('status')).toContainText('2 Absätze mit automatischen Korrekturen');
  expect(await axe()).toEqual([]);
  await dlg.getByRole('button', { name: 'Auswahl übernehmen (2)' }).click();
  await expect(page.getByText('2 Absatz/Absätze korrigiert.')).toBeVisible();
  await expect(page.getByRole('article').filter({ hasText: 'Die Liste ist leer.' })).toBeVisible();
  await expect(page.getByRole('article').filter({ hasText: 'Verkauf › Aufträge' })).toBeVisible();

  // Bild aus diesem Absatz: Klickstrecke erzeugen, speichern, einfügen; PNG-Fassung für Word
  const clickBlock = page.getByRole('article').filter({ hasText: 'Klicken Sie auf Speichern' });
  await clickBlock.getByRole('button', { name: 'Bild erzeugen' }).click();
  const imgDlg = page.getByRole('dialog', { name: 'Bild aus diesem Absatz erzeugen' });
  await expect(imgDlg.getByRole('textbox', { name: 'Textstelle' })).toHaveValue(/Öffnen Sie \*\*Verkauf › Aufträge\*\*/);
  await imgDlg.getByRole('button', { name: 'Bilder erzeugen' }).click();
  await imgDlg.getByRole('checkbox', { name: 'Klickstrecke auswählen' }).check();
  expect(await axe()).toEqual([]);
  await imgDlg.getByRole('button', { name: 'Ausgewählte speichern (1)' }).click();
  await expect(page.getByText('1 Bild(er) in den Absatz eingefügt.')).toBeVisible();
  await expect(page.getByRole('img', { name: /^Klickstrecke: / })).toBeVisible();
  // im Stilmodus: Bild genau einmal, kein Bild-Markdown als Text
  await expect(page.getByRole('img', { name: /^Klickstrecke: / })).toHaveCount(1);
  await expect(page.getByRole('article').filter({ hasText: 'Klicken Sie auf Speichern' })).not.toContainText('](media:');
  const idx = await (await request.get('/api/v1/image-index', { headers: h })).json();
  const svgItem = idx.find((i: any) => i.title?.startsWith('Klickstrecke: ') && i.usedIn.chapters.some((c: any) => c.chapterId === ch.id));
  expect(svgItem).toMatchObject({ mime: 'image/svg+xml', pngSha: expect.stringMatching(/^[a-f0-9]{64}$/) });

  // Bilder: Diagramm nachbearbeiten (Reihenfolge, Form), als Vorlage speichern und laden
  await page.goto('/bilder');
  await page.getByRole('button', { name: 'Beispiel einfügen' }).click();
  await page.getByRole('button', { name: 'Bilder erzeugen' }).click();
  await page.getByText(/Erkannte Struktur bearbeiten/).click();
  await expect(page.getByRole('textbox', { name: 'Schritt 1', exact: true })).toHaveValue(/^Öffnen Sie/);
  await page.getByRole('button', { name: 'Schritt 1 nach unten' }).click();
  await expect(page.getByRole('textbox', { name: 'Schritt 2', exact: true })).toHaveValue(/^Öffnen Sie/);
  await page.getByRole('combobox', { name: 'Form', exact: true }).selectOption('square');
  await page.getByRole('button', { name: 'Neu zeichnen' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'manuell bearbeitet' })).toBeVisible();
  await expect.poll(async () => decodeURIComponent((await page.locator('.diagram-card img').nth(2).getAttribute('src')) ?? '')).toContain('rx="0"');
  await page.getByRole('textbox', { name: 'Name der Vorlage' }).fill('E2E Vorlage');
  await page.getByRole('button', { name: 'Als Vorlage speichern' }).click();
  await expect(page.getByText('Vorlage „E2E Vorlage“ gespeichert.')).toBeVisible();
  await page.getByRole('combobox', { name: 'Vorlage', exact: true }).selectOption({ label: 'E2E Vorlage' });
  await page.getByRole('button', { name: 'Vorlage laden' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'manuell bearbeitet' })).toBeVisible();
  expect(await axe()).toEqual([]);

  // Screenshot markieren: Nummern setzen, Rahmen ziehen, Legende, speichern
  await page.getByRole('tab', { name: 'Screenshot markieren' }).click();
  await page.getByTestId('screenshot-input').setInputFiles({ name: 'maske.png', mimeType: 'image/png', buffer: png(400, 200, [240, 240, 240]) });
  const canvas = page.getByTestId('screenshot-canvas');
  await expect(canvas).toBeVisible();
  await canvas.click({ position: { x: 40, y: 30 } });
  await canvas.click({ position: { x: 120, y: 60 } });
  await page.getByRole('button', { name: '▭ Rahmen ziehen' }).click();
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + 150, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 250, box.y + 80, { steps: 4 });
  await page.mouse.up();
  await expect(canvas).toHaveAttribute('aria-label', 'Screenshot mit 2 Nummern und 1 Rahmen');
  await page.getByLabel('Nummer 1 Beschreibung').fill('Menü Verkauf öffnen');
  await page.getByRole('button', { name: '+ Nummer in Bildmitte' }).click();
  await expect(page.getByLabel('Nummer 3 X in Prozent')).toHaveValue('50');
  await page.getByLabel('Alternativtext (Pflicht)').fill('Maske mit markierten Klickpunkten');
  expect(await axe()).toEqual([]);
  await page.getByRole('button', { name: 'Screenshot speichern' }).click();
  await expect(page.getByText('Screenshot gespeichert.')).toBeVisible();
  await expect(page.locator('code', { hasText: /^!\[Maske mit markierten Klickpunkten\]\(media:[a-f0-9]{64}\)$/ })).toBeVisible();
});

test('[T-226] Eigene Stilregeln, Benutzerverwaltung, KI-Stapelumformulierung, Screenshot mit Pfeil/Text/Unschärfe, Suche Kapitel zuerst', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const h = { 'X-User-Id': 'u-admin' };
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });

  // Eigene Stilregeln: Formulierung mit Ersatz, Füllwörter aus
  await page.goto('/schreibstil');
  await page.getByRole('tab', { name: 'Regeln' }).click();
  await page.getByRole('button', { name: '+ Formulierung' }).click();
  await page.getByLabel('Regel 1 vermeiden').fill('zu diesem Zeitpunkt');
  await page.getByLabel('Regel 1 ersetzen durch').fill('jetzt');
  await page.getByRole('checkbox', { name: 'Füllwörter' }).uncheck();
  expect(await axe()).toEqual([]);
  await page.getByRole('button', { name: 'Stilregeln speichern' }).click();
  await expect(page.getByText('Stilregeln gespeichert.')).toBeVisible();
  await page.getByRole('tab', { name: 'Textfeld' }).click();
  await page.getByRole('textbox', { name: 'Text' }).fill('Das Feld ist zu diesem Zeitpunkt eigentlich leer.');
  await page.getByRole('button', { name: 'Prüfen', exact: true }).click();
  await expect(page.locator('.style-sentence.warn')).toHaveAttribute('title', /„jetzt“ statt „zu diesem Zeitpunkt“/);
  await expect(page.locator('.style-sentence.warn')).not.toHaveAttribute('title', /Füllwort/);
  await page.getByRole('button', { name: /Automatisch korrigieren/ }).click();
  await expect(page.getByRole('textbox', { name: 'Text' })).toHaveValue('Das Feld ist jetzt eigentlich leer.');
  // Regeln zurücksetzen (andere Tests nutzen Füllwörter)
  await request.put('/api/v1/style/rules', { headers: h, data: { disabled: [], phrases: [] } });

  // Benutzerverwaltung (unter „Weitere“)
  const more = nav.getByRole('button', { name: 'Weitere' });
  if ((await more.getAttribute('aria-expanded')) === 'false') await more.click();
  await nav.getByRole('link', { name: 'Benutzer' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Benutzer');
  await page.getByLabel('Kennung').fill('u-e2e');
  await page.getByLabel('Name', { exact: true }).last().fill('E2E Nutzerin');
  await page.getByRole('checkbox', { name: 'Bearbeiten' }).last().check();
  await page.getByRole('button', { name: 'Benutzer anlegen' }).click();
  await expect(page.getByText('Benutzer „E2E Nutzerin“ angelegt.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'E2E Nutzerin (u-e2e)' })).toBeVisible();
  await expect(page.locator('#user-select option[value="u-e2e"]')).toHaveCount(1);
  expect(await axe()).toEqual([]);
  await page.getByRole('button', { name: 'Sperren' }).click();
  await expect(page.getByText('Benutzer gesperrt.')).toBeVisible();
  await expect(page.getByRole('row', { name: /E2E Nutzerin/ }).getByText('gesperrt')).toBeVisible();
  await expect(page.locator('#user-select option[value="u-e2e"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Entsperren' }).click();
  await expect(page.getByText('Benutzer entsperrt.')).toBeVisible();

  // KI-Stapelumformulierung in der Werkstatt (Demo-KI: ins Präsens)
  const md = '---\nroles: [all]\ndivisions: [all]\nevidence_status: source_confirmed\n---\n# 13. E2E-KI-Stapel\n\n## 13.1 Zweck\n\nDie Maske war leer.\n\nKlicken Sie auf **Speichern**.\n';
  expect((await request.post('/api/v1/imports', { headers: h, multipart: { file: { name: 'e2e_ki_stapel.md', mimeType: 'text/markdown', buffer: Buffer.from(md) } } })).status()).toBe(202);
  let ch: any;
  await expect.poll(async () => (ch = (await (await request.get('/api/v1/chapters', { headers: h })).json()).find((c: any) => c.title === '13. E2E-KI-Stapel'))).toBeTruthy();
  expect((await request.post(`/api/v1/chapters/${ch.id}/generate`, { headers: h })).ok()).toBe(true);
  await page.goto(`/werkstatt/${ch.id}`);
  await page.getByRole('button', { name: 'Stil korrigieren' }).click();
  const dlg = page.getByRole('dialog', { name: 'Schreibstil: Kapitel automatisch korrigieren' });
  await dlg.getByRole('button', { name: 'KI: ins Präsens' }).click();
  await expect(dlg.getByRole('status').filter({ hasText: /Absätze mit Vorschlägen/ })).toBeVisible();
  expect(await axe()).toEqual([]);
  await dlg.getByRole('button', { name: /^Auswahl übernehmen/ }).click();
  await expect(page.getByText(/Absatz\/Absätze umformuliert/)).toBeVisible();
  await expect(page.getByRole('article').filter({ hasText: 'Die Maske ist leer.' })).toBeVisible();

  // Screenshot: Pfeil, Textfeld, Unschärfe
  await page.goto('/bilder');
  await page.getByRole('tab', { name: 'Screenshot markieren' }).click();
  await page.getByTestId('screenshot-input').setInputFiles({ name: 'kunde.png', mimeType: 'image/png', buffer: png(400, 200, [30, 30, 30]) });
  const canvas = page.getByTestId('screenshot-canvas');
  await expect(canvas).toBeVisible();
  const box = (await canvas.boundingBox())!;
  const drag = async (x1: number, y1: number, x2: number, y2: number) => {
    await page.mouse.move(box.x + x1, box.y + y1);
    await page.mouse.down();
    await page.mouse.move(box.x + x2, box.y + y2, { steps: 4 });
    await page.mouse.up();
  };
  await page.getByRole('button', { name: 'Pfeil ziehen' }).click();
  await drag(20, 20, 120, 80);
  await page.getByRole('button', { name: 'T Textfeld setzen' }).click();
  await page.getByLabel('Beschriftung').fill('Pflichtfeld');
  await canvas.click({ position: { x: 150, y: 40 } });
  await expect(page.getByLabel('Textfeld 1', { exact: true })).toHaveValue('Pflichtfeld');
  await page.getByRole('button', { name: '▦ Unkenntlich machen' }).click();
  await drag(200, 100, 300, 160);
  await expect(canvas).toHaveAttribute('aria-label', 'Screenshot mit 0 Nummern und 0 Rahmen, 1 Pfeilen, 1 Textfeldern, 1 unkenntlichen Bereichen');
  await expect(page.getByText('▦ 1 Bereich(e) werden im gespeicherten Bild verpixelt.')).toBeVisible();
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(canvas).toHaveAttribute('aria-label', 'Screenshot mit 0 Nummern und 0 Rahmen, 1 Pfeilen, 1 Textfeldern');
  // Entfernen über die Liste verschiebt Rückgängig nicht: Text B, dann Text A entfernen → Rückgängig nimmt Text B, nicht den Pfeil
  await page.getByRole('button', { name: 'T Textfeld setzen' }).click();
  await page.getByLabel('Beschriftung').fill('B');
  await canvas.click({ position: { x: 60, y: 150 } });
  await page.getByRole('button', { name: 'Textfeld 1 entfernen' }).click();
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(canvas).toHaveAttribute('aria-label', 'Screenshot mit 0 Nummern und 0 Rahmen, 1 Pfeilen');
  expect(await axe()).toEqual([]);

  // Suche: Kapitel vor Treffern im Quellpfad
  await page.goto('/suche?q=vertrag');
  await expect(page.locator('.search-hits li .tag').first()).toHaveText('Kapitel');
});

test('[T-227] Rollenvorlagen, Stilregeln-Export/-Import, Stilwert-Verlauf im Dashboard, Screenshot zuschneiden, Lupe und verschieben', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const h = { 'X-User-Id': 'u-admin' };

  // Rollenvorlage anlegen und einem neuen Benutzer zuweisen
  await page.goto('/benutzer');
  await page.getByLabel('Name der Vorlage').fill('E2E Leitung');
  await page.getByRole('checkbox', { name: 'Freigeben' }).last().check();
  await page.getByRole('button', { name: 'Vorlage anlegen' }).click();
  await expect(page.getByText('Rollenvorlage angelegt.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Rollenvorlagen' }).getByText('E2E Leitung')).toBeVisible();
  await page.getByLabel('Kennung').fill('u-leitung');
  await page.getByLabel('Name', { exact: true }).last().fill('Leitung E2E');
  await page.getByRole('combobox', { name: 'Rollenvorlage', exact: true }).last().selectOption({ label: 'E2E Leitung (Lesen, Bearbeiten, Freigeben)' });
  await page.getByRole('button', { name: 'Benutzer anlegen' }).click();
  await expect(page.getByRole('region', { name: 'Benutzer', exact: true }).getByRole('row', { name: /Leitung E2E/ })).toContainText('E2E Leitung');
  expect(await axe()).toEqual([]);

  // Stilregeln: CSV-Import und -Export
  await page.goto('/schreibstil');
  await page.getByRole('tab', { name: 'Regeln' }).click();
  await page.getByTestId('rules-import').setInputFiles({ name: 'regeln.csv', mimeType: 'text/csv', buffer: Buffer.from('vermeiden;aktion;ersetzen durch;hinweis\nzu diesem Zeitpunkt;ersetzen;jetzt;\nKunde;hinweis;;Geschäftspartner schreiben\n') });
  await expect(page.getByText('Import: 2 neu, 0 aktualisiert, 2 Formulierungen.')).toBeVisible();
  await expect(page.getByLabel('Regel 2 vermeiden')).toHaveValue('Kunde');
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Als CSV exportieren' }).click();
  const file = await (await dl).path();
  expect((await import('node:fs')).readFileSync(file!, 'utf8')).toContain('zu diesem Zeitpunkt;ersetzen;jetzt;');
  expect(await axe()).toEqual([]);
  await request.put('/api/v1/style/rules', { headers: h, data: { phrases: [] } });

  // Dashboard: Stilwert je Kapitel mit Veränderung, Verlauf (Hinweis bis zum zweiten Tag)
  const vch = (await (await request.get('/api/v1/chapters', { headers: h })).json()).find((c: any) => c.title === '4. Vertragsbearbeitung');
  if (!vch.versions.length) await request.post(`/api/v1/chapters/${vch.id}/generate`, { headers: h });
  await page.goto('/dashboard');
  const styleCard = page.locator('.card', { has: page.getByRole('heading', { name: 'Schreibstil je Kapitel' }) });
  await expect(styleCard.getByText('Veränderung (90 Tage)')).toBeVisible();
  await expect(styleCard.getByText(/Der Verlauf erscheint, sobald/)).toBeVisible();
  await expect(styleCard.getByText(/Verlauf der letzten 90 Tage/)).toBeVisible();
  expect(await axe()).toEqual([]);

  // Screenshot: Lupe, Zuschneiden, Verschieben, gespeichert nur der Ausschnitt
  await page.goto('/bilder');
  await page.getByRole('tab', { name: 'Screenshot markieren' }).click();
  await page.getByTestId('screenshot-input').setInputFiles({ name: 'maske3.png', mimeType: 'image/png', buffer: png(400, 200, [240, 240, 240]) });
  const canvas = page.getByTestId('screenshot-canvas');
  await expect(canvas).toBeVisible();
  const sx = (await canvas.boundingBox())!.width / 400;
  // Position je Zug neu bestimmen: Werkzeugoptionen können die Zeichenfläche verschieben
  const drag = async (x1: number, y1: number, x2: number, y2: number) => {
    const box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + x1 * sx, box.y + y1 * sx);
    await page.mouse.down();
    await page.mouse.move(box.x + x2 * sx, box.y + y2 * sx, { steps: 4 });
    await page.mouse.up();
  };
  await canvas.click({ position: { x: 40 * sx, y: 40 * sx } });
  await expect(page.getByLabel('Nummer 1 X in Prozent')).toHaveValue('10');
  await page.getByRole('button', { name: 'Lupe' }).click();
  await drag(20, 20, 60, 60);
  await expect(canvas).toHaveAttribute('aria-label', /1 Lupen/);
  // Nummer verschieben
  await page.getByRole('button', { name: 'Verschieben' }).click();
  await drag(40, 40, 120, 40);
  await expect(page.getByLabel('Nummer 1 X in Prozent')).toHaveValue('30');
  await page.getByRole('button', { name: 'Zuschneiden' }).click();
  await drag(2, 2, 302, 152);
  await expect(page.getByText(/Zuschnitt 75 % × 75 % des Bildes/)).toBeVisible();
  await expect(canvas).toHaveAttribute('aria-label', /zugeschnitten/);
  expect(await axe()).toEqual([]);
  await page.getByLabel('Titel (Bildverzeichnis)').fill('E2E Zuschnitt');
  await page.getByLabel('Alternativtext (Pflicht)').fill('Zugeschnittene Maske');
  await page.getByRole('button', { name: 'Screenshot speichern' }).click();
  await expect(page.getByText('Screenshot gespeichert.')).toBeVisible();
  const idx = await (await request.get('/api/v1/image-index', { headers: h })).json();
  expect(idx.find((i: any) => i.title === 'E2E Zuschnitt')).toMatchObject({ width: 300, height: 150 });
});

test('[T-228] Startseite, Menü nach Ablauf, Kapitel-Assistent, Anleitungs-Check mit Korrektur, Stilregel-Bibliothek', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const h = { 'X-User-Id': 'u-admin' };

  // Start: Hauptaufgaben, Fortschritt, Menü gruppiert nach Arbeitsablauf
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Start');
  const tasks = page.getByRole('navigation', { name: 'Hauptaufgaben' });
  await expect(tasks.getByRole('link')).toHaveCount(5);
  await expect(page.getByText('Ihr Weg zum fertigen Handbuch')).toBeVisible();
  await expect(page.locator('.progress-list li')).toHaveCount(6);
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });
  await expect(nav.getByRole('group', { name: '2 Schreiben' }).getByRole('link', { name: 'Kapitel-Assistent' })).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Weitere' })).toHaveAttribute('aria-expanded', 'false');
  expect(await axe()).toEqual([]);

  // Kapitel-Assistent: vier Schritte, Vorschau, anlegen
  await tasks.getByRole('link', { name: /Neues Kapitel schreiben/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Kapitel-Assistent');
  await expect(page.getByRole('button', { name: 'Weiter →' })).toBeDisabled();
  await page.getByLabel('Name der Aufgabe').fill('E2E Lieferung anlegen');
  await page.getByLabel('Wozu dient die Anleitung?').fill('Mit dieser Anleitung legen Sie eine Lieferung an.');
  await page.getByRole('button', { name: 'Weiter →' }).click();
  await expect(page.locator('.stepper li.current')).toContainText('Voraussetzungen');
  await page.getByLabel('Neuer Eintrag').fill('Sie haben die Berechtigung Einkauf');
  await page.getByLabel('Neuer Eintrag').press('Enter');
  await expect(page.getByLabel('Voraussetzung 1', { exact: true })).toHaveValue('Sie haben die Berechtigung Einkauf');
  await page.getByRole('button', { name: 'Weiter →' }).click();
  for (const s of ['Öffnen Sie **Einkauf > Lieferungen**', 'Klicken Sie auf **Neu**', 'Klicken Sie auf **Speichern**']) {
    await page.getByLabel('Neuer Eintrag').fill(s);
    await page.getByRole('button', { name: 'Hinzufügen' }).click();
  }
  await page.getByRole('button', { name: 'Schritt 3 nach oben' }).click();
  await expect(page.getByLabel('Schritt 2', { exact: true })).toHaveValue('Klicken Sie auf **Speichern**');
  await page.getByRole('button', { name: 'Schritt 2 nach unten' }).click();
  const preview = page.locator('.preview');
  await expect(preview.getByRole('listitem').nth(1)).toHaveText('Öffnen Sie Einkauf > Lieferungen.');
  expect(await axe()).toEqual([]);
  await page.getByRole('button', { name: 'Weiter →' }).click();
  await page.getByLabel(/Ergebnis: Was zeigt das System/).fill('Die Lieferung ist gespeichert und erscheint in der Liste.');
  await page.getByRole('button', { name: 'Kapitel anlegen' }).click();
  await expect(page.getByRole('heading', { name: '„E2E Lieferung anlegen“ ist angelegt' })).toBeVisible();
  await expect(page.getByText(/Leserfreundlichkeit: 100 von 100/)).toBeVisible();
  await page.getByRole('link', { name: 'Anleitungs-Check ansehen' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Anleitungs-Check');
  await expect(page.locator('.guide-icon.ok')).toHaveCount(11);

  // Anleitungs-Check: Schritte als Fließtext → per Klick nummerieren
  const chapters = await (await request.get('/api/v1/guidance', { headers: h })).json();
  const mine = chapters.chapters.find((c: any) => c.title === 'E2E Lieferung anlegen');
  const v = await (await request.get(`/api/v1/chapter-versions/${mine.versionId}`, { headers: h })).json();
  const stepsBlock = v.sections.find((s: any) => s.code === 'steps').blocks[0];
  expect((await request.patch(`/api/v1/content-blocks/${stepsBlock.id}`, { headers: h, data: { text: 'Öffnen Sie Einkauf > Lieferungen. Klicken Sie auf **Neu** und wählen Sie den Lieferanten.', kind: 'paragraph', expectedVersionNo: stepsBlock.versionNo } })).ok()).toBe(true);
  await page.goto('/anleitungs-check');
  const row = page.getByRole('row', { name: /E2E Lieferung anlegen/ });
  await expect(row).toContainText('Schritte nicht nummeriert');
  expect(await axe()).toEqual([]);
  await row.getByRole('link', { name: 'E2E Lieferung anlegen prüfen' }).click();
  const numbered = page.locator('.guide-item', { hasText: 'Schritte nummeriert' });
  await numbered.getByRole('button', { name: 'So geht’s' }).click();
  expect(await axe()).toEqual([]);
  await expect(numbered.getByRole('button', { name: 'Als nummerierte Schritte schreiben' })).toBeVisible();
  // zwei Korrekturen am selben Absatz (nummerieren, Menüpfad fett) – „Alle“ übernimmt beide nacheinander
  await page.getByRole('button', { name: 'Alle Korrekturen übernehmen (2)' }).click();
  await expect(page.getByText('2 Korrekturen übernommen.')).toBeVisible();
  await expect(page.locator('.guide-icon.ok')).toHaveCount(11);
  const after = await (await request.get(`/api/v1/chapter-versions/${mine.versionId}`, { headers: h })).json();
  expect(after.sections.find((s: any) => s.code === 'steps').blocks[0]).toMatchObject({ kind: 'list', text: '1. Öffnen Sie **Einkauf > Lieferungen**.\n2. Klicken Sie auf **Neu**.\n3. Wählen Sie den Lieferanten.' });
  // aus der Werkstatt erreichbar
  await page.getByRole('link', { name: 'In der Werkstatt öffnen' }).click();
  await expect(page.getByRole('main').getByRole('link', { name: 'Anleitungs-Check' })).toBeVisible();

  // Stilregel-Bibliothek anlegen und abonnieren
  await request.put('/api/v1/style/rules', { headers: h, data: { phrases: [{ avoid: 'Popup', use: 'Dialogfenster' }] } });
  await page.goto('/schreibstil');
  await page.getByRole('tab', { name: 'Regeln' }).click();
  await page.getByLabel('Name der neuen Bibliothek').fill('E2E Konzernsprache');
  await page.getByRole('button', { name: 'Aus Regeln dieses Projekts anlegen' }).click();
  await expect(page.getByText('Bibliothek aus den Projektregeln angelegt.')).toBeVisible();
  await page.getByRole('button', { name: '+ E2E Konzernsprache (1)' }).click();
  await page.getByRole('button', { name: 'Auswahl speichern' }).click();
  await expect(page.getByText('Bibliotheken gespeichert.')).toBeVisible();
  await expect(page.getByText(/Überdeckt: „Popup“ aus E2E Konzernsprache/)).toBeVisible();
  expect(await axe()).toEqual([]);
  // aufräumen
  await request.put('/api/v1/style/libraries', { headers: h, data: { libraryIds: [] } });
  await request.put('/api/v1/style/rules', { headers: h, data: { phrases: [] } });
});

test('[T-229] Einführung, Leseransicht mit Schritten und Rückmeldung, Vorlagen im Assistenten, Anleitungs-Check vor der Freigabe', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const h = { 'X-User-Id': 'u-admin' };

  // Einführung: über „Einführung“ starten, blättern, mit Esc schließen
  await page.goto('/quellen');
  await page.getByRole('button', { name: 'Einführung' }).click();
  const tour = page.getByRole('dialog', { name: 'Was möchten Sie tun?' });
  await expect(tour).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Start');
  expect(await axe()).toEqual([]);
  await tour.getByRole('button', { name: 'Weiter →' }).click();
  await expect(page.getByRole('dialog', { name: 'Menü nach Arbeitsablauf' })).toBeVisible();
  await expect(page.locator('.tour-target')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('onescm.tour.done'))).toBe('1');

  // Kapitel-Assistent mit Vorlage: Felder vorbelegt, Platzhalter-Hinweis
  await page.goto('/kapitel-assistent');
  await page.getByRole('radio', { name: /Prüfen und genehmigen/ }).check();
  await expect(page.getByLabel('Wozu dient die Anleitung?')).toHaveValue(/prüfen Sie …/);
  await page.getByLabel('Name der Aufgabe').fill('E2E Rechnung prüfen');
  await page.getByLabel('Wozu dient die Anleitung?').fill('Mit dieser Anleitung prüfen Sie eine Rechnung und genehmigen sie.');
  expect(await axe()).toEqual([]);
  await page.getByRole('button', { name: 'Weiter →' }).click();
  await expect(page.getByLabel('Voraussetzung 1', { exact: true })).toHaveValue('Sie haben die Berechtigung „…“');
  await expect(page.getByText(/Platzhalter „…“ – bitte durch konkrete Begriffe ersetzen/)).toBeVisible();

  // Leseransicht: freigegebenes Kapitel über die API anlegen und freigeben
  const created = await (await request.post('/api/v1/chapter-assistant', { headers: { 'X-User-Id': 'u-redaktion' }, data: {
    title: 'E2E Lesen', purpose: 'Mit dieser Anleitung legen Sie eine Notiz an.', steps: ['Öffnen Sie **Notizen › Neu**', 'Klicken Sie auf **Speichern**'], result: 'Die Notiz ist gespeichert.', hints: ['Notizen sehen nur Sie'],
  } })).json();
  expect((await request.post(`/api/v1/chapter-versions/${created.versionId}/submit`, { headers: { 'X-User-Id': 'u-redaktion' }, data: {} })).ok()).toBe(true);
  expect((await request.post(`/api/v1/chapter-versions/${created.versionId}/approve`, { headers: { 'X-User-Id': 'u-freigabe' }, data: { comment: 'ok' } })).ok()).toBe(true);
  await page.goto('/lesen');
  const toc = page.getByRole('navigation', { name: 'Inhaltsverzeichnis' });
  await toc.getByRole('link', { name: 'E2E Lesen' }).click();
  const article = page.getByRole('article', { name: 'E2E Lesen' });
  await expect(article.getByRole('heading', { name: 'Schrittweise Durchführung' })).toBeVisible();
  await article.getByRole('checkbox', { name: /Öffnen Sie Notizen › Neu/ }).check();
  await expect(article.getByText('1 von 2 Schritten erledigt')).toBeVisible();
  await expect(article.getByText('Tipp:')).toBeVisible();
  expect(await axe()).toEqual([]);
  // Rückmeldung als Leser
  await page.evaluate(() => localStorage.setItem('onescm.user', 'u-leser'));
  await page.reload();
  const art2 = page.getByRole('article', { name: 'E2E Lesen' });
  await art2.getByRole('button', { name: 'Nein' }).click();
  await art2.getByLabel(/Was hat gefehlt/).fill('Wo finde ich Notizen anderer?');
  await art2.getByRole('button', { name: 'Rückmeldung senden' }).click();
  await expect(art2.getByRole('status')).toContainText('Danke für Ihre Rückmeldung');
  await page.evaluate(() => localStorage.setItem('onescm.user', 'u-admin'));

  // Redaktion: Rückmeldung im Anleitungs-Check, erledigen; Mindestwert für die Freigabe
  await page.goto('/anleitungs-check');
  await expect(page.getByRole('row', { name: /E2E Lesen/ }).locator('[aria-label*="1 nicht hilfreich"]')).toBeVisible();
  const fbCard = page.locator('.card', { has: page.getByRole('heading', { name: /Rückmeldungen von Leserinnen und Lesern/ }) });
  await expect(fbCard).toContainText('Wo finde ich Notizen anderer?');
  expect(await axe()).toEqual([]);
  await fbCard.getByRole('button', { name: 'Rückmeldung zu E2E Lesen erledigt' }).click();
  await expect(page.getByText('Als erledigt markiert.')).toBeVisible();
  await page.getByLabel('Mindestwert für Einreichen und Freigabe').selectOption('90');
  await expect(page.getByText('Freigabe ab 90 von 100.')).toBeVisible();
  // Freigabe zeigt den Check; schwaches Kapitel liegt unter dem Mindestwert
  const weak = await (await request.post('/api/v1/chapter-assistant', { headers: { 'X-User-Id': 'u-redaktion' }, data: { title: 'E2E Schwach', purpose: 'Zweck …', steps: ['Öffnen Sie …'] } })).json();
  const gate = await (await request.get(`/api/v1/chapter-versions/${weak.versionId}/gate`, { headers: h })).json();
  expect(gate.checks.find((c: any) => c.code === 'guidance_min_score').passed).toBe(false);
  await page.goto('/freigabe');
  await page.getByRole('row', { name: /E2E Schwach/ }).click();
  await expect(page.getByRole('note')).toContainText('Unter dem Mindestwert');
  expect(await axe()).toEqual([]);
  await request.put('/api/v1/guidance/settings', { headers: h, data: { minScore: null } });
});

test('[T-230] Rückmeldungen auswerten mit Aufgabe, eigene Kapitelvorlage aus der Werkstatt, Druckansicht', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const red = { 'X-User-Id': 'u-redaktion' };
  const c = await (await request.post('/api/v1/chapter-assistant', { headers: red, data: {
    title: 'E2E Rückmeldung', purpose: 'Mit dieser Anleitung erfassen Sie eine Reklamation.', prerequisites: ['Sie haben die Berechtigung Service'],
    steps: ['Öffnen Sie **Service › Reklamationen**', 'Klicken Sie auf **Neu**'], result: 'Die Reklamation ist gespeichert.', hints: ['Fotos helfen bei der Prüfung'],
  } })).json();
  for (const [u, comment] of [['u-leser', 'Wo finde ich die Reklamationsnummer?'], ['u-freigabe', 'Reklamationsnummer fehlt']]) {
    await request.post(`/api/v1/chapters/${c.chapterId}/feedback`, { headers: { 'X-User-Id': u }, data: { helpful: false, versionId: c.versionId, comment } });
  }

  // Auswertung: Kapitel oben, häufiger Begriff, Aufgabe aus Rückmeldung
  await page.goto('/rueckmeldungen');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rückmeldungen');
  await expect(page.getByRole('table', { name: 'Anteil nicht hilfreich je Kapitel' })).toContainText('E2E Rückmeldung');
  await expect(page.locator('.word-list')).toContainText('reklamationsnummer');
  expect(await axe()).toEqual([]);
  const item = page.locator('.feedback-list li', { hasText: 'Reklamationsnummer fehlt' });
  await item.getByRole('button', { name: 'Aufgabe erstellen' }).click();
  await item.getByLabel('Zuständig').selectOption({ label: 'Redaktion (Demo)' });
  await item.getByRole('button', { name: 'Erstellen' }).click();
  await expect(page.getByText('Aufgabe erstellt – die Rückmeldung ist erledigt.')).toBeVisible();
  await expect(page.locator('.feedback-list li', { hasText: 'Reklamationsnummer fehlt' })).toContainText('erledigt');

  // Eigene Vorlage aus der Werkstatt, im Assistenten wählbar, umbenennen, löschen
  await page.goto(`/werkstatt/${c.chapterId}`);
  await page.getByRole('button', { name: 'Als Vorlage' }).click();
  const dlg = page.getByRole('dialog', { name: 'Als Vorlage speichern' });
  await expect(dlg.getByLabel('Name der Vorlage')).toHaveValue('E2E Rückmeldung');
  await dlg.getByLabel('Name der Vorlage').fill('E2E Reklamation');
  await dlg.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Vorlage „E2E Reklamation“ gespeichert – im Kapitel-Assistenten wählbar.')).toBeVisible();
  await page.goto('/kapitel-assistent');
  await page.getByRole('radio', { name: /E2E Reklamation/ }).check();
  await expect(page.getByLabel('Wozu dient die Anleitung?')).toHaveValue('Mit dieser Anleitung erfassen Sie eine Reklamation.');
  const own = page.locator('.card', { has: page.getByRole('heading', { name: 'Eigene Vorlagen' }) });
  await own.getByRole('button', { name: 'Vorlage „E2E Reklamation“ bearbeiten' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('E2E Reklamation erfassen');
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Vorlage „E2E Reklamation erfassen“ gespeichert.')).toBeVisible();
  await expect(page.getByRole('radio', { name: /E2E Reklamation erfassen/ })).toBeVisible();
  expect(await axe()).toEqual([]);
  await own.getByRole('button', { name: 'Vorlage „E2E Reklamation erfassen“ löschen' }).click();
  await expect(page.getByRole('radio', { name: /E2E Reklamation/ })).toHaveCount(0);

  // Druckansicht: alle Kapitel mit Inhaltsverzeichnis; im Druck ohne Navigation und Schaltflächen
  await page.goto('/lesen/druck?entwuerfe=1');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Handbuch drucken');
  const toc = page.getByRole('navigation', { name: 'Inhaltsverzeichnis des Handbuchs' });
  await expect(toc.getByRole('link', { name: 'E2E Rückmeldung' })).toBeVisible();
  await expect(page.getByRole('article', { name: 'E2E Rückmeldung' }).getByRole('checkbox')).toHaveCount(2);
  expect(await axe()).toEqual([]);
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.sidebar')).toBeHidden();
  await expect(page.getByRole('button', { name: /Drucken \/ als PDF speichern/ })).toBeHidden();
  await expect(page.getByRole('article', { name: 'E2E Rückmeldung' })).toBeVisible();
  await page.emulateMedia({ media: 'screen' });
});

test('[T-231] Vorlage vollständig bearbeiten, Druck mit Deckblatt und Seitenzahlen, wöchentliche Übersicht', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const red = { 'X-User-Id': 'u-redaktion' };
  const t = await request.post('/api/v1/chapter-templates', { headers: red, data: {
    name: 'E2E Lieferschein', purpose: 'Lieferschein drucken', steps: ['Öffnen Sie **Lager › Lieferscheine**'], result: 'Der Lieferschein ist gedruckt.',
  } });
  expect(t.status()).toBe(201);

  // Vorlage im Dialog bearbeiten: alle Teile, Listen eine Zeile je Eintrag
  await page.goto('/kapitel-assistent');
  const own = page.locator('.card', { has: page.getByRole('heading', { name: 'Eigene Vorlagen' }) });
  await own.getByRole('button', { name: 'Vorlage „E2E Lieferschein“ bearbeiten' }).click();
  const dlg = page.getByRole('dialog', { name: 'Vorlage bearbeiten: E2E Lieferschein' });
  await dlg.getByLabel('Kurzbeschreibung').fill('Für Lagerteams');
  await dlg.getByLabel('Titelvorschlag').fill('Lieferschein drucken');
  await dlg.getByLabel(/^Voraussetzungen/).fill('Sie haben die Berechtigung Lager');
  await dlg.getByLabel(/^Schritte/).fill('');
  // seit Etappe 86/88: der Hinweis steht an der gesperrten Schaltfläche (statt zusätzlich als Alarm)
  await expect(dlg.getByRole('button', { name: 'Speichern' })).toBeDisabled();
  await expect(dlg.getByRole('button', { name: 'Speichern' })).toHaveAccessibleDescription('Noch nötig: mindestens ein Schritt.');
  await dlg.getByLabel(/^Schritte/).fill('Öffnen Sie **Lager › Lieferscheine**\nWählen Sie den Auftrag\nKlicken Sie auf **Drucken**');
  await expect(dlg).toContainText('3 erkannt');
  await dlg.getByLabel(/^Tipps/).fill('Mehrere Aufträge gleichzeitig markieren');
  expect(await axe()).toEqual([]);
  await dlg.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Vorlage „E2E Lieferschein“ gespeichert.')).toBeVisible();
  await expect(own).toContainText('3 Schritte · Für Lagerteams');
  await page.getByRole('radio', { name: /E2E Lieferschein/ }).check();
  await expect(page.getByLabel('Wozu dient die Anleitung?')).toHaveValue('Lieferschein drucken');

  // Druck: Deckblatt mit Projekt, Arbeitsstand, Kapitelzahl; nummeriertes Inhaltsverzeichnis; Kopf-/Fußzeile per @page
  await page.goto('/lesen/druck?entwuerfe=1');
  const cover = page.getByRole('region', { name: 'Deckblatt' });
  await expect(cover).toContainText('Benutzerhandbuch');
  await expect(cover).toContainText('Arbeitsstand');
  await expect(cover).toContainText('enthält nicht freigegebene Entwürfe');
  // jedes Kapitel nummeriert; schon nummerierte Titel („4. Vertragsbearbeitung“) ohne zweite Nummer
  const tocLinks = await page.getByRole('navigation', { name: 'Inhaltsverzeichnis des Handbuchs' }).getByRole('link').allTextContents();
  expect(tocLinks.filter((t) => t !== 'Glossar').every((t) => /^\d+\. \S/.test(t) && !/^\d+\. \d+\./.test(t))).toBe(true);
  expect(await page.locator('style[data-print-header]').textContent()).toContain('Arbeitsstand');
  expect(await axe()).toEqual([]);
  await page.emulateMedia({ media: 'print' });
  await expect(cover).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toBeHidden();
  await page.emulateMedia({ media: 'screen' });

  // Wöchentliche Übersicht: Vorschau, Wochentag (Administration), jetzt senden
  const [chapter] = await (await request.get('/api/v1/chapters', { headers: red })).json();
  expect((await request.post('/api/v1/comments', { headers: { 'X-User-Id': 'u-fachpruefung' }, data: { entityType: 'chapter', entityId: chapter.id, kind: 'task', body: 'E2E Wochenaufgabe', assignee: 'u-admin' } })).ok()).toBe(true);
  await page.goto('/rueckmeldungen');
  const digest = page.locator('.card', { has: page.getByRole('heading', { name: 'Wöchentliche Übersicht' }) });
  await expect(digest.getByRole('heading', { name: /^Ihre Übersicht für \d{4}-W\d{2}$/ })).toBeVisible();
  await expect(digest.getByRole('link', { name: /offene Aufgabe/ })).toBeVisible();
  await digest.getByLabel('Senden am').selectOption({ label: 'Freitag' });
  await expect(page.getByText('Übersicht kommt jetzt jeden Freitag.')).toBeVisible();
  expect(await axe()).toEqual([]);
  await digest.getByRole('button', { name: 'Jetzt senden' }).click();
  await expect(page.getByText(/^Übersicht an \d+ Person/)).toBeVisible();
  await expect(digest).toContainText('Zuletzt gesendet: ');
  await digest.getByLabel('Senden am').selectOption({ label: 'Montag' });
});

test('[T-232] Leseransicht: Suche mit Hervorhebung, Glossar-Erklärungen; Druck je Rolle im Firmen-Layout mit Glossar; Vorlagen kopieren, exportieren, importieren', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const red = { 'X-User-Id': 'u-redaktion' };
  const c = await (await request.post('/api/v1/chapter-assistant', { headers: red, data: {
    title: 'E2E Lieferschein', purpose: 'Mit dieser Anleitung drucken Sie einen Lieferschein.', steps: ['Öffnen Sie **Lager › Lieferscheine**', 'Klicken Sie auf **Drucken**'],
    result: 'Der Lieferschein ist gedruckt.', hints: ['Den Druckerschacht stellen Sie im DMS ein.'],
  } })).json();
  expect((await request.post(`/api/v1/chapter-versions/${c.versionId}/submit`, { headers: red, data: {} })).ok()).toBe(true);
  expect((await request.post(`/api/v1/chapter-versions/${c.versionId}/approve`, { headers: { 'X-User-Id': 'u-freigabe' }, data: { comment: 'ok' } })).ok()).toBe(true);
  const adm = { 'X-User-Id': 'u-admin' };
  const term0 = await request.post('/api/v1/terminology', { headers: adm, data: { preferred: 'Lieferschein', definition: 'Beleg, der eine Warensendung begleitet.' } });
  expect(term0.status(), await term0.text()).toBe(201);
  expect((await request.post('/api/v1/abbreviations', { headers: red, data: { abbreviation: 'DMS', expansion: 'Dealer-Management-System' } })).status()).toBe(201);

  // Suche: Treffer mit Ausschnitt, Kapitel öffnet mit markierten Wörtern
  await page.goto('/lesen');
  await page.getByRole('searchbox', { name: 'Im Handbuch suchen' }).fill('Druckerschacht');
  const results = page.getByRole('list', { name: 'Suchergebnisse' });
  await expect(results.getByRole('link', { name: 'E2E Lieferschein' })).toBeVisible();
  await expect(results.locator('mark').first()).toHaveText(/Druckerschacht/i);
  await expect(page.locator('#reader-q-status')).toHaveText('1 Kapitel gefunden');
  await results.getByRole('link', { name: 'E2E Lieferschein' }).click();
  await expect(page).toHaveURL(/\?q=Druckerschacht/);
  const article = page.getByRole('article', { name: 'E2E Lieferschein' });
  await expect(article.getByRole('status')).toHaveText(/1 Treffer für „Druckerschacht“ markiert\./);
  expect(await page.evaluate(() => (CSS as any).highlights?.has('reader-search'))).toBe(true);
  expect(await axe()).toEqual([]);
  await article.getByRole('button', { name: 'Markierung entfernen' }).click();
  await expect(page).not.toHaveURL(/\?q=/);

  // Glossar: Begriff und Abkürzung erklären sich per Klick, Esc schließt; Schritt-Kästchen behalten ihren Namen
  const term = article.getByRole('button', { name: 'Lieferschein', exact: true }).first();
  // nach „Markierung entfernen“ rendert der Artikel neu – ein Klick in diesem Moment kann ins Leere gehen, daher erneut versuchen
  await expect(async () => {
    if ((await term.getAttribute('aria-expanded')) !== 'true') await term.click();
    await expect(page.getByRole('tooltip')).toHaveText('Lieferschein: Beleg, der eine Warensendung begleitet.', { timeout: 1500 });
  }).toPass();
  await expect(term).toHaveAttribute('aria-expanded', 'true');
  expect(await axe()).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await article.getByRole('button', { name: 'DMS', exact: true }).hover();
  await expect(page.getByRole('tooltip')).toHaveText('DMS = Dealer-Management-System');
  await expect(article.getByRole('checkbox', { name: /Öffnen Sie Lager › Lieferscheine/ })).toBeVisible();

  // Druck für eine Rolle im Firmen-Layout: Deckblatt mit Firma und Vertraulichkeit, Glossar-Anhang
  expect((await request.put('/api/v1/layout', { headers: adm, data: { companyName: 'Muster AG', confidentiality: 'VERTRAULICH', footerText: 'Nur intern' } })).ok()).toBe(true);
  await page.goto('/lesen/druck');
  await page.getByLabel('Für Rolle').selectOption({ label: 'Dealer' });
  await expect(page).toHaveURL(/rolle=dealer/);
  const cover = page.getByRole('region', { name: 'Deckblatt' });
  await expect(cover).toContainText('Muster AG · Benutzerhandbuch');
  await expect(cover).toContainText('für Dealer');
  await expect(cover).toContainText('VERTRAULICH');
  await expect(page.getByRole('group', { name: 'Was drucken?' }).getByRole('combobox').first()).toHaveValue('');
  const glossary = page.getByRole('region', { name: 'Glossar' });
  await expect(glossary).toContainText('Beleg, der eine Warensendung begleitet.');
  await expect(glossary).toContainText('Dealer-Management-System');
  // Kopf-/Fußzeile als Stilblock der Druckseite (zum selben Stand wie das Deckblatt gerendert)
  const header = () => page.locator('style[data-print-header]').textContent();
  // Rolle muss noch gewählt sein (grenzt ab: verlorene Auswahl oder veraltete Kopfzeile)
  await expect(page).toHaveURL(/rolle=dealer/);
  await expect(cover).toContainText('für Dealer');
  await expect.poll(header).toContain('für Dealer');
  await expect.poll(header).toContain('Nur intern');
  expect(await axe()).toEqual([]);
  await request.put('/api/v1/layout', { headers: adm, data: { companyName: null, confidentiality: null, footerText: null } });

  // Vorlagen: mitgelieferte kopieren, duplizieren, exportieren, wieder importieren
  await page.goto('/kapitel-assistent');
  const own = page.locator('.card', { has: page.getByRole('heading', { name: 'Eigene Vorlagen' }) });
  const copied = 'Suchen und filtern';
  await own.getByLabel('Vorlage kopieren').selectOption({ label: copied });
  await own.getByRole('button', { name: 'Als eigene Vorlage kopieren' }).click();
  await expect(page.getByText(new RegExp(`^Kopie „${copied} \\(Kopie\\)( \\(\\d+\\))?“ angelegt – jetzt anpassen\\.$`))).toBeVisible();
  const name = (await own.locator('.own-templates li strong').filter({ hasText: copied }).first().textContent())!;
  await own.getByRole('button', { name: `Vorlage „${name}“ duplizieren` }).click();
  await expect(own.locator('.own-templates li strong').getByText(`${name} (Kopie)`, { exact: true })).toBeVisible();
  expect(await axe()).toEqual([]);
  const dl = page.waitForEvent('download');
  await own.getByRole('button', { name: `Vorlage „${name} (Kopie)“ exportieren` }).click();
  const file = await (await dl).path();
  const fs = await import('node:fs');
  const data = JSON.parse(fs.readFileSync(file!, 'utf8'));
  expect(data).toMatchObject({ format: 'onescm-chapter-templates', templates: [{ name: `${name} (Kopie)` }] });
  await own.locator('input[type=file]').setInputFiles({ name: 'vorlage.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
  await expect(page.getByText('1 Vorlage importiert (1 umbenannt, da der Name schon vergeben war).')).toBeVisible();
  await expect(own.locator('.own-templates li strong').getByText(`${name} (Kopie) (2)`, { exact: true })).toBeVisible();
  await own.locator('input[type=file]').setInputFiles({ name: 'kaputt.json', mimeType: 'application/json', buffer: Buffer.from('kein json') });
  await expect(page.getByText('Die Datei ist kein gültiges JSON – bitte eine exportierte Vorlagendatei wählen.')).toBeVisible();
});

test('[T-233] Siehe auch und häufige Fragen unter dem Kapitel, Verweise pflegen, FAQ-Seite; Lesezeichen, zuletzt gelesen, neue und geänderte Kapitel', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const red = { 'X-User-Id': 'u-redaktion' };
  const mk = async (title: string, purpose: string, steps: string[]) => {
    const c = await (await request.post('/api/v1/chapter-assistant', { headers: red, data: { title, purpose, steps, result: 'Erledigt.' } })).json();
    expect((await request.post(`/api/v1/chapter-versions/${c.versionId}/submit`, { headers: red, data: {} })).ok()).toBe(true);
    expect((await request.post(`/api/v1/chapter-versions/${c.versionId}/approve`, { headers: { 'X-User-Id': 'u-freigabe' }, data: { comment: 'ok' } })).ok()).toBe(true);
    return c;
  };
  const a = await mk('E2E Rechnung drucken', 'Mit dieser Anleitung drucken Sie eine Rechnung für einen Kundenauftrag.', ['Öffnen Sie **Buchhaltung › Rechnungen**', 'Wählen Sie die Rechnung', 'Klicken Sie auf **Rechnung drucken**']);
  await mk('E2E Rechnung stornieren', 'Mit dieser Anleitung stornieren Sie eine falsche Rechnung eines Kundenauftrags.', ['Öffnen Sie **Buchhaltung › Rechnungen**', 'Wählen Sie die Rechnung', 'Klicken Sie auf **Stornieren**']);
  await request.post('/api/v1/faq', { headers: red, data: { question: 'Wie drucke ich eine Rechnung erneut?', answer: 'Öffnen Sie die Rechnung in der Buchhaltung und drucken Sie sie erneut.', status: 'published' } });

  // Siehe auch (automatisch) und passende FAQ
  await page.goto(`/lesen/${a.chapterId}`);
  const article = page.getByRole('article', { name: 'E2E Rechnung drucken' });
  const related = article.getByRole('region', { name: 'Siehe auch' });
  await expect(related.getByRole('link', { name: 'E2E Rechnung stornieren' })).toBeVisible();
  await article.getByText('Wie drucke ich eine Rechnung erneut?').click();
  await expect(article.getByText('Öffnen Sie die Rechnung in der Buchhaltung')).toBeVisible();
  expect(await axe()).toEqual([]);
  // Verweise pflegen: Vorschlag ausblenden, Kapitel manuell verweisen
  await related.getByRole('button', { name: 'Verweise bearbeiten' }).click();
  await related.getByRole('button', { name: 'Vorschlag „E2E Rechnung stornieren“ ausblenden' }).click();
  await expect(page.getByText('Vorschlag ausgeblendet.')).toBeVisible();
  await expect(related.getByRole('link', { name: 'E2E Rechnung stornieren' })).toHaveCount(0);
  await related.getByLabel('Kapitel verweisen').selectOption({ label: 'E2E Rechnung stornieren' });
  await related.getByRole('button', { name: 'Hinzufügen' }).click();
  await expect(page.getByText('Verweis hinzugefügt.')).toBeVisible();
  await expect(related.getByRole('link', { name: 'E2E Rechnung stornieren' })).toBeVisible();
  expect(await axe()).toEqual([]);
  await related.getByRole('button', { name: 'Fertig' }).click();

  // Lesezeichen und zuletzt gelesen
  await article.getByRole('button', { name: 'Merken' }).click();
  await expect(article.getByRole('button', { name: 'Gemerkt' })).toHaveAttribute('aria-pressed', 'true');
  const toc = page.getByRole('navigation', { name: 'Inhaltsverzeichnis' });
  await expect(toc.getByRole('heading', { name: 'Lesezeichen' })).toBeVisible();
  await expect(toc.getByRole('link', { name: 'E2E Rechnung drucken' }).first()).toBeVisible();
  await expect(toc.getByRole('heading', { name: 'Zuletzt gelesen' })).toBeVisible();

  // neues Kapitel seit dem letzten Besuch
  await mk('E2E Rechnung korrigieren', 'Mit dieser Anleitung korrigieren Sie eine Rechnung.', ['Öffnen Sie **Buchhaltung › Rechnungen**', 'Klicken Sie auf **Korrigieren**']);
  await page.reload();
  await expect(page.getByRole('note')).toContainText(/neu für Sie oder wurden? seit Ihrem letzten Lesen geändert/);
  await expect(toc.locator('li', { hasText: 'E2E Rechnung korrigieren' }).getByText('Neu')).toBeVisible();
  expect(await axe()).toEqual([]);
  // das neue Kapitel öffnen: Hinweis nennt es, Markierung im Inhalt entfällt, keine weiteren gezählt
  await toc.getByRole('link', { name: 'E2E Rechnung korrigieren' }).click();
  // (andere Tests der Suite legen weitere Kapitel an, die hier ebenfalls „neu“ sein können – daher nur der Kapitelteil)
  await expect(page.getByRole('note')).toContainText('Dieses Kapitel ist neu für Sie.');
  await expect(toc.locator('li', { hasText: 'E2E Rechnung korrigieren' }).getByText('Neu')).toHaveCount(0);
  await toc.getByRole('link', { name: 'E2E Rechnung drucken' }).last().click();
  await expect(page.getByRole('article', { name: 'E2E Rechnung drucken' })).toBeVisible();
  await expect(page.getByText(/^Dieses Kapitel (ist neu für Sie|wurde seit)/)).toHaveCount(0);
  await page.getByRole('article', { name: 'E2E Rechnung drucken' }).getByRole('button', { name: 'Gemerkt' }).click();
  await expect(toc.getByRole('heading', { name: 'Lesezeichen' })).toHaveCount(0);
  // direkt über einen Link geöffnet, der eigene Stand lädt langsamer als das Kapitel: der Hinweis bleibt erhalten
  const deep = await mk('E2E Mahnung versenden', 'Mit dieser Anleitung versenden Sie eine Zahlungserinnerung an säumige Kunden.', ['Öffnen Sie **Mahnwesen › Erinnerungen**', 'Klicken Sie auf **Versenden**']);
  await page.route('**/api/v1/reader/me', async (route) => (await new Promise((r) => setTimeout(r, 800)), route.continue().catch(() => undefined)));
  await page.goto(`/lesen/${deep.chapterId}`);
  await expect(page.getByRole('note')).toContainText('Dieses Kapitel ist neu für Sie.');
  await page.unrouteAll({ behavior: 'wait' });

  // FAQ-Seite
  await page.goto('/lesen/faq');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Häufige Fragen');
  await page.getByLabel('Fragen filtern').fill('Rechnung');
  await page.getByText('Wie drucke ich eine Rechnung erneut?').click();
  await expect(page.getByText('Öffnen Sie die Rechnung in der Buchhaltung')).toBeVisible();
  expect(await axe()).toEqual([]);
});

test('[T-234] Lesen in Englisch mit Rückfall-Hinweis und übersetztem Glossar; Siehe auch und FAQ im Druck und in der Online-Hilfe; Lesezeichen mit Notizen', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const red = { 'X-User-Id': 'u-redaktion' };
  const adm = { 'X-User-Id': 'u-admin' };
  expect((await request.patch('/api/v1/projects/p_default', { headers: adm, data: { languages: ['en'] } })).ok()).toBe(true);
  const mk = async (title: string, purpose: string, steps: string[]) => {
    const c = await (await request.post('/api/v1/chapter-assistant', { headers: red, data: { title, purpose, steps, result: 'Erledigt.' } })).json();
    expect((await request.post(`/api/v1/chapter-versions/${c.versionId}/submit`, { headers: red, data: {} })).ok()).toBe(true);
    expect((await request.post(`/api/v1/chapter-versions/${c.versionId}/approve`, { headers: { 'X-User-Id': 'u-freigabe' }, data: { comment: 'ok' } })).ok()).toBe(true);
    return c;
  };
  const a = await mk('E2E Packliste drucken', 'Mit dieser Anleitung drucken Sie die Packliste einer Sendung.', ['Öffnen Sie **Versand › Sendungen**', 'Klicken Sie auf **Packliste drucken**']);
  const b = await mk('E2E Packliste ändern', 'Mit dieser Anleitung ändern Sie die Packliste einer Sendung.', ['Öffnen Sie **Versand › Sendungen**', 'Klicken Sie auf **Packliste ändern**']);
  await request.post('/api/v1/faq', { headers: red, data: { question: 'Wo finde ich die Packliste einer Sendung?', answer: 'Unter Versand › Sendungen.', status: 'published' } });
  // Kapitel a vollständig ins Englische übersetzen und freigeben; b bleibt deutsch
  const tr = await (await request.post('/api/v1/translations', { headers: red, data: { chapterId: a.chapterId, language: 'en' } })).json();
  const d = await (await request.get(`/api/v1/translations/${tr.id}`, { headers: red })).json();
  for (const blk of d.sections.flatMap((s: any) => s.blocks)) {
    const text = blk.sourceText.startsWith('Mit dieser') ? 'With this guide you print the packing list of a shipment.'
      : blk.sourceText.includes('Versand') ? '1. Open **Shipping › Shipments**\n2. Click **Print packing list**' : `EN ${blk.sourceText}`;
    expect((await request.patch(`/api/v1/translation-blocks/${blk.id}`, { headers: red, data: { text } })).ok()).toBe(true);
  }
  await request.patch(`/api/v1/translations/${tr.id}`, { headers: red, data: { title: 'E2E Print packing list' } });
  expect((await request.post(`/api/v1/translations/${tr.id}/approve`, { headers: { 'X-User-Id': 'u-freigabe' }, data: { comment: 'ok' } })).ok()).toBe(true);

  // Terminologie: Übersetzung für das Glossar pflegen
  expect((await request.post('/api/v1/terminology', { headers: adm, data: { preferred: 'Packliste', definition: 'Liste aller Teile einer Sendung.' } })).status()).toBe(201);
  await page.goto('/terminologie');
  await page.getByRole('row', { name: /Packliste/ }).getByRole('button', { name: 'Bearbeiten' }).click();
  await page.getByLabel('Englisch: Begriff').fill('Packing list');
  await page.locator('.term-lang').getByLabel('Definition').fill('List of all parts in a shipment.');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Begriff gespeichert.')).toBeVisible();
  await expect(page.getByRole('row', { name: /Packliste/ }).getByText('EN', { exact: true })).toBeVisible();

  // Leseransicht auf Englisch: übersetzter Titel und Text, englisches Glossar
  await page.goto(`/lesen/${a.chapterId}`);
  await page.getByLabel('Sprache').selectOption('en');
  const article = page.getByRole('article', { name: 'E2E Print packing list' });
  await expect(article.getByText('Shipping › Shipments')).toBeVisible();
  await expect(article).toHaveAttribute('lang', 'en');
  // das englische Glossar lädt getrennt vom Text; ein Neuaufbau beim Nachladen kann die offene Erklärung schließen
  await expect(async () => {
    const term = article.getByRole('button', { name: 'packing list' }).first();
    if ((await term.getAttribute('aria-expanded')) !== 'true') await term.click();
    await expect(page.getByRole('tooltip')).toContainText('List of all parts in a shipment.', { timeout: 1000 });
  }).toPass();
  await page.keyboard.press('Escape');
  // Beschriftungen der Leseransicht folgen der Sprache (ADR-074)
  const toc = page.getByRole('navigation', { name: 'Table of contents' });
  await expect(toc.getByRole('heading', { name: 'Contents' })).toBeVisible();
  await expect(toc.getByRole('link', { name: 'E2E Print packing list' }).first()).toBeVisible();
  expect(await axe()).toEqual([]);
  // nicht übersetztes Kapitel: deutsch mit Hinweis
  await toc.getByRole('link', { name: 'E2E Packliste ändern' }).first().click();
  await expect(page.getByRole('article', { name: 'E2E Packliste ändern' }).getByText('This chapter has not been translated into English yet – you are reading the German version.')).toBeVisible();
  // Sprache bleibt gemerkt
  await page.reload();
  await expect(page.getByLabel('Language')).toHaveValue('en');
  expect(await axe()).toEqual([]);

  // Lesezeichen mit Notiz
  await page.getByRole('article', { name: 'E2E Packliste ändern' }).getByRole('button', { name: 'Bookmark' }).click();
  await toc.getByRole('link', { name: 'All bookmarks and notes' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Lesezeichen');
  await page.getByLabel('Lesezeichen filtern').fill('Packliste ändern');
  await page.getByRole('textbox', { name: 'Notiz zu „E2E Packliste ändern“' }).fill('Vor der Inventur prüfen');
  await page.getByRole('button', { name: 'Notiz speichern: „E2E Packliste ändern“' }).click();
  await expect(page.getByText('Notiz gespeichert.')).toBeVisible();
  await page.getByLabel('Lesezeichen filtern').fill('Inventur');
  await expect(page.getByRole('link', { name: 'E2E Packliste ändern' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Als CSV speichern' }).click();
  const csv = fs.readFileSync(await (await download).path(), 'utf8');
  expect(csv).toContain('"E2E Packliste ändern";"Vor der Inventur prüfen"');
  expect(await axe()).toEqual([]);
  await page.getByRole('link', { name: 'E2E Packliste ändern' }).click();
  await expect(page.getByText('Vor der Inventur prüfen')).toBeVisible();
  await page.goto('/lesen/lesezeichen');
  await page.getByRole('button', { name: 'Lesezeichen „E2E Packliste ändern“ entfernen' }).click();
  await expect(page.getByText('Lesezeichen „E2E Packliste ändern“ entfernt.')).toBeVisible();

  // Druck auf Englisch: Siehe auch mit Kapitelnummer, FAQ-Anhang, Rückfall-Hinweis
  await page.goto('/lesen/druck?sprache=en');
  await expect(page.getByLabel('Sprache')).toHaveValue('en');
  const printed = page.getByRole('article', { name: 'E2E Print packing list' });
  // (Kapitel anderer Tests können ebenfalls verweisen – daher nur „enthält“)
  await expect(printed.locator('.print-see')).toContainText('See also:');
  await expect(printed.locator('.print-see')).toContainText(/Chapter \d+ “E2E Packliste ändern”/);
  await expect(page.getByRole('article', { name: 'E2E Packliste ändern' }).getByText('(not translated yet – German version)')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Frequently asked questions' })).toBeVisible();
  await expect(page.locator('#faq').getByText('Wo finde ich die Packliste einer Sendung?')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Drucken / als PDF speichern' })).toBeEnabled();

  // Online-Hilfe: Siehe auch als Links auf die Hilfe der anderen Kapitel, passende FAQ
  expect((await request.post('/api/v1/help-contexts', { headers: red, data: { key: 'e2e.pack.print', chapterId: a.chapterId } })).ok()).toBe(true);
  expect((await request.post('/api/v1/help-contexts', { headers: red, data: { key: 'e2e.pack.edit', chapterId: b.chapterId } })).ok()).toBe(true);
  const help = await (await request.get('/api/v1/context-help/e2e.pack.print', { headers: red })).json();
  expect(help.related).toContainEqual({ chapterId: b.chapterId, title: 'E2E Packliste ändern', contextKey: 'e2e.pack.edit' });
  expect(help.faq.map((f: any) => f.question)).toContain('Wo finde ich die Packliste einer Sendung?');
});

test('[T-235] Leseransicht auf Französisch mit Übersetzung anfordern, Notiz direkt im Kapitel, gewünschte Übersetzungen für die Redaktion, Druck mit französischen Beschriftungen', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const red = { 'X-User-Id': 'u-redaktion' };
  expect((await request.patch('/api/v1/projects/p_default', { headers: { 'X-User-Id': 'u-admin' }, data: { languages: ['en', 'fr'] } })).ok()).toBe(true);
  const c = await (await request.post('/api/v1/chapter-assistant', { headers: red, data: {
    title: 'E2E Retoure buchen', purpose: 'Mit dieser Anleitung buchen Sie eine Retoure.', steps: ['Öffnen Sie **Lager › Retouren**', 'Klicken Sie auf **Buchen**'], hints: ['Retouren ohne Lieferschein prüfen.'], result: 'Erledigt.',
  } })).json();
  expect((await request.post(`/api/v1/chapter-versions/${c.versionId}/submit`, { headers: red, data: {} })).ok()).toBe(true);
  expect((await request.post(`/api/v1/chapter-versions/${c.versionId}/approve`, { headers: { 'X-User-Id': 'u-freigabe' }, data: { comment: 'ok' } })).ok()).toBe(true);

  // Leseransicht auf Französisch: Beschriftungen französisch, Kapiteltext deutsch mit Hinweis
  await page.goto(`/lesen/${c.chapterId}?lang=fr`);
  const toc = page.getByRole('navigation', { name: 'Table des matières' });
  await expect(toc.getByRole('heading', { name: 'Sommaire' })).toBeVisible();
  await expect(page.getByLabel('Langue')).toHaveValue('fr');
  const article = page.getByRole('article', { name: 'E2E Retoure buchen' });
  await expect(article.getByText('Ce chapitre n’est pas encore traduit en français – vous lisez la version allemande.')).toBeVisible();
  await expect(article.getByText('0 étapes sur 2 terminées')).toBeVisible();
  await expect(article.getByRole('heading', { name: 'Ce chapitre vous a-t-il été utile ?' })).toBeVisible();
  // Hinweise im Kapiteltext in dessen Sprache (deutsche Fassung → „Tipp“)
  await expect(article.getByText('Tipp:')).toBeVisible();
  // Übersetzung anfordern
  await article.getByRole('button', { name: 'Demander une traduction' }).click();
  await article.getByRole('button', { name: 'Envoyer la demande' }).click();
  await expect(article.getByText('Traduction demandée – la rédaction a été informée.')).toBeVisible();
  expect(await axe()).toEqual([]);

  // Notiz direkt im Kapitel: anlegen (merkt das Kapitel), ändern, löschen
  await article.getByRole('button', { name: 'Ajouter une note' }).click();
  await article.getByRole('textbox', { name: 'Votre note sur ce chapitre' }).fill('Avec le chef d’équipe');
  expect(await axe()).toEqual([]);
  await article.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Note enregistrée.')).toBeVisible();
  await expect(article.getByText('Avec le chef d’équipe')).toBeVisible();
  await expect(article.getByRole('button', { name: 'Signet ajouté' })).toHaveAttribute('aria-pressed', 'true');
  await article.getByRole('button', { name: 'Modifier la note' }).click();
  await article.getByRole('textbox', { name: 'Votre note sur ce chapitre' }).fill('Avec le chef d’équipe, le lundi');
  await article.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(article.getByText('Avec le chef d’équipe, le lundi')).toBeVisible();
  await article.getByRole('button', { name: 'Modifier la note' }).click();
  await article.getByRole('button', { name: 'Supprimer la note' }).click();
  await expect(page.getByText('Note supprimée.')).toBeVisible();
  await expect(article.getByRole('button', { name: 'Ajouter une note' })).toBeVisible();

  // Redaktion: gewünschte Übersetzungen, direkt anlegen
  await page.goto('/uebersetzungen');
  const wishes = page.locator('.card', { hasText: 'Gewünschte Übersetzungen' });
  const row = wishes.getByRole('row', { name: /E2E Retoure buchen/ });
  await expect(row).toContainText('Französisch');
  await expect(row).toContainText('fehlt');
  expect(await axe()).toEqual([]);
  await row.getByRole('button', { name: '„E2E Retoure buchen“ übersetzen (Französisch)' }).click();
  await expect(page.getByText('Übersetzung Französisch angelegt.')).toBeVisible();
  await expect(row).toContainText('in Arbeit');

  // Druck auf Französisch: Deckblatt, Inhaltsverzeichnis und Seitenzahlen französisch
  await page.goto('/lesen/druck?sprache=fr');
  await expect(page.getByRole('region', { name: 'Page de garde' })).toContainText('Manuel utilisateur');
  await expect(page.getByRole('navigation', { name: 'Table des matières du manuel' }).getByRole('heading', { name: 'Sommaire' })).toBeVisible();
  await expect(page.getByRole('article', { name: 'E2E Retoure buchen' }).getByText('(pas encore traduit – version allemande)')).toBeVisible();
  await expect.poll(() => page.locator('style[data-print-header]').textContent()).toContain('"Page " counter(page) " sur " counter(pages)');
  expect(await axe()).toEqual([]);
});

test('[T-236] Häufige Fragen übersetzen und freigeben, KI-Vorschlag; FAQ-Seite auf Englisch; Leseransicht und Druck auf Polnisch', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const red = { 'X-User-Id': 'u-redaktion' };
  expect((await request.patch('/api/v1/projects/p_default', { headers: { 'X-User-Id': 'u-admin' }, data: { languages: ['en', 'pl'] } })).ok()).toBe(true);
  const c = await (await request.post('/api/v1/chapter-assistant', { headers: red, data: {
    title: 'E2E Rechnung stornieren FAQ', purpose: 'Mit dieser Anleitung stornieren Sie eine Rechnung.', steps: ['Öffnen Sie **Rechnungen**', 'Klicken Sie auf **Stornieren**'], result: 'Erledigt.',
  } })).json();
  expect((await request.post(`/api/v1/chapter-versions/${c.versionId}/submit`, { headers: red, data: {} })).ok()).toBe(true);
  expect((await request.post(`/api/v1/chapter-versions/${c.versionId}/approve`, { headers: { 'X-User-Id': 'u-freigabe' }, data: { comment: 'ok' } })).ok()).toBe(true);
  await request.post('/api/v1/faq', { headers: red, data: { question: 'E2E Wie storniere ich eine Rechnung?', answer: 'Öffnen Sie die Rechnung und klicken Sie auf **Stornieren**.', status: 'published' } });
  await request.post('/api/v1/faq', { headers: red, data: { question: 'E2E Wer darf Rechnungen löschen?', answer: 'Nur die Buchhaltung.', status: 'published' } });

  // Stammdaten › FAQ: englische Übersetzung von Hand, freigeben; polnisch als KI-Vorschlag
  await page.goto('/stammdaten/faq');
  const entry = page.locator('details.faq-entry', { hasText: 'E2E Wie storniere ich eine Rechnung?' });
  await entry.locator('summary').click();
  const tr = entry.getByRole('region', { name: 'Übersetzungen zu „E2E Wie storniere ich eine Rechnung?“' });
  await tr.getByRole('button', { name: 'Englisch übersetzen' }).click();
  await tr.getByLabel('Frage (Englisch)').fill('E2E How do I cancel an invoice?');
  await tr.getByLabel('Antwort (Englisch, Markdown)').fill('Open the invoice and click **Cancel**.');
  await tr.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Übersetzung gespeichert.')).toBeVisible();
  await expect(tr.getByRole('listitem').filter({ hasText: 'Englisch' })).toContainText('Entwurf');
  // Vier-Augen-Prinzip: wer übersetzt hat, gibt nicht frei
  await expect(tr.getByRole('button', { name: 'Englisch freigeben' })).toBeDisabled();
  await expect(tr.getByText('Freigabe durch eine andere Person (Vier-Augen-Prinzip)')).toBeVisible();
  expect(await axe()).toEqual([]);
  await page.getByLabel('Demo-Benutzer').selectOption('u-freigabe');
  await page.goto('/stammdaten/faq');
  await entry.locator('summary').click();
  await tr.getByRole('button', { name: 'Englisch freigeben' }).click();
  await expect(page.getByText('Übersetzung Englisch freigegeben.')).toBeVisible();
  await expect(tr.getByRole('listitem').filter({ hasText: 'Englisch' })).toContainText('freigegeben');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  await page.goto('/stammdaten/faq');
  await entry.locator('summary').click();
  await tr.getByRole('button', { name: 'Polnisch: KI-Vorschlag' }).click();
  await expect(page.getByText('KI-Vorschlag Polnisch erstellt – bitte prüfen und freigeben.')).toBeVisible();
  await expect(tr.getByRole('listitem').filter({ hasText: 'Polnisch' })).toContainText('KI-Vorschlag');
  await expect(entry.locator('summary')).toContainText('EN ✓');
  expect(await axe()).toEqual([]);

  // FAQ-Seite auf Englisch: übersetzte Frage englisch, nicht übersetzte deutsch mit Kennzeichen
  await page.goto('/lesen/faq?lang=en');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Frequently asked questions');
  await expect(page.getByText('Some questions have not been translated yet and appear in German.')).toBeVisible();
  await page.getByLabel('Filter questions').fill('E2E');
  await page.getByText('E2E How do I cancel an invoice?').click();
  await expect(page.getByText('Open the invoice and click')).toBeVisible();
  await expect(page.locator('details.faq-item', { hasText: 'E2E Wer darf Rechnungen löschen?' })).toHaveAttribute('lang', 'de');
  expect(await axe()).toEqual([]);

  // Leseransicht auf Polnisch: Beschriftungen polnisch, Kapitel deutsch mit Hinweis
  await page.goto(`/lesen/${c.chapterId}?lang=pl`);
  await expect(page.getByLabel('Język')).toHaveValue('pl');
  const article = page.getByRole('article', { name: 'E2E Rechnung stornieren FAQ' });
  await expect(article.getByText('Ten rozdział nie został jeszcze przetłumaczony na język polski – czytasz wersję niemiecką.')).toBeVisible();
  await expect(article.getByRole('button', { name: 'Poproś o tłumaczenie' })).toBeVisible();
  await expect(article.getByRole('heading', { name: 'Czy ten rozdział był pomocny?' })).toBeVisible();
  expect(await axe()).toEqual([]);

  // Druck auf Polnisch
  await page.goto('/lesen/druck?sprache=pl');
  await expect(page.getByRole('region', { name: 'Strona tytułowa' })).toContainText('Podręcznik użytkownika');
  await expect.poll(() => page.locator('style[data-print-header]').textContent()).toContain('"Strona " counter(page) " z " counter(pages)');
});

test('[T-237] oneSCM_Metadaten: Übersicht, Chunks je Überschrift labeln und filtern, Frage und Antwort mit Quelle und Labels speichern, Labelkatalog auf Englisch', async ({ page }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  // Übersicht: Demo-Quellen je Format, sechs Labelgruppen
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Übersicht' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'oneSCM_Metadaten' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Markdown', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Navigation im System' })).toBeVisible();
  expect(await axe()).toEqual([]);

  // Chunks je Überschrift: einen Chunk labeln, danach nach dem Label filtern
  await page.goto('/metadaten/chunks');
  await page.getByLabel('Im Text suchen').fill('MO-Check');
  const chunk = page.locator('article.md-chunk').first();
  await expect(chunk).toBeVisible();
  const seq = (await chunk.locator('strong').first().textContent())!.trim();
  await chunk.getByLabel(`Label für Chunk ${seq} hinzufügen`).selectOption({ label: 'Vertragserstellung › MO Checks' });
  await expect(page.getByText('1 Zuordnung(en) hinzugefügt.')).toBeVisible();
  await expect(chunk.locator('.md-label', { hasText: 'Vertragserstellung › MO Checks' })).toBeVisible();
  expect(await axe()).toEqual([]);
  await page.getByLabel('Im Text suchen').fill('');
  await page.getByLabel('Nach Label filtern').selectOption({ label: 'Vertragserstellung › MO Checks' });
  await expect(page.locator('article.md-chunk')).toHaveCount(1);
  // gesammelt labeln in der Tabellenansicht
  await page.getByLabel('Ansicht').selectOption('table');
  await page.getByLabel('Alle auf dieser Seite auswählen').check();
  await page.getByLabel('Label für die Auswahl').selectOption({ label: 'MO (Market Operation)' });
  await page.getByRole('button', { name: 'Hinzufügen', exact: true }).click();
  await expect(page.getByText('1 Zuordnung(en) hinzugefügt.')).toBeVisible();
  expect(await axe()).toEqual([]);

  // Frage und Antwort mit Quelle und Labels speichern
  await page.goto('/metadaten/fragen');
  await page.getByLabel('Frage', { exact: true }).fill('E2E Wer führt den MO-Check durch?');
  await page.getByLabel('Antwort', { exact: true }).fill('Die Market Operation prüft den Vertrag im MO-Check [1].');
  await page.getByLabel('Label zur Antwort hinzufügen').selectOption({ label: 'MO (Market Operation)' });
  await page.getByLabel('Chunk als Quelle suchen').fill('MO-Check');
  await page.locator('.md-found li button').first().click();
  await expect(page.locator('.md-source')).toHaveCount(1);
  expect(await axe()).toEqual([]);
  await page.getByRole('button', { name: 'Anlegen' }).click();
  await expect(page.getByText('Frage und Antwort angelegt.')).toBeVisible();
  const row = page.getByRole('row', { name: /E2E Wer führt den MO-Check durch\?/ });
  await row.getByRole('button', { name: /E2E Wer führt/ }).click();
  await expect(page.locator('.md-excerpt')).toHaveCount(1);
  await expect(row.locator('.md-label', { hasText: 'MO (Market Operation)' })).toBeVisible();
  expect(await axe()).toEqual([]);

  // Labelkatalog: 30 Gliederungslabels, englische Namen, Zähler
  await page.goto('/metadaten/labels');
  await page.getByLabel('Sprache der Labels').selectOption('en');
  await expect(page.getByRole('heading', { name: /Manual outline \(33\)/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Vertragserstellung › MO Checks.*Contract Generation › MO Checks/ })).toContainText('1');
  expect(await axe()).toEqual([]);
  await page.getByLabel('Sprache der Labels').selectOption('de');
});

test('[T-238] Jira-Export einlesen, Quellenänderungen absatzweise übernehmen, Zugriffsmatrix mit Beleg pflegen', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const h = { 'X-User-Id': 'u-admin' };
  const upload = async (name: string, content: string, mimeType = 'text/markdown') =>
    expect((await request.post('/api/v1/imports', { headers: h, multipart: { file: { name, mimeType, buffer: Buffer.from(content) } } })).status()).toBe(202);

  // Jira-CSV: je Ticket eine Quelle unter jira/
  await upload('e2e_jira.csv', 'Summary,Issue key,Issue Type,Status,Description\n"E2E Antrag speichern",E2E-101,Story,Done,"h2. Ziel\n* Antrag speichern"\n', 'text/csv');
  await expect.poll(async () => (await (await request.get('/api/v1/sources', { headers: h })).json()).some((d: any) => d.path === 'jira/E2E-101.md')).toBe(true);

  // Kapitel aus Revision 1, dann Revision 2 mit geändertem Wortlaut
  const fm = '---\nroles: [all]\ndivisions: [all]\nevidence_status: source_confirmed\n---\n';
  await upload('e2e_update.md', `${fm}# 12. E2E-Update\n\n## 12.1 Zweck\n\nDie Übersicht wird monatlich aktualisiert.\n`);
  let ch: any;
  await expect.poll(async () => (ch = (await (await request.get('/api/v1/chapters', { headers: h })).json()).find((c: any) => c.title === '12. E2E-Update'))).toBeTruthy();
  expect((await request.post(`/api/v1/chapters/${ch.id}/generate`, { headers: h })).ok()).toBe(true);
  await upload('e2e_update.md', `${fm}# 12. E2E-Update\n\n## 12.1 Zweck\n\nDie Übersicht wird täglich aktualisiert.\n`);
  await expect.poll(async () => (await (await request.get('/api/v1/source-updates', { headers: h })).json()).summary.changed).toBeGreaterThan(0);

  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Quellenänderungen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Quellenänderungen' })).toBeVisible();
  const item = page.getByRole('article', { name: /Geändert: e2e_update\.md/ });
  await expect(item).toContainText('täglich');
  expect(await axe()).toEqual([]);
  await item.getByRole('button', { name: 'Neuen Text übernehmen' }).click();
  await expect(page.getByText('Neuer Wortlaut übernommen.')).toBeVisible();
  await expect(page.getByRole('article', { name: /Geändert: e2e_update\.md/ })).toHaveCount(0);

  // Zugriffsmatrix: Stufe wählen, Beleg speichern
  await page.goto('/metadaten/zugriffsmatrix');
  // langsamer Server: „Beleg speichern“ kommt, bevor die gewählte Stufe gespeichert ist (in der CI überschrieb es sonst „V“ mit „?“)
  await page.route('**/api/v1/metadata/access-matrix/cells', async (route) => (await new Promise((r) => setTimeout(r, 800)), route.continue().catch(() => undefined)));
  const sel = page.getByLabel('Vertragserstellung › MO Checks – MO (Market Operation)');
  await sel.focus();
  await sel.selectOption('V');
  await page.getByLabel('Beleg für das gewählte Feld').fill('E2E Navigation V3');
  await page.getByRole('button', { name: 'Beleg speichern' }).click();
  await expect(page.getByText('Beleg gespeichert.')).toBeVisible();
  await expect(sel).toHaveValue('V');
  await page.unrouteAll({ behavior: 'wait' });
  expect(await axe()).toEqual([]);
});

test('[T-239] Zuordnung: Domäne zu Gliederungspunkt, Menüpunkt und Ordner; Unterordner aus einer Gliederung; Zuordnung lösen und ergänzen', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const h = { 'X-User-Id': 'u-admin' };
  expect((await request.post('/api/v1/outlines', { headers: h, data: { name: 'E2E Gesamtgliederung', nodes: [{ title: 'Verträge im Alltag verwalten', children: [{ title: 'Vertrag suchen und ändern' }] }] } })).ok()).toBe(true);

  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Zuordnung', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Zuordnung' })).toBeVisible();
  const cm = page.getByRole('region', { name: 'Gliederungspunkte zu Contract Management' });
  await expect(cm).toContainText('02_Kapitel/10_Verträge_im_Alltag_verwalten');
  await expect(page.getByRole('region', { name: 'Menüpunkte zu Contract Management' })).toContainText('Vertragsverwaltung › Dokumente und Kommunikation');
  await page.getByLabel('Unterordner aus Gliederung').selectOption({ label: 'E2E Gesamtgliederung (v1)' });
  await expect(cm).toContainText('10.1_Vertrag_suchen_und_ändern');
  await expect(page.getByText('05_I_Output')).toBeVisible();
  expect(await axe()).toEqual([]);

  // lösen und wieder zuordnen
  await cm.getByRole('button', { name: '12 Geschäftskunden, Kampagnen und Sonderfälle von Contract Management lösen' }).click();
  await expect(page.getByText('Zuordnung entfernt.')).toBeVisible();
  await expect(cm).not.toContainText('12_Geschäftskunden');
  await page.getByLabel('Gliederungs- oder Menüpunkt für Contract Management').selectOption({ label: '12 Geschäftskunden, Kampagnen und Sonderfälle' });
  await page.getByRole('button', { name: 'Zuordnen zu Contract Management' }).click();
  await expect(cm).toContainText('12_Geschäftskunden_Kampagnen_und_Sonderfälle');
});

test('[T-243] Release-Abgleich und Releaseletter: Tickets je Release, Letter erzeugen und prüfen, fremden Letter prüfen, Begriffskandidaten', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const h = { 'X-User-Id': 'u-admin' };
  const csv = [
    'Summary,Issue key,Issue Type,Status,Component/s,Fix Version/s,Created,Description',
    '"E2E Release Preview PDF",E2ERL-1,Story,Fertig,Documents & Communications,E2E-PI1,2026-02-05T10:00:00.000+0100,"Target State: The Release Preview PDF is shown."',
    '"E2E Release crash",E2ERL-2,Bug,Fertig,Documents & Communications,E2E-PI1,2026-02-06T10:00:00.000+0100,"The Release Preview PDF no longer crashes."',
  ].join('\n');
  expect((await request.post('/api/v1/imports', { headers: h, multipart: { file: { name: 'e2e_release.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) } } })).status()).toBe(202);
  await expect.poll(async () => (await (await request.get('/api/v1/ticket-releases', { headers: h })).json()).releases.some((r: any) => r.label === 'E2E-PI1')).toBe(true);

  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Release-Abgleich' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Release-Abgleich' })).toBeVisible();
  await page.getByRole('button', { name: 'E2E-PI1' }).click();
  await expect(page.getByRole('row', { name: /E2ERL-2/ })).toContainText('Intern / Bug');
  await page.getByLabel('Ticketnummern (eine je Zeile oder durch Komma getrennt)').fill('E2ERL-1\nE2ERL-9');
  await page.getByRole('button', { name: 'Abgleichen' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Es fehlen: E2ERL-9' })).toContainText('Es fehlen: E2ERL-9');
  expect(await axe()).toEqual([]);

  // Releaseletter aus dem Release
  await page.getByRole('row', { name: /E2E-PI1/ }).getByRole('link', { name: 'Releaseletter' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Releaseletter' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Release', exact: true })).toHaveValue('E2E-PI1');
  await page.getByRole('button', { name: 'Erzeugen' }).click();
  await expect(page.getByText('Releaseletter erzeugt.')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Freigabe möglich' })).toBeVisible();
  await expect(page.getByLabel('Text (Markdown)')).toHaveValue(/oneSCM Consolidated Release E2E-PI1 – 06 Feb 2026/);
  expect(await axe()).toEqual([]);

  // Fremder Letter mit erfundenem Ticket und Laufdatum
  await page.getByLabel('Text des Releaseletters').fill('Release E2E-PI1 vom 23 Oct 2026: E2ERL-1 und E2ERL-7.');
  await page.getByRole('button', { name: 'Einfügen und prüfen' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Nicht freigeben' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Befunde' })).toContainText('Phantom-Tickets (Halluzination)');
  await expect(page.getByRole('button', { name: 'Freigeben' })).toBeDisabled();

  // Begriffskandidaten aus den Tickets
  await page.goto('/terminologie');
  await page.getByRole('button', { name: 'Release Preview PDF als Begriff anlegen' }).click();
  await expect(page.getByText('Begriff „Release Preview PDF“ angelegt.')).toBeVisible();
  expect(await axe()).toEqual([]);
});

test('[T-247] Wissensnotiz als Quelle, Gliederungs-Vorschlag übernehmen, Kapitel ↔ Quellen, Zielkapitel je Dopplung, Ausschlussliste', async ({ page }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });

  // Wissensnotiz → eigene Quelle
  await nav.getByRole('link', { name: 'Wissensnotizen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Wissensnotizen' })).toBeVisible();
  await page.getByLabel('Frage bzw. Titel').fill('E2E Wie kündige ich einen Vertrag in der Vertragsverwaltung?');
  await page.getByLabel('Erkenntnis').fill('E2E Kündigen Sie den Vertrag in der Vertragsverwaltung über Beenden; Verträge im Alltag verwalten Sie dort.');
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Notiz gespeichert und als Quelle eingelesen.')).toBeVisible();
  await expect(page.getByText(/Revision 1 · \d+ Chunks/)).toBeVisible();
  expect(await axe()).toEqual([]);

  // Chunks: Vorschlag übernehmen (nie automatisch)
  await nav.getByRole('link', { name: 'Chunks', exact: true }).click();
  await page.getByLabel('Im Text suchen').fill('E2E Kündigen Sie');
  await page.getByLabel('nur ohne Gliederungspunkt').check();
  const suggestion = page.getByRole('button', { name: /^10 Verträge im Alltag verwalten für Chunk #\d+ übernehmen$/ });
  await expect(suggestion).toBeVisible();
  await suggestion.click();
  await expect(page.getByText('1 Zuordnung(en) hinzugefügt.')).toBeVisible();

  // Kapitel ↔ Quellen
  await nav.getByRole('link', { name: 'Kapitel ↔ Quellen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Kapitel ↔ Quellen' })).toBeVisible();
  await page.getByRole('list', { name: 'Gliederungspunkte' }).getByRole('button', { name: /^10 Verträge im Alltag verwalten/ }).click();
  await expect(page.getByRole('region', { name: 'Quellen' })).toContainText('E2E Kündigen Sie den Vertrag');
  expect(await axe()).toEqual([]);

  // Dopplungen: Spalte Zielkapitel
  await nav.getByRole('link', { name: 'Dopplungen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Dopplungen' })).toBeVisible();
  const target = page.getByLabel(/^Zielkapitel für Dopplung #\d+$/).first();
  if (await target.count()) {
    await target.selectOption({ label: '11 Rechnung, Zahlung, Kosten und Auswertungen' });
    await expect(page.getByText('Zielkapitel gesetzt – beide Textabschnitte sind dem Gliederungspunkt zugeordnet.')).toBeVisible();
  }
  expect(await axe()).toEqual([]);

  // Einstellungen: Ausschlussliste
  await page.goto('/einstellungen');
  await page.getByLabel('Nicht einlesen – ein Muster je Zeile (z. B. *.tmp, ~$*, Archiv/**)').fill('*.tmp\nArchiv/**');
  await page.getByRole('button', { name: 'Speichern' }).first().click();
  await expect(page.getByText('Einstellungen gespeichert.')).toBeVisible();
  await page.getByLabel('Nicht einlesen – ein Muster je Zeile (z. B. *.tmp, ~$*, Archiv/**)').fill('');
  await page.getByRole('button', { name: 'Speichern' }).first().click();
});

test('[T-251] Bildarchiv: Platzhalter, Merkmale, neue Fassung aus der Zwischenablage; „Weiter mit …“ in Leseransicht und Druck, Wasserzeichen ENTWURF, Quick Guide als Lesefassung', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const red = { 'X-User-Id': 'u-redaktion' };
  const make = async (title: string, approve: boolean) => {
    const c = await (await request.post('/api/v1/chapter-assistant', { headers: red, data: {
      title, purpose: `Mit dieser Anleitung bearbeiten Sie ${title}.`, steps: ['Öffnen Sie **Verträge › Übersicht**', 'Klicken Sie auf **Bearbeiten**'], result: 'Die Änderung ist gespeichert.',
    } })).json();
    if (approve) {
      expect((await request.post(`/api/v1/chapter-versions/${c.versionId}/submit`, { headers: red, data: {} })).ok()).toBe(true);
      expect((await request.post(`/api/v1/chapter-versions/${c.versionId}/approve`, { headers: { 'X-User-Id': 'u-freigabe' }, data: { comment: 'ok' } })).ok()).toBe(true);
    }
    return c;
  };
  const a = await make('E2E Übergang A', true);
  await make('E2E Übergang B', true);
  await make('E2E Übergang Entwurf', false);

  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });

  // Bildarchiv: Platzhalter reserviert eine Nummer, Merkmale pflegen
  await nav.getByRole('link', { name: 'Bildarchiv' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Bildarchiv' })).toBeVisible();
  await page.getByLabel('Was soll das Bild zeigen?').fill('E2E Platzhalter Vertragsliste');
  await page.getByRole('button', { name: 'Platzhalter anlegen' }).click();
  await expect(page.getByText(/^Platzhalter B-\d{4} angelegt\.$/)).toBeVisible();
  await expect(page.getByText(/^!\[E2E Platzhalter Vertragsliste\]\(media:[a-f0-9]{64}\)$/)).toHaveCount(2); // Einbinden + Hinweis nach dem Anlegen
  await page.getByLabel('Sprache').fill('de');
  await page.getByRole('button', { name: 'Merkmale speichern' }).click();
  await expect(page.getByText(/^B-\d{4} gespeichert\.$/)).toBeVisible();
  expect(await axe()).toEqual([]);

  // Strg+V: Screenshot aus der Zwischenablage wird neue Fassung, Platzhalter entfällt
  await page.evaluate((b64) => {
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bin], 'image.png', { type: 'image/png' }));
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
  }, png(900, 500, [20, 110, 200]).toString('base64'));
  await expect(page.getByText(/^B-\d{4}: Fassung 2 hochgeladen – ersetzt das Bild überall\.$/)).toBeVisible();
  const entry = page.getByRole('list', { name: 'Bilder' }).getByRole('button', { name: /E2E Platzhalter Vertragsliste/ });
  await expect(entry).toContainText('Fassung 2');
  await expect(entry.locator('.tag', { hasText: 'Platzhalter' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Bildabdeckung je Kapitel' })).toBeVisible();
  expect(await axe()).toEqual([]);

  // Leseransicht: Übergang pflegen und anzeigen
  await page.goto(`/lesen/${a.chapterId}`);
  const article = page.getByRole('article', { name: 'E2E Übergang A' });
  await article.getByRole('button', { name: 'Übergang „Weiter mit …“ pflegen' }).click();
  await article.getByLabel('Folgekapitel').selectOption({ label: 'E2E Übergang B' });
  await article.getByLabel('Übergangstext').fill('Danach prüfen Sie die Änderung.');
  await article.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Übergang gespeichert.')).toBeVisible();
  const aside = article.getByRole('complementary', { name: 'Weiter mit' });
  await expect(aside).toContainText('Weiter mit „E2E Übergang B“');
  await expect(aside).toContainText('Danach prüfen Sie die Änderung.');
  expect(await axe()).toEqual([]);

  // Druck mit Entwürfen: Übergang am Kapitelende, Wasserzeichen ENTWURF nur im Druck
  await page.goto('/lesen/druck?entwuerfe=1');
  await expect(page.getByRole('article', { name: 'E2E Übergang A' }).locator('.print-transition')).toContainText('Danach prüfen Sie die Änderung.');
  await expect(page.locator('.print-watermark')).toBeHidden();
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.print-watermark')).toBeVisible();
  await expect(page.locator('.print-watermark')).toHaveText('ENTWURF');
  await page.emulateMedia({ media: 'screen' });

  // Export: Quick Guide als Lesefassung
  await nav.getByRole('link', { name: 'Export', exact: true }).click();
  await page.getByRole('checkbox', { name: /E2E Übergang A/ }).check();
  await page.getByLabel('Ausgabe').selectOption('quickguide');
  await page.getByRole('checkbox', { name: /^Lesefassung/ }).check();
  await page.getByRole('button', { name: 'Export erstellen' }).click();
  await expect(page.getByRole('button', { name: /onescm-handbuch-quickguide-lesefassung-\d{4}-\d{2}-\d{2}\.md herunterladen/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Exportvorschau' })).toContainText('Quick Guide');
  expect(await axe()).toEqual([]);
});

test('[T-256] Einlesen: PowerPoint und PDF mit Fundstelle je Folie und Seite, Bild mit Gliederungs-Vorschlag aus dem Folientext übernehmen', async ({ page }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const { default: JSZip } = await import('jszip');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const ns = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const p = (t: string) => `<a:p><a:r><a:t>${t}</a:t></a:r></a:p>`;
  const sp = (ph: string, paras: string[]) => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="F"/><p:cNvSpPr/><p:nvPr><p:ph ${ph}/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/>${paras.join('')}</p:txBody></p:sp>`;
  const z = new JSZip();
  z.file('ppt/presentation.xml', `<p:presentation ${ns}><p:sldIdLst><p:sldId id="256" r:id="rId1"/><p:sldId id="257" r:id="rId2"/></p:sldIdLst></p:presentation>`);
  z.file('ppt/_rels/presentation.xml.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/slide" Target="slides/slide1.xml"/><Relationship Id="rId2" Type="${rel}/slide" Target="slides/slide2.xml"/></Relationships>`);
  z.file('ppt/slides/slide1.xml', `<p:sld ${ns}><p:cSld><p:spTree>${sp('type="ctrTitle"', [p('E2E Reifenschulung')])}</p:spTree></p:cSld></p:sld>`);
  z.file('ppt/slides/slide2.xml', `<p:sld ${ns}><p:cSld><p:spTree>${sp('type="title"', [p('E2E Reifenprodukte anlegen')])}${sp('idx="1"', [p('E2E Öffnen Sie Produkte › Tyres'), p('E2E Wählen Sie das Reifenpaket')])}<p:pic><p:nvPicPr><p:cNvPr id="4" name="Bild" descr="E2E Maske Reifenprodukte"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId9"/></p:blipFill><p:spPr/></p:pic></p:spTree></p:cSld></p:sld>`);
  z.file('ppt/slides/_rels/slide2.xml.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="${rel}/image" Target="../media/image1.png"/></Relationships>`);
  z.file('ppt/media/image1.png', png(900, 500, [30, 120, 60]));
  const stream = 'BT /F1 24 Tf 50 780 Td (E2E Vertraege kuendigen) Tj ET\nBT /F1 12 Tf 50 740 Td (E2E Kuendigen Sie den Vertrag ueber Beenden.) Tj ET';
  const pdfFile = `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length ${stream.length}>>stream\n${stream}\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF`;

  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });
  await nav.getByRole('link', { name: 'Einlesen', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Einlesen' })).toBeVisible();
  await page.getByTestId('ingest-input').setInputFiles([
    { name: 'e2e-reifen.pptx', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', buffer: await z.generateAsync({ type: 'nodebuffer' }) },
    { name: 'e2e-vertraege.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdfFile, 'latin1') },
  ]);
  const results = page.getByRole('list', { name: 'Eingelesene Dateien' });
  await expect(results.getByText('fertig', { exact: true })).toHaveCount(2, { timeout: 20000 });
  await expect(results).toContainText('e2e-reifen.pptx');
  expect(await axe()).toEqual([]);

  // Chunks mit Fundstelle Folie bzw. Seite
  await page.getByRole('link', { name: 'Zu den Chunks →' }).click();
  await page.getByLabel('Im Text suchen').fill('E2E Wählen Sie das Reifenpaket');
  await expect(page.getByText('Folie 2').first()).toBeVisible();
  await page.getByLabel('Im Text suchen').fill('E2E Kuendigen Sie');
  await expect(page.getByText('Seite 1').first()).toBeVisible();

  // Bildarchiv: Bild aus Folie 2 mit Vorschlag, von Hand übernehmen
  await nav.getByRole('link', { name: 'Bildarchiv' }).click();
  await page.getByRole('list', { name: 'Bilder' }).getByRole('button', { name: /E2E Reifenprodukte anlegen/ }).click();
  const where = page.getByRole('region', { name: 'Gliederungsstelle' });
  await expect(where).toContainText('Aus e2e-reifen.pptx, Folie 2');
  await where.getByRole('button', { name: '13 Reifenprodukte – Tyres als Gliederungsstelle übernehmen' }).click();
  await expect(page.getByText('Gliederungsstelle übernommen.')).toBeVisible();
  await expect(where).toContainText('Gliederungsstelle: 13 Reifenprodukte – Tyres');
  expect(await axe()).toEqual([]);
});

test('[T-259] Quellen je Überschrift: Baum je Datei, zusammengeführt über Dateien, Sprung zu den Chunks mit Überschriftenfilter und Teilstücken', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const fm = '---\nroles: [all]\ndivisions: [all]\nevidence_status: source_confirmed\n---\n';
  const long = Array.from({ length: 18 }, (_, i) => `E2E Satz ${i + 1} erklärt, wie Sie die Laufzeit eines Vertrags im Contract Management verlängern und prüfen.`).join(' ');
  const upload = async (name: string, text: string) => {
    const res = await request.post('/api/v1/imports', { headers: { 'X-User-Id': 'u-admin' }, multipart: { file: { name, mimeType: 'text/markdown', buffer: Buffer.from(text) } } });
    expect(res.status()).toBe(202);
    const id = (await res.json()).id;
    await expect.poll(async () => (await (await request.get(`/api/v1/imports/${id}`, { headers: { 'X-User-Id': 'u-admin' } })).json()).status).toBe('completed');
  };
  await upload('e2e-hd-handbuch.md', `${fm}# E2E Laufzeit\n\n## 1.1 E2E Laufzeit verlängern\n\n${long}\n\n### E2E Fristen\n\nE2E Fristen beachten.\n`);
  await upload('e2e-hd-schulung.md', `${fm}# E2E Schulung\n\n## E2E Laufzeit verlängern\n\nE2E In der Schulung verlängern Sie über Aktionen.\n`);

  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });
  await nav.getByRole('link', { name: 'Quellen je Überschrift' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Quellen je Überschrift' })).toBeVisible();
  await page.getByRole('list', { name: 'Dateien' }).getByRole('button', { name: /e2e-hd-handbuch\.md/ }).click();
  await expect(page.getByText('1.1 E2E Laufzeit verlängern', { exact: true })).toBeVisible();
  await page.getByText('1.1 E2E Laufzeit verlängern', { exact: true }).click(); // aufklappen
  await expect(page.getByText('E2E Fristen', { exact: true })).toBeVisible();
  expect(await axe()).toEqual([]);

  await page.getByLabel('Zusammengeführt je Überschrift').check();
  await page.getByLabel('Überschrift suchen').fill('E2E Laufzeit verlängern');
  const group = page.getByRole('region', { name: /E2E Laufzeit verlängern/ });
  await expect(group).toContainText('2 Dateien');
  await expect(group).toContainText('e2e-hd-handbuch.md');
  await expect(group).toContainText('e2e-hd-schulung.md');
  expect(await axe()).toEqual([]);

  await group.getByRole('link', { name: 'Chunks' }).click();
  await expect(page.getByLabel('Nach Überschrift filtern')).toHaveValue('E2E Laufzeit verlängern');
  await expect(page.getByText(/in \d Teilstücken für Suche und Antworten/)).toBeVisible();
  await expect(page.getByText('E2E In der Schulung verlängern Sie über Aktionen.')).toBeVisible();
  expect(await axe()).toEqual([]);
});

test('[T-262] Dubletten über alle Formate: Markdown und HTML mit gleichem Abschnitt, Unterschiede zeigen, führende Fassung festlegen', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const steps = ['E2E Öffnen Sie die Vertragssuche im Contract Management und suchen Sie den Vertrag', 'E2E Wählen Sie den Vertrag aus und prüfen Sie die Laufzeit und den Kunden', 'E2E Klicken Sie auf Beenden und bestätigen Sie die Kündigung mit Speichern'];
  const adm = { 'X-User-Id': 'u-admin' };
  const upload = async (name: string, mimeType: string, text: string) => {
    const res = await request.post('/api/v1/imports', { headers: adm, multipart: { file: { name, mimeType, buffer: Buffer.from(text) } } });
    expect(res.status()).toBe(202);
    const id = (await res.json()).id;
    await expect.poll(async () => (await (await request.get(`/api/v1/imports/${id}`, { headers: adm })).json()).status).toBe('completed');
  };
  await upload('e2e-dp-schulung.md', 'text/markdown', `---\nroles: [all]\ndivisions: [all]\n---\n# E2E Schulung Kündigung\n\n## E2E Vertrag kündigen\n\n${steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}\n`);
  await upload('e2e-dp-handbuch.html', 'text/html', `<html><head><title>E2E Handbuch Kündigung</title></head><body><h2>E2E Vertrag kündigen</h2><ul>${steps.map((s) => `<li>${s}</li>`).join('')}</ul></body></html>`);

  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });
  await nav.getByRole('link', { name: 'Dubletten (alle Formate)' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Dubletten über alle Formate' })).toBeVisible();
  await page.getByLabel('nur formatübergreifend').check();
  const pair = page.getByRole('article', { name: 'Dublette E2E Vertrag kündigen' });
  await expect(pair).toContainText('exakt gleich');
  await expect(pair).toContainText('formatübergreifend');
  await expect(pair).toContainText('e2e-dp-schulung.md');
  await expect(pair).toContainText('e2e-dp-handbuch.html');
  await pair.getByRole('button', { name: 'Unterschiede zeigen' }).click();
  await expect(pair.getByLabel('Unterschiede')).toContainText('E2E Klicken Sie auf Beenden');
  expect(await axe()).toEqual([]);

  const handbookSide = (await pair.locator('.dp-side').first().textContent())?.includes('e2e-dp-handbuch.html') ? 'A' : 'B';
  await pair.getByRole('button', { name: `${handbookSide} führend` }).click();
  await expect(page.getByText(`${handbookSide} ist die führende Fassung.`)).toBeVisible();
  await expect(page.getByRole('article', { name: 'Dublette E2E Vertrag kündigen' })).toHaveCount(0); // nicht mehr offen
  await page.getByLabel('Status').selectOption('decided');
  const decided = page.getByRole('article', { name: 'Dublette E2E Vertrag kündigen' });
  await expect(decided.locator('.dp-leading')).toContainText('e2e-dp-handbuch.html');
  expect(await axe()).toEqual([]);
});

test('[T-266] Frage an alle Quellen: Antwort mit Belegen, als Frage & Antwort übernehmen, erneut fragen, Export', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const adm = { 'X-User-Id': 'u-admin' };
  const res = await request.post('/api/v1/imports', { headers: adm, multipart: { file: { name: 'e2e-ask.md', mimeType: 'text/markdown', buffer: Buffer.from('---\nroles: [all]\ndivisions: [all]\n---\n# E2E Fragen\n\n## E2E Garantie verlängern\n\nE2E Eine Garantieverlängerung beantragen Sie im Menü Garantie über **Verlängern**.\n') } } });
  const id = (await res.json()).id;
  await expect.poll(async () => (await (await request.get(`/api/v1/imports/${id}`, { headers: adm })).json()).status).toBe('completed');

  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });
  await nav.getByRole('link', { name: 'Fragen & Antworten' }).click();
  await page.getByLabel('Ihre Frage').fill('Wie beantrage ich eine E2E Garantieverlängerung?');
  await page.getByLabel('Nur Format').selectOption('markdown');
  await page.getByRole('button', { name: 'Fragen', exact: true }).click();
  const answer = page.getByRole('region', { name: 'Antwort mit Belegen' });
  await expect(answer).toContainText('E2E Eine Garantieverlängerung beantragen Sie im Menü Garantie über Verlängern.');
  await expect(answer.getByRole('link', { name: 'Beleg 1' })).toBeVisible();
  await expect(answer).toContainText('[1] e2e-ask.md');
  // Markdown im Beleg erscheint formatiert, nicht als Sternchen
  await expect(answer).not.toContainText('**');
  await expect(answer.locator('strong', { hasText: 'Verlängern' }).first()).toBeVisible();
  expect(await axe()).toEqual([]);

  await page.getByRole('button', { name: 'Als Frage & Antwort übernehmen' }).click();
  await expect(page.getByLabel('Frage', { exact: true })).toHaveValue('Wie beantrage ich eine E2E Garantieverlängerung?');
  await page.getByRole('button', { name: 'Anlegen' }).click();
  await expect(page.getByText('Frage und Antwort angelegt.')).toBeVisible();
  const row = page.getByRole('row', { name: /Wie beantrage ich eine E2E Garantieverlängerung/ });
  await row.getByRole('button', { name: 'Erneut fragen' }).click();
  const compare = page.getByRole('region', { name: 'Vergleich mit dem neuen Stand' });
  await expect(compare).toContainText('Antwort unverändert');
  await expect(compare).toContainText('0 neu, 0 entfallen'); // Belege wie beim Speichern (andere E2E-Daten können weitere liefern)
  // Zeitpunkt der neuen Antwort bleibt stehen, auch wenn die Seite später neu gezeichnet wird (Etappe 128)
  const stamp = await compare.getByRole('heading', { level: 4 }).textContent();
  await page.waitForTimeout(1100);
  await page.getByLabel('Chunk als Quelle suchen').fill('E');
  await expect(compare.getByRole('heading', { level: 4 })).toHaveText(stamp!);
  await page.getByLabel('Chunk als Quelle suchen').fill('');
  await expect(page.getByRole('button', { name: '⬇ XLSX' })).toBeVisible();
  expect(await axe()).toEqual([]);
});

test('[T-269] Rückfragen: Fragenkatalog aus einer HTML-App einlesen, alle mit Belegen beantworten, als Frage & Antwort speichern', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const adm = { 'X-User-Id': 'u-admin' };
  const res = await request.post('/api/v1/imports', { headers: adm, multipart: { file: { name: 'e2e-rf.md', mimeType: 'text/markdown', buffer: Buffer.from('---\nroles: [all]\ndivisions: [all]\n---\n# E2E Rückfragen\n\n## E2E Wartungspaket\n\nE2E Ein Wartungspaket buchen Sie im Angebot über Pakete hinzufügen.\n') } } });
  const id = (await res.json()).id;
  await expect.poll(async () => (await (await request.get(`/api/v1/imports/${id}`, { headers: adm })).json()).status).toBe('completed');
  const app = '<html><body><script>const FRAGEN = [{ kapitel: "E2E Kapitel 6", frage: "Wie buche ich ein E2E Wartungspaket?" }, { kapitel: "E2E Kapitel 20", frage: "Welche Zollregeln gelten für Quarkfahrzeuge?" }];</script><div id="app"></div></body></html>';

  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });
  await nav.getByRole('link', { name: 'Rückfragen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Rückfragen' })).toBeVisible();
  await page.getByTestId('catalog-input').setInputFiles({ name: 'e2e-review-cockpit.html', mimeType: 'text/html', buffer: Buffer.from(app) });
  await expect(page.getByText('2 Fragen aus „e2e-review-cockpit.html“ eingelesen.')).toBeVisible();
  await page.getByRole('button', { name: 'Alle mit Belegen beantworten' }).click();
  await expect(page.getByText(/^1 von 2 Fragen mit Belegen beantwortet\.$/)).toBeVisible();
  const ok = page.getByRole('region', { name: 'E2E Kapitel 6' });
  await expect(ok).toContainText('E2E Ein Wartungspaket buchen Sie im Angebot über Pakete hinzufügen.');
  await expect(ok).toContainText('beantwortet');
  await expect(page.getByRole('region', { name: 'E2E Kapitel 20' })).toContainText('keine Aussage in den Quellen');
  expect(await axe()).toEqual([]);
  await ok.getByRole('button', { name: 'Als Frage & Antwort speichern' }).click();
  await expect(page.getByText('Als Frage & Antwort gespeichert.')).toBeVisible();
  await expect(ok.getByText('gespeichert', { exact: true })).toBeVisible();
  expect(await axe()).toEqual([]);
});

test('[T-274] Einlesen: Untertitel mit Zeitmarke je Chunk, Video ohne Transkription übersprungen, Status der lokalen Werkzeuge', async ({ page }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const vtt = 'WEBVTT\n\nKapitel-1\n00:00:00.000 --> 00:00:03.000\nE2E Lieferung planen\n\n00:00:07.000 --> 00:00:11.000\nE2E Den Liefertermin planen Sie in der Auftragsansicht.\n';

  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Einlesen', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Einlesen' })).toBeVisible();
  const tools = page.getByRole('list', { name: 'Lokale Werkzeuge' });
  await expect(tools).toContainText('Transkription von Videos: nicht eingerichtet');
  await expect(page.getByRole('cell', { name: '.vtt, .srt', exact: true })).toBeVisible();
  await page.getByTestId('ingest-input').setInputFiles([
    { name: 'e2e-lieferung.vtt', mimeType: 'text/vtt', buffer: Buffer.from(vtt) },
    { name: 'e2e-film.mp4', mimeType: 'video/mp4', buffer: Buffer.from('E2E kein Video') },
  ]);
  const results = page.getByRole('list', { name: 'Eingelesene Dateien' });
  await expect(results.getByText('fertig', { exact: true })).toHaveCount(2, { timeout: 20000 });
  await expect(results).toContainText('Video ohne Untertitel – Transkription nicht eingerichtet (TRANSCRIBE_CMD), übersprungen');
  expect(await axe()).toEqual([]);

  await page.getByRole('link', { name: 'Zu den Chunks →' }).click();
  await page.getByLabel('Im Text suchen').fill('E2E Den Liefertermin planen');
  await expect(page.getByText('bei 00:07').first()).toBeVisible();
  expect(await axe()).toEqual([]);
});

test('[T-278] Antwortqualität: Testfragen einlesen, Prüflauf mit Kennzahlen, nicht bestandene Fragen, Testfrage ergänzen', async ({ page }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const csv = 'Frage;Erwartete Quelle;Keine Antwort\r\nE2E Welche Zollvorschriften gelten für Raumschiffe auf dem Mars?;;ja\r\nE2E Wie kündige ich einen Vertrag?;e2e-gibt-es-nicht.md;\r\n';

  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Antwortqualität', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Antwortqualität' })).toBeVisible();
  await page.getByTestId('eval-input').setInputFiles({ name: 'e2e-testfragen.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(page.getByText('2 Testfragen aus „e2e-testfragen.csv“ eingelesen.')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Testfragen' })).toContainText('Lückenfrage');
  expect(await axe()).toEqual([]);

  await page.getByRole('button', { name: 'Prüflauf starten' }).click();
  await expect(page.getByText('Prüflauf fertig: 1 von 2 Testfragen bestanden.')).toBeVisible({ timeout: 30000 });
  const kpis = page.getByRole('group', { name: 'Kennzahlen' });
  await expect(kpis).toContainText('50 %');
  await page.getByLabel('nur nicht bestanden').check();
  const results = page.getByRole('table', { name: 'Ergebnisse' });
  await expect(results).toContainText('E2E Wie kündige ich einen Vertrag?');
  await expect(results).not.toContainText('Raumschiffe');
  expect(await axe()).toEqual([]);

  // Testfrage ergänzen
  await page.getByLabel('Frage', { exact: true }).fill('E2E Was ist eine Lückenfrage auf dem Jupiter?');
  await page.getByLabel('Lückenfrage (keine Antwort erwartet)').check();
  await page.getByRole('button', { name: 'Testfrage hinzufügen' }).click();
  await expect(page.getByRole('table', { name: 'Testfragen' })).toContainText('E2E Was ist eine Lückenfrage auf dem Jupiter?');
  expect(await axe()).toEqual([]);
});

test('[T-283] Expertenbefragung beantworten und übernehmen, Punktmodell Muss/Soll im Anleitungs-Check, Deckungsmatrix im Bildarchiv', async ({ page }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });

  // Expertenbefragung: anlegen, Frage ergänzen, beantworten, übernehmen
  await nav.getByRole('link', { name: 'Expertenbefragung', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Expertenbefragung' })).toBeVisible();
  await page.getByLabel('Titel', { exact: true }).fill('E2E Lücken Zoll');
  await page.getByLabel('Zielgruppe (Fachbereich oder Rolle)').fill('Fachbereich Zoll');
  await page.getByRole('button', { name: 'Befragung anlegen' }).click();
  await expect(page.getByText('Befragung „E2E Lücken Zoll“ mit 0 Fragen angelegt.')).toBeVisible();
  await page.getByLabel('Frage ergänzen').fill('E2E Welche Zollvorschriften gelten in Brasilien?');
  await page.getByRole('button', { name: 'Hinzufügen', exact: true }).click();
  const q = page.getByRole('article', { name: 'Frage 1' });
  await expect(q).toContainText('E2E Welche Zollvorschriften gelten in Brasilien?');
  await q.getByLabel('Teilweise').check();
  await q.getByLabel('Freitext (Erläuterung, Quelle, Ansprechstelle)').fill('E2E Es gelten die Einfuhrregeln des Landes.');
  await q.getByRole('button', { name: 'Antwort speichern' }).click();
  await expect(q.getByText('beantwortet', { exact: true })).toBeVisible();
  expect(await axe()).toEqual([]);
  await q.getByRole('button', { name: 'Als Frage & Antwort übernehmen' }).click();
  await expect(page.getByText('Als Frage & Antwort mit Label „Prüfen“ übernommen.')).toBeVisible();
  await expect(q.getByText('übernommen', { exact: true })).toBeVisible();

  // Punktmodell: Stufen je Prüfpunkt sichtbar (nur ansehen – Einstellungen bleiben unverändert)
  await nav.getByRole('link', { name: 'Anleitungs-Check', exact: true }).click();
  const levels = page.getByRole('table', { name: 'Muss- und Soll-Punkte' });
  await expect(levels.getByLabel('Stufe für Zweck beschrieben')).toHaveValue('must');
  await expect(levels.getByLabel('Stufe für Ergebnis beschrieben')).toHaveValue('should');
  await expect(page.getByLabel('Alle Muss-Punkte als Bedingung für Einreichen und Freigabe')).not.toBeChecked();
  expect(await axe()).toEqual([]);

  // Deckungsmatrix
  await nav.getByRole('link', { name: 'Bildarchiv', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Deckungsmatrix' })).toBeVisible();
  await page.getByLabel('je Rolle').check();
  await expect(page.getByRole('region', { name: 'Deckungsmatrix' }).or(page.getByText('Noch keine Bilder im Archiv.'))).toBeVisible();
  expect(await axe()).toEqual([]);
});

test('[T-287] Bildarchiv: Varianten einer Maske verknüpfen, Klickstrecke aus Screenshots mit parallelem Weg erstellen', async ({ page }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  // die Optionen kommen mit dem Archiv nach dem Anlegen nach – warten, bis die gesuchte da ist (in der CI langsamer)
  const pick = async (label: string, text: string) => {
    const select = page.getByRole('combobox', { name: label, exact: true });
    const valueOf = () => select.evaluate((el, t) => [...(el as HTMLSelectElement).options].find((o) => o.text.includes(t))?.value ?? '', text);
    await expect.poll(valueOf).not.toBe('');
    await select.selectOption(await valueOf());
  };
  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Bildarchiv', exact: true }).click();
  const phField = page.getByLabel('Was soll das Bild zeigen?');
  for (const t of ['E2E Maske Liste DE', 'E2E Maske Liste EN', 'E2E Maske Kopieren']) {
    await phField.fill(t);
    await page.getByRole('button', { name: 'Platzhalter anlegen' }).click();
    // erst weiter, wenn dieser Platzhalter angelegt ist: das Feld leert sich (die Meldung des vorigen stünde schon da)
    await expect(phField).toHaveValue('');
    await expect(page.getByText(/^Platzhalter B-\d{4} angelegt\.$/).last()).toBeVisible();
  }
  // aktuelles Bild: „E2E Maske Kopieren“ – mit der deutschen Liste verknüpfen
  await pick('Variante verknüpfen', 'E2E Maske Liste DE');
  await expect(page.getByText('Variante verknüpft.')).toBeVisible();
  const variants = page.getByRole('region', { name: 'Varianten dieser Maske' });
  await expect(variants).toContainText('E2E Maske Liste DE');
  await expect(variants.getByRole('button', { name: 'Aus Gruppe lösen' })).toBeVisible();
  expect(await axe()).toEqual([]);

  // Klickstrecke: 1 Liste, 2a Liste EN / 2b Kopieren
  await page.getByLabel('Titel der Klickstrecke').fill('E2E Vertrag anlegen');
  await pick('Bild für 1', 'E2E Maske Liste DE');
  await page.getByLabel('Beschriftung 1').fill('Vertragsliste öffnen');
  await pick('Bild für 2', 'E2E Maske Liste EN');
  await page.getByRole('button', { name: '+ paralleler Weg' }).nth(1).click();
  await pick('Bild für 2b', 'E2E Maske Kopieren');
  await page.getByLabel('Beschriftung 2a').fill('Neu');
  await page.getByLabel('Beschriftung 2b').fill('Kopieren');
  await page.getByRole('button', { name: 'Klickstrecke erstellen' }).click();
  await expect(page.getByText('Klickstrecke im Bildarchiv abgelegt.')).toBeVisible({ timeout: 20000 });
  await expect(page.getByText('Klickstrecke E2E Vertrag anlegen: 1 Vertragsliste öffnen → 2a Neu oder 2b Kopieren', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Klickstrecke aktualisieren' })).toBeVisible();
  expect(await axe()).toEqual([]);
});

test('[T-455] Bildarchiv: nächster Titel bleibt stehen, wenn er eingetippt wird, während der vorige Platzhalter noch angelegt wird', async ({ page }) => {
  // Anlegen verzögern, damit der nächste Titel sicher vor der Antwort eingetippt ist
  await page.route('**/api/v1/image-archive/placeholders', async (r) => {
    await new Promise((x) => setTimeout(x, 1000));
    await r.continue();
  });
  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Bildarchiv', exact: true }).click();
  const field = page.getByLabel('Was soll das Bild zeigen?');
  await field.fill('E2E Platzhalter Eins');
  await page.getByRole('button', { name: 'Platzhalter anlegen' }).click();
  await field.fill('E2E Platzhalter Zwei');
  await expect(page.getByText(/^Platzhalter B-\d{4} angelegt\.$/)).toBeVisible();
  await expect(field).toHaveValue('E2E Platzhalter Zwei');
  await expect(page.getByRole('button', { name: 'Platzhalter anlegen' })).toBeEnabled();
  await page.unroute('**/api/v1/image-archive/placeholders');
});

test('[T-291] Bildarchiv: Stelle im Bild unkenntlich machen und rückgängig, mehrere Labels (Domäne, Gliederung) und Kapitel je Bild', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const h = { 'x-user-id': 'u-admin' };
  const up = await request.post('/api/v1/media', { headers: h, multipart: { file: { name: 'kunde.png', mimeType: 'image/png', buffer: png(640, 360, [180, 40, 40]) } } });
  expect(up.status()).toBe(201);
  const sha = (await up.json()).sha256;
  await request.patch(`/api/v1/image-archive/${sha}`, { headers: h, data: { title: 'E2E Kundendaten' } });
  expect((await request.post('/api/v1/metadata/labels', { headers: h, data: { group: 'domain', code: 'domain.e2e-vertraege', nameDe: 'E2E Verträge', nameEn: 'E2E contracts' } })).status()).toBe(201);

  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Bildarchiv', exact: true }).click();
  await page.getByRole('list', { name: 'Bilder' }).getByRole('button', { name: /E2E Kundendaten/ }).click();
  const privacy = page.getByRole('region', { name: 'Datenschutz im Bild' });
  await expect(privacy).toContainText('Keine Texterkennung eingerichtet');

  // Stelle ohne Maus angeben → unkenntlich
  await privacy.getByText('Stelle markieren: im Bild mit der Maus ziehen oder hier in Prozent angeben').click();
  await privacy.getByLabel('von links %').fill('10');
  await privacy.getByLabel('von oben %').fill('10');
  await privacy.getByLabel('Breite %').fill('40');
  await privacy.getByLabel('Höhe %').fill('15');
  await privacy.getByRole('button', { name: 'Übernehmen' }).click();
  await privacy.getByRole('button', { name: 'Stelle unkenntlich machen' }).click();
  await expect(privacy).toContainText('1 Stelle(n) unkenntlich gemacht');
  expect(await axe()).toEqual([]);
  // rückgängig und wieder an
  await privacy.getByLabel('Personenbezogene Daten unkenntlich machen').click();
  await expect(privacy).toContainText('Unkenntlichmachung ist ausgeschaltet');
  await privacy.getByLabel('Personenbezogene Daten unkenntlich machen').click();
  await expect(privacy).toContainText('1 Stelle(n) unkenntlich gemacht');

  // Labels und Kapitel
  const labels = page.getByRole('region', { name: 'Labels und Kapitel' });
  const pickFirst = async (name: string, text?: string) => {
    const select = labels.getByRole('combobox', { name, exact: true });
    const opt = await select.evaluate((el, t) => {
      const o = [...(el as HTMLSelectElement).options].find((x) => x.value && (!t || x.text.includes(t)));
      return { value: o?.value ?? '', text: o?.text ?? '' };
    }, text);
    expect(opt.value).not.toBe('');
    await select.selectOption(opt.value);
    // erst weiter, wenn die Liste neu geladen ist – sonst liest der nächste Aufruf noch die alte Auswahl (Wettlauf in CI)
    await expect(labels.getByRole('button', { name: `${opt.text} entfernen` }).first()).toBeVisible();
  };
  await pickFirst('Domäne hinzufügen', 'E2E Verträge');
  await expect(labels).toContainText('E2E Verträge');
  await pickFirst('Gliederung hinzufügen');
  await expect(page.getByText('Label hinzugefügt.').last()).toBeVisible();
  await pickFirst('Gliederung hinzufügen');
  await pickFirst('Kapitel hinzufügen');
  await expect(page.getByText('Kapitel zugeordnet.')).toBeVisible();
  await expect.poll(async () => {
    const it = (await (await request.get('/api/v1/image-archive', { headers: h })).json()).items.find((i: any) => i.sha === sha);
    return [it.labels.filter((l: any) => l.group === 'outline').length, it.labels.filter((l: any) => l.group === 'domain').length, it.chapters.length, it.redaction.active];
  }).toEqual([2, 1, 1, 1]);
  await labels.getByRole('button', { name: 'E2E Verträge entfernen' }).click();
  await expect(labels.getByRole('button', { name: 'E2E Verträge entfernen' })).toHaveCount(0);
  expect(await axe()).toEqual([]);
});

test('[T-295] Kapitelsteuerung: Kapitel und Unterkapitel ergänzen, Kapitelanweisung mit Version, Anzeige in der Werkstatt, Unterkapitel ablösen → Historie und zurückholen', async ({ page }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Kapitelsteuerung', exact: true }).click();
  await page.getByLabel('Titel des Kapitels').fill('9. E2E Vertrag kündigen');
  await page.getByLabel('Gültig ab (neues Kapitel)').fill('2026.3');
  await page.getByRole('button', { name: 'Kapitel ergänzen' }).click();
  await expect(page.getByText('Kapitel „9. E2E Vertrag kündigen“ ergänzt.')).toBeVisible();
  const editor = page.getByRole('group', { name: 'Anweisung bearbeiten' });
  await editor.getByLabel('Worauf es ankommt (kurze Anleitung)').fill('Nur die Sicht des Händlers beschreiben.');
  await editor.getByLabel('Wichtige Themen (je Zeile eines – müssen vorkommen)').fill('Kündigungsgrund\nKündigungsfrist');
  await editor.getByLabel('Nicht beschreiben (je Zeile eines)').fill('Storno');
  await page.getByRole('button', { name: 'Anweisung speichern' }).click();
  await expect(page.getByText('Anweisung gespeichert.')).toBeVisible();
  const tree = page.getByRole('list', { name: 'Kapitel' });
  await expect(tree.getByRole('listitem').filter({ hasText: '9. E2E Vertrag kündigen' }).first()).toContainText('ab 2026.3');
  await page.getByLabel('Fehlendes Unterkapitel').fill('9.1 E2E Kündigung erfassen');
  await page.getByRole('button', { name: 'Unterkapitel ergänzen' }).click();
  await expect(page.getByText('Unterkapitel „9.1 E2E Kündigung erfassen“ ergänzt.')).toBeVisible();
  expect(await axe()).toEqual([]);

  // Anweisung in der Werkstatt
  await page.getByRole('link', { name: 'Zur Werkstatt' }).click();
  const banner = page.getByRole('complementary', { name: 'Kapitelanweisung' });
  await expect(banner).toContainText('Nur die Sicht des Händlers beschreiben.');
  await expect(banner).toContainText('Nicht beschreiben: Storno.');
  await page.goBack();

  // Unterkapitel ablösen → Historie, zurückholen
  await tree.getByRole('button', { name: '9.1 E2E Kündigung erfassen' }).click();
  await page.getByLabel('Titel des Nachfolgers').fill('9.1 E2E Kündigung anlegen');
  await page.getByLabel('Nachfolger gültig ab').fill('2026.4');
  await page.getByRole('button', { name: 'Ablösen und in die Historie legen' }).click();
  await expect(page.getByText('„9.1 E2E Kündigung erfassen“ in die Historie gelegt – ersetzt durch „9.1 E2E Kündigung anlegen“.')).toBeVisible();
  const row = page.getByRole('row').filter({ hasText: '9.1 E2E Kündigung erfassen' });
  await expect(row).toContainText('9.1 E2E Kündigung anlegen');
  await expect(row).toContainText('bis 2026.4');
  await expect(tree).not.toContainText('9.1 E2E Kündigung erfassen');
  expect(await axe()).toEqual([]);
  await row.getByRole('button', { name: 'Zurückholen' }).click();
  await expect(page.getByText('„9.1 E2E Kündigung erfassen“ aus der Historie zurückgeholt.')).toBeVisible();
  await expect(tree).toContainText('9.1 E2E Kündigung erfassen');
});

test('[T-300] Schreibstil: Hausregeln (Anführungszeichen, Zahlen, Datum) automatisch korrigieren, Englisch prüfen, Zielgruppe und erlaubte Begriffe; Lesbarkeit je Kapitel', async ({ page }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Schreibstil' }).click();
  // Deutsch: Hausregeln
  await page.getByRole('textbox', { name: 'Text' }).fill('Klicken Sie auf "Speichern". Es gibt 3 Rollen ab 2026-10-23 in OneSCM.');
  await page.getByRole('button', { name: 'Prüfen', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Stilwert' })).toContainText('Typografie 1');
  await page.getByRole('button', { name: /Automatisch korrigieren/ }).click();
  await expect(page.getByRole('textbox', { name: 'Text' })).toHaveValue('Klicken Sie auf „Speichern“. Es gibt drei Rollen ab 23.10.2026 in oneSCM.');
  expect(await axe()).toEqual([]);
  // Englisch: a/an
  await page.getByLabel('Sprache des Textes').selectOption('en');
  await page.getByRole('textbox', { name: 'Text' }).fill('Create a order for the dealer.');
  await page.getByRole('button', { name: 'Prüfen', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Stilwert' })).toContainText('Grammatik 1');
  await expect(page.getByRole('button', { name: 'In Präsens umwandeln' })).toHaveCount(0);
  await page.getByRole('button', { name: /Automatisch korrigieren/ }).click();
  await expect(page.getByRole('textbox', { name: 'Text' })).toHaveValue('Create an order for the dealer.');

  // Regeln: Zielgruppe und erlaubte Begriffe
  await page.getByRole('tab', { name: 'Regeln' }).click();
  await page.getByLabel('Zielgruppe (Lesbarkeit)').selectOption('expert');
  await page.getByLabel(/Erlaubte Begriffe/).fill('BTO\nVIN');
  await page.getByRole('button', { name: 'Stilregeln speichern' }).click();
  await expect(page.getByText('Stilregeln gespeichert.')).toBeVisible();
  expect(await axe()).toEqual([]);

  // Lesbarkeit je Kapitel im Schreibstil (ein Kapitelentwurf wird bei Bedarf erzeugt)
  const h = { 'x-user-id': 'u-redaktion' };
  const chapters = await (await page.request.get('/api/v1/chapters', { headers: h })).json();
  if (!chapters.some((c: any) => c.versions.length)) {
    for (const c of chapters) if ((await page.request.post(`/api/v1/chapters/${c.id}/generate`, { headers: h })).ok()) break;
  }
  await page.reload();
  await page.getByRole('tab', { name: 'Kapitel' }).click();
  const select = page.getByRole('combobox', { name: 'Kapitel', exact: true });
  // erstes Kapitel, dessen Fassung Sätze enthält (Fassungen nur aus Lücken haben keine Lesbarkeit)
  const values = await select.evaluate((el) => [...(el as HTMLSelectElement).options].map((o) => o.value).filter(Boolean));
  const read = page.getByRole('region', { name: 'Lesbarkeit' });
  for (const value of values) {
    await select.selectOption(value);
    await expect(page.getByRole('status').getByRole('link', { name: 'in der Werkstatt öffnen' })).toHaveAttribute('href', `/werkstatt/${value}`);
    if (await read.count()) break;
  }
  await expect(read).toContainText('Lesbarkeit für Fachanwender und Administration');
  await expect(read).toContainText('Flesch');
  expect(await axe()).toEqual([]);
});

test('[T-304] Pipeline, Backlog, Intern: Jira-Tickets je Gliederung mit Erstelldatum, Stream und Produktionsdatum, vorab dokumentieren, interne Themen', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const h = { 'x-user-id': 'u-admin' };
  const md = '---\nroles: [all]\ndivisions: [all]\nevidence_status: source_confirmed\n---\n# 14. E2E-Pipeline Kündigung\n\n## 14.1 Kündigungsgrund erfassen\n\nSie erfassen den Grund.\n';
  expect((await request.post('/api/v1/imports', { headers: h, multipart: { file: { name: 'e2e_pipeline.md', mimeType: 'text/markdown', buffer: Buffer.from(md) } } })).status()).toBe(202);
  const csv = 'Summary,Issue key,Issue Type,Status,Created,Custom field (Stream),Custom field (Production Date)\n'
    + `Kündigungsgrund erfassen in Pipeline Kündigung,E2EPIPE-1,Story,In Progress,01.10.2026,Stream E2E,15.03.${new Date().getFullYear() + 1}\n`
    + 'Vorlage für Kündigung,E2EPIPE-2,Story,PI Backlog,02.10.2026,Stream E2E,\n';
  expect((await request.post('/api/v1/imports', { headers: h, multipart: { file: { name: 'e2e_pipeline.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) } } })).status()).toBe(202);
  // warten, bis beide Importe durch sind (Ticketquelle vorhanden)
  await expect.poll(async () => (await (await request.get('/api/v1/ticket-releases', { headers: h })).json()).tickets?.filter((t: any) => t.key.startsWith('E2EPIPE')).length ?? 0, { timeout: 15000 }).toBe(2);

  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-redaktion');
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Pipeline', exact: true }).click();
  await page.getByRole('button', { name: 'Aus Jira-Tickets abgleichen' }).click();
  await expect(page.getByText(/Jira-Tickets abgeglichen/)).toBeVisible();
  const card = page.locator('.card', { hasText: 'E2E-Pipeline Kündigung' });
  const row = card.locator('tr', { hasText: 'E2EPIPE-1' });
  await expect(row).toContainText('01.10.2026');
  await expect(row).toContainText('Stream E2E');
  await expect(row).toContainText(`15.03.${new Date().getFullYear() + 1}`);
  await expect(card.getByRole('heading', { name: '14.1 Kündigungsgrund erfassen' })).toBeVisible();
  expect(await axe()).toEqual([]);
  // vorab dokumentieren
  await row.getByRole('button', { name: /bearbeiten/ }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('textbox', { name: /Dokumentation \(Markdown\)/ }).fill('1. Öffnen Sie den Vertrag.\n2. Wählen Sie den Kündigungsgrund.');
  expect(await axe()).toEqual([]);
  await dlg.getByRole('button', { name: 'Speichern' }).click();
  await expect(row).toContainText('bereits dokumentiert');
  // Backlog
  await page.getByRole('navigation', { name: 'Arbeitsbereiche' }).getByRole('link', { name: /Backlog/ }).click();
  await expect(page.locator('tr', { hasText: 'E2EPIPE-2' })).toContainText('PI Backlog');
  // Intern mit Themen
  await page.getByRole('navigation', { name: 'Arbeitsbereiche' }).getByRole('link', { name: /Intern/ }).click();
  await page.getByRole('tab', { name: /Migration/ }).click();
  await page.getByRole('button', { name: 'Neuer Eintrag' }).click();
  await expect(page.getByRole('dialog').getByRole('combobox', { name: /Thema/ })).toHaveValue('migration');
  await page.getByRole('dialog').getByRole('textbox', { name: 'Titel' }).fill('E2E Migrationsplan');
  await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
  await expect(page.locator('tr', { hasText: 'E2E Migrationsplan' })).toContainText('Migration');
  expect(await axe()).toEqual([]);
});

test('[T-308] RAG v2: Frage mit Abkürzung wird erweitert und belegt, Lückenfrage nennt unbekannte Begriffe; Prüflauf je Verfahren mit nDCG@6', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const adm = { 'X-User-Id': 'u-admin' };
  expect((await request.post('/api/v1/abbreviations', { headers: adm, data: { abbreviation: 'RLQ', expansion: 'Rücklaufquittung' } })).ok()).toBeTruthy();
  const res = await request.post('/api/v1/imports', { headers: adm, multipart: { file: { name: 'e2e-rag.md', mimeType: 'text/markdown', buffer: Buffer.from('---\nroles: [all]\ndivisions: [all]\n---\n# E2E Lager\n\n## E2E Rücklaufquittung buchen\n\nDie Rücklaufquittung bucht das Lager innerhalb von zwei Werktagen.\n') } } });
  const id = (await res.json()).id;
  await expect.poll(async () => (await (await request.get(`/api/v1/imports/${id}`, { headers: adm })).json()).status).toBe('completed');

  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });
  await nav.getByRole('link', { name: 'Fragen & Antworten' }).click();
  await page.getByLabel('Ihre Frage').fill('Wer bucht die RLQ?');
  await page.getByRole('button', { name: 'Fragen', exact: true }).click();
  const answer = page.getByRole('region', { name: 'Antwort mit Belegen' });
  await expect(answer).toContainText('Die Rücklaufquittung bucht das Lager innerhalb von zwei Werktagen.');
  await expect(page.getByText(/Abfrage erweitert um „Rücklaufquittung“/)).toBeVisible();
  expect(await axe()).toEqual([]);
  await page.getByLabel('Ihre Frage').fill('Wie buche ich eine Rücklaufquittung in Quantenkryptografie?');
  await page.getByRole('button', { name: 'Fragen', exact: true }).click();
  await expect(page.getByText(/in den Quellen nicht gefunden: Quantenkryptografie/)).toBeVisible();

  // Prüflauf mit Verfahren v1 und v2
  const csv = 'Frage;Erwartete Quelle;Keine Antwort\r\nWer bucht die RLQ?;e2e-rag.md;\r\n';
  await nav.getByRole('link', { name: 'Antwortqualität', exact: true }).click();
  await page.getByTestId('eval-input').setInputFiles({ name: 'e2e-rag.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(page.getByText('1 Testfragen aus „e2e-rag.csv“ eingelesen.')).toBeVisible();
  await page.getByRole('combobox', { name: /Verfahren/ }).selectOption('v1');
  await page.getByRole('button', { name: 'Prüflauf starten' }).click();
  await expect(page.getByText(/Prüflauf fertig/)).toBeVisible({ timeout: 30000 });
  await expect(page.getByText(/Verfahren v1/)).toBeVisible();
  await page.getByRole('combobox', { name: /Verfahren/ }).selectOption('v2');
  await page.getByRole('button', { name: 'Prüflauf starten' }).click();
  await expect(page.getByText(/Verfahren v2/)).toBeVisible({ timeout: 30000 });
  const kpis = page.getByRole('group', { name: 'Kennzahlen' });
  await expect(kpis).toContainText('nDCG@6');
  await expect(kpis).toContainText('1.00');
  expect(await axe()).toEqual([]);
});

test('[T-313] TRIAGE nach dem Einlesen, Vorschlag übernehmen, Inhalts-Dashboard, Agenten mit Plan und Aufgaben, GOAL-Abgleich – barrierefrei', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const adm = { 'X-User-Id': 'u-admin' };
  const outline = '---\nroles: [all]\ndivisions: [all]\nevidence_status: source_confirmed\n---\n# 15. Leasingrückgabe\n\n## 15.1 Leasingrückgabe anmelden\n\nDie Leasingrückgabe wird im Portal angemeldet.\n';
  const mixed = '---\ndivisions: [all]\nevidence_status: source_confirmed\n---\n# E2E Schulung Leasing\n\n## Leasingrückgabe anmelden kurz erklärt\n\n1. Öffnen Sie das Portal.\n2. Melden Sie die Leasingrückgabe an.\n';
  for (const [name, body] of [['e2e_triage_gliederung.md', outline], ['e2e_triage_schulung.md', mixed]]) {
    const id = (await (await request.post('/api/v1/imports', { headers: adm, multipart: { file: { name, mimeType: 'text/markdown', buffer: Buffer.from(body) } } })).json()).id;
    await expect.poll(async () => (await (await request.get(`/api/v1/imports/${id}`, { headers: adm })).json()).status).toBe('completed');
  }
  await expect.poll(async () => (await (await request.get('/api/v1/triage/results?status=proposed', { headers: adm })).json()).items.some((r: any) => r.text.includes('Melden Sie die Leasingrückgabe')), { timeout: 15000 }).toBe(true);

  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-redaktion');
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });
  await nav.getByRole('link', { name: 'Triage', exact: true }).click();
  const row = page.locator('tr', { hasText: 'Melden Sie die Leasingrückgabe' });
  await expect(row).toContainText('verschieben');
  await expect(row).toContainText('15.1 Leasingrückgabe anmelden');
  await expect(row).toContainText('Detaillevel: HappyPath');
  expect(await axe()).toEqual([]);
  await row.getByRole('button', { name: /Vorschlag übernehmen/ }).click();
  await expect(page.getByText('Vorschlag übernommen.')).toBeVisible();
  // Inhalts-Dashboard
  await nav.getByRole('link', { name: 'Inhalts-Dashboard' }).click();
  await expect(page.getByRole('table', { name: 'Chunks, Wörter und Labels je Kapitel' })).toContainText('15. Leasingrückgabe');
  expect(await axe()).toEqual([]);
  // Agenten: Plan, Aufgaben, Entscheidungen
  await nav.getByRole('link', { name: 'Aufgaben & Entscheidungen' }).click();
  await page.getByRole('button', { name: 'Plan erstellen / verfeinern' }).click();
  await expect(page.getByText(/Plan mit \d+ Schritten/)).toBeVisible();
  await expect(page.getByRole('table', { name: 'Aufgaben der Agenten' })).toBeVisible();
  expect(await axe()).toEqual([]);
  // GOAL
  await page.getByRole('navigation', { name: 'Agenten' }).getByRole('link', { name: /GOAL/ }).click();
  await page.getByRole('button', { name: 'Abgleich ausführen' }).click();
  await expect(page.getByText(/Ziel-Abgleich: \d+ % der Kriterien erfüllt/)).toBeVisible();
  await expect(page.getByRole('table', { name: 'Ergebnis des Ziel-Abgleichs mit Empfehlungen' })).toContainText('Pflichtlabels');
  expect(await axe()).toEqual([]);
});

test('[T-318] Übersetzung: KI-Übersetzung, Büro-Austausch (XLIFF), Länderreview mit MQM und „zurück an Übersetzung“, Übersetzungsspeicher und Glossar je Sprache – barrierefrei', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const red = { 'X-User-Id': 'u-redaktion' };
  const adm = { 'X-User-Id': 'u-admin' };
  const project = await (await request.get('/api/v1/projects/p_default', { headers: adm })).json();
  const languages = [...new Set([...(project.languages ?? []), 'fr', 'de-ch'])];
  expect((await request.patch('/api/v1/projects/p_default', { headers: adm, data: { languages } })).ok()).toBeTruthy();
  const ch = await (await request.post('/api/v1/chapter-assistant', { headers: red, data: { title: 'E2E Kündigung übersetzen', purpose: 'Mit dieser Anleitung kündigen Sie einen Vertrag.', steps: ['Öffnen Sie **Verträge**', 'Klicken Sie auf **Kündigen**'], result: 'Der Vertrag ist gekündigt.' } })).json();
  expect((await request.post(`/api/v1/chapter-versions/${ch.versionId}/submit`, { headers: red })).ok()).toBeTruthy();
  expect((await request.post(`/api/v1/chapter-versions/${ch.versionId}/approve`, { headers: { 'X-User-Id': 'u-freigabe' }, data: { comment: 'ok' } })).ok()).toBeTruthy();
  const tr = await (await request.post('/api/v1/translations', { headers: red, data: { chapterId: ch.chapterId, language: 'fr' } })).json();

  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-redaktion');
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });
  await nav.getByRole('link', { name: 'Übersetzungen', exact: true }).click();
  await page.getByLabel('Kapitel für Übersetzungen').selectOption({ label: 'E2E Kündigung übersetzen' });
  await page.locator('tr', { hasText: 'Französisch' }).getByRole('button', { name: 'Öffnen', exact: true }).click();
  await page.getByRole('button', { name: 'Unübersetzte Absätze mit KI übersetzen' }).click();
  await expect(page.getByText(/KI \(demo-extractive\)/).first()).toBeVisible({ timeout: 15000 });
  await page.getByText('Übersetzungsbüro: XLIFF 1.2 oder Excel').click();
  await expect(page.getByRole('button', { name: 'XLIFF 1.2 herunterladen' })).toBeVisible();
  // Länderreview anfordern
  const review = page.getByRole('region', { name: 'Länderreview' });
  await review.getByRole('combobox', { name: /Prüferin/ }).selectOption({ label: 'Fachprüfung (Demo)' });
  await review.getByRole('textbox', { name: /Markt/ }).fill('FR');
  await review.getByRole('button', { name: 'Länderreview anfordern' }).click();
  await expect(review).toContainText('offen');
  expect(await axe()).toEqual([]);
  // die Prüferin erfasst einen Fehler und gibt zurück
  await page.getByLabel('Demo-Benutzer').selectOption('u-fachpruefung');
  await nav.getByRole('link', { name: 'Übersetzungen', exact: true }).click();
  await page.getByLabel('Kapitel für Übersetzungen').selectOption({ label: 'E2E Kündigung übersetzen' });
  await page.locator('tr', { hasText: 'Französisch' }).getByRole('button', { name: 'Öffnen', exact: true }).click();
  const r2 = page.getByRole('region', { name: 'Länderreview' });
  await r2.getByRole('combobox', { name: 'Schwere' }).selectOption('critical');
  await r2.getByRole('textbox', { name: 'Beschreibung' }).fill('Kündigungsfrist fehlt');
  await r2.getByRole('button', { name: 'Erfassen' }).click();
  await expect(r2.getByRole('table', { name: 'Erfasste Fehler des Länderreviews' })).toContainText('Kündigungsfrist fehlt');
  await expect(r2.getByRole('button', { name: 'Freigeben (Land)' })).toBeDisabled();
  expect(await axe()).toEqual([]);
  await r2.getByRole('button', { name: 'Zurück an Übersetzung' }).click();
  await expect(r2).toContainText('zurück an Übersetzung');
  // Übersetzungsspeicher und Glossar je Sprache
  // erst die neue Seite abwarten: beim Seitenwechsel steht die vorige kurz noch im DOM (Transition)
  await nav.getByRole('link', { name: 'Übersetzungsspeicher' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Übersetzungsspeicher' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Zielsprache' }).selectOption('fr');
  await expect(page.getByRole('heading', { name: /Deutsch → Französisch/ })).toBeVisible();
  expect(await axe()).toEqual([]);
  await nav.getByRole('link', { name: 'Glossar je Sprache' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Glossar je Sprache' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Zielsprache' }).selectOption('de-ch');
  await expect(page.getByRole('heading', { name: /Deutsch → Deutsch \(Schweiz\)/ })).toBeVisible();
  expect(await axe()).toEqual([]);
  expect(tr.language).toBe('fr');
});

test('[T-323] Tonalität je Rolle in der Stilprüfung, Ticket-Einstufung im Release-Abgleich, Zukunfts-Inhalte im Export, Releaseletter aus dem Projektvergleich – barrierefrei', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const adm = { 'X-User-Id': 'u-admin' };
  const red = { 'X-User-Id': 'u-redaktion' };
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });

  // S-02: Ton für die Rolle Dealer einstellen und in der Prüfung wählen
  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  await page.goto('/schreibstil');
  await page.getByRole('tab', { name: 'Regeln' }).click();
  await page.getByRole('combobox', { name: 'Ton für Rolle Dealer' }).selectOption('friendly');
  expect(await axe()).toEqual([]);
  await page.getByRole('button', { name: 'Stilregeln speichern' }).click();
  await expect(page.getByText('Stilregeln gespeichert.')).toBeVisible();
  await page.getByRole('tab', { name: 'Textfeld' }).click();
  await page.getByRole('combobox', { name: 'Rolle' }).selectOption({ label: 'Dealer' });
  await page.getByRole('textbox', { name: 'Text' }).fill('Sie müssen den Antrag speichern.');
  await page.getByRole('button', { name: 'Prüfen', exact: true }).click();
  await expect(page.getByText('Ton: freundlich')).toBeVisible();
  await expect(page.locator('.style-sentence').first()).toHaveAttribute('title', /wirkt streng/);
  expect(await axe()).toEqual([]);
  await request.put('/api/v1/style/rules', { headers: adm, data: { tone: { products: {}, roles: {} } } });

  // W-03: Ticket als Background einstufen
  const csv = [
    'Summary,Issue key,Issue Type,Status,Fix Version/s,Created,Description',
    '"E2E Vertrag pausieren",E2ETC-1,Story,Fertig,2096.2,2026-02-05T10:00:00.000+0100,"Der Vertrag lässt sich pausieren."',
    '"E2E Migration",E2ETC-2,Story,Fertig,2096.2,2026-02-06T10:00:00.000+0100,"Migration der Altdaten."',
  ].join('\n');
  expect((await request.post('/api/v1/imports', { headers: adm, multipart: { file: { name: 'e2e_einstufung.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) } } })).status()).toBe(202);
  await expect.poll(async () => (await (await request.get('/api/v1/ticket-releases', { headers: adm })).json()).releases.some((r: any) => r.label === '2096.2')).toBe(true);
  await nav.getByRole('link', { name: 'Release-Abgleich' }).click();
  await page.getByRole('button', { name: '2096.2' }).click();
  await page.getByRole('combobox', { name: 'Einstufung E2ETC-2' }).selectOption('background');
  await expect(page.getByRole('row', { name: /E2ETC-2/ })).toContainText('Background');
  await expect(page.getByRole('combobox', { name: 'Einstufung E2ETC-2' })).toHaveValue('background');
  await page.getByRole('combobox', { name: 'Einstufung E2ETC-1' }).selectOption('approved');
  await expect(page.getByRole('combobox', { name: 'Einstufung E2ETC-1' })).toHaveValue('approved');
  expect(await axe()).toEqual([]);

  // W-09: Kapitel mit „gültig ab“ 2096.3 ist im Export mit Stand 2096.2 ausgeblendet
  const mk = async (title: string) => {
    const ch = await (await request.post('/api/v1/chapter-assistant', { headers: red, data: { title, purpose: 'Mit dieser Anleitung pausieren Sie einen Vertrag.', steps: ['Öffnen Sie **Verträge**', 'Klicken Sie auf **Pausieren**'], result: 'Der Vertrag ist pausiert.' } })).json();
    expect((await request.post(`/api/v1/chapter-versions/${ch.versionId}/submit`, { headers: red })).ok()).toBeTruthy();
    expect((await request.post(`/api/v1/chapter-versions/${ch.versionId}/approve`, { headers: { 'X-User-Id': 'u-freigabe' }, data: { comment: 'ok' } })).ok()).toBeTruthy();
    return ch;
  };
  const now = await mk('E2E Vertrag pausieren');
  const later = await mk('E2E Vertrag übertragen');
  expect((await request.patch(`/api/v1/structure/chapters/${now.chapterId}`, { headers: red, data: { validFrom: '2096.2' } })).ok()).toBeTruthy();
  expect((await request.patch(`/api/v1/structure/chapters/${later.chapterId}`, { headers: red, data: { validFrom: '2096.3' } })).ok()).toBeTruthy();
  await nav.getByRole('link', { name: 'Export', exact: true }).click();
  await page.getByRole('textbox', { name: 'Stand (Release)' }).fill('2096.2');
  await page.getByRole('button', { name: 'Export erstellen' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Zukunfts-Inhalte' })).toContainText('„E2E Vertrag übertragen“ (gültig ab 2096.3)');
  expect(await axe()).toEqual([]);

  // W-04: Release veröffentlichen und Letter-Entwurf aus dem Projektvergleich
  const rel = await (await request.post('/api/v1/releases', { headers: { 'X-User-Id': 'u-freigabe' }, data: { version: '2096.2' } })).json();
  expect(rel.future.map((f: any) => f.title)).toContain('E2E Vertrag übertragen');
  await nav.getByRole('link', { name: 'Veröffentlichung' }).click();
  const item = page.getByRole('listitem').filter({ hasText: 'Version 2096.2' });
  await item.getByRole('button', { name: 'Änderungen anzeigen' }).click();
  const cmp = page.getByRole('region', { name: 'Projektvergleich' });
  await expect(cmp).toContainText('„E2E Vertrag pausieren“');
  await expect(cmp).toContainText('E2ETC-1');
  await expect(cmp).not.toContainText('E2ETC-2');
  expect(await axe()).toEqual([]);
  await cmp.getByRole('button', { name: 'Releaseletter-Entwurf erzeugen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Releaseletter' })).toBeVisible();
  await expect(page.getByLabel('Text (Markdown)')).toHaveValue(/# Releaseletter 2096\.2/);
  await expect(page.getByLabel('Text (Markdown)')).toHaveValue(/- \*\*E2E Vertrag pausieren\*\* – neu ab 2096\.2/);
  expect(await axe()).toEqual([]);
  // aufräumen: „gültig ab“ zurück, damit spätere Exporte vollständig bleiben
  for (const c of [now, later]) await request.patch(`/api/v1/structure/chapters/${c.chapterId}`, { headers: red, data: { validFrom: null } });
});

test('[T-327] Kapitelbewertung mit Ampel und Plausibilität je Aussage, Funde in die Fehlerliste, Status mit Begründung – barrierefrei', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const red = { 'X-User-Id': 'u-redaktion' };
  const ch = await (await request.post('/api/v1/chapter-assistant', { headers: red, data: { title: 'E2E Bewertung Antrag', purpose: 'Mit dieser Anleitung legen sie einen Antrag an , der Antrag wird gespeichert werden.', steps: ['Öffnen Sie **Anträge**', 'Klicken Sie auf **Neu**'], result: 'Der Antrag ist gespeichert.' } })).json();
  expect(ch.versionId).toBeTruthy();

  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-redaktion');
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });
  await nav.getByRole('link', { name: 'Kapitelbewertung' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Kapitelbewertung' })).toBeVisible();
  await page.getByRole('button', { name: 'E2E Bewertung Antrag' }).click();
  const criteria = page.getByRole('list', { name: 'Kriterien' });
  for (const c of ['Sprache', 'Ziel', 'Tonalität', 'Quellenabgleich', 'Fakten']) await expect(criteria).toContainText(c);
  await expect(page.getByRole('region', { name: 'Aussagen' })).toContainText('unbelegt');
  expect(await axe()).toEqual([]);
  await page.getByRole('button', { name: 'Funde in die Fehlerliste' }).click();
  await expect(page.getByText(/Fehlerliste: \d+ neue Funde/)).toBeVisible();

  await nav.getByRole('link', { name: 'Fehlerliste' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Fehlerliste' })).toBeVisible();
  const row = page.getByRole('row', { name: /E2E Bewertung Antrag/ }).first();
  await expect(row).toContainText('offen');
  const nr = (await row.getByRole('rowheader').textContent())!.trim();
  await row.getByRole('combobox', { name: `Status ${nr}` }).selectOption('rejected');
  await page.getByRole('textbox', { name: `Begründung ${nr}` }).fill('Bewusst so formuliert');
  await page.getByRole('button', { name: 'Ablehnen' }).click();
  await expect(page.getByText(`${nr}: abgelehnt.`)).toBeVisible();
  await page.getByRole('combobox', { name: 'Status', exact: true }).selectOption('rejected');
  await expect(page.getByRole('row', { name: new RegExp(nr) })).toContainText('Bewusst so formuliert');
  expect(await axe()).toEqual([]);
  const csv = await (await request.get('/api/v1/language-errors/export', { headers: red })).text();
  expect(csv).toContain(`${nr};`);
  expect(csv).toContain('abgelehnt (Bewusst so formuliert)');
});

test('[T-331] Überarbeitung: Prüffassung exportieren, KI-Lektorat, Drei-Spalten-Ansicht mit Wortvergleich, eigene Fassung übernehmen, interner Kommentar – barrierefrei', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const red = { 'X-User-Id': 'u-redaktion' };
  const ch = await (await request.post('/api/v1/chapter-assistant', { headers: red, data: { title: 'E2E Lektorat Kennwort', purpose: 'Mit dieser Anleitung ändern Sie Ihr Kennwort.', steps: ['Öffnen Sie **Profil**', 'Klicken Sie auf **Sicherheit**'], result: 'Das Kennwort wurde gespeichert.' } })).json();
  expect(ch.versionId).toBeTruthy();

  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-redaktion');
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });
  // Prüffassung für Word nur beim Format Word
  await nav.getByRole('link', { name: 'Export' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Export' })).toBeVisible();
  await page.getByLabel('Format').selectOption('docx');
  await page.getByLabel(/Prüffassung für Word/).check();
  await expect(page.getByRole('textbox', { name: 'Fertig, wenn …' })).toBeVisible();

  await nav.getByRole('link', { name: 'Überarbeitung' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Überarbeitung' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Kapitel', exact: true }).selectOption({ label: 'E2E Lektorat Kennwort – Version 1 (Entwurf)' });
  expect(await axe()).toEqual([]);
  await page.getByRole('button', { name: 'KI-Lektorat starten' }).click();
  await expect(page.getByText(/KI-Lektorat: \d+ Vorschläge/)).toBeVisible();
  const item = page.getByTestId('revision-proposal').filter({ hasText: 'wurde' }).first();
  await expect(item.locator('del', { hasText: 'wurde' })).toBeVisible();
  await expect(item.locator('ins', { hasText: 'wird' })).toBeVisible();
  expect(await axe()).toEqual([]);
  await item.getByLabel('Text für den Entwurf').fill('Das Kennwort ist jetzt gespeichert.');
  await item.getByLabel('Interner Kommentar (nie im Export)').fill('Mit Fachbereich abgestimmt');
  await item.getByRole('button', { name: 'Übernehmen' }).click();
  await expect(page.getByText('Vorschlag in den Entwurf übernommen.')).toBeVisible();
  await page.getByLabel('Status').selectOption('accepted');
  const done = page.getByTestId('revision-proposal').filter({ hasText: 'übernommen' }).first();
  await expect(done).toContainText('Das Kennwort ist jetzt gespeichert.');
  await expect(done.getByLabel('Interner Kommentar (nie im Export)')).toHaveValue('Mit Fachbereich abgestimmt');
  const v = await (await request.get(`/api/v1/chapter-versions/${ch.versionId}`, { headers: red })).json();
  expect(v.sections.flatMap((s: any) => s.blocks.map((b: any) => b.text))).toContain('Das Kennwort ist jetzt gespeichert.');
});

test('[T-335] Textvarianten und Prüferprofile – barrierefrei', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const red = { 'X-User-Id': 'u-redaktion' };
  const ch = await (await request.post('/api/v1/chapter-assistant', { headers: red, data: { title: 'E2E Varianten Löschen', purpose: 'Mit dieser Anleitung löschen Sie einen Datensatz. Die Übertragung ist garantiert fehlerfrei.', steps: ['Öffnen Sie **Stammdaten**', 'Klicken Sie auf **Löschen**, um den Datensatz endgültig zu löschen'], result: 'Der Datensatz ist gelöscht und erscheint nicht mehr in der Liste.' } })).json();
  expect(ch.versionId).toBeTruthy();

  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-redaktion');
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });
  await nav.getByRole('link', { name: 'Textvarianten' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Textvarianten' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Kapitel', exact: true }).selectOption({ label: 'E2E Varianten Löschen – Version 1' });
  const tabs = page.getByRole('tablist', { name: 'Varianten' });
  await expect(tabs.getByRole('tab')).toHaveCount(3);
  await expect(page.getByRole('tabpanel', { name: 'Fassung Endanwender' })).toContainText('Öffnen Sie');
  await tabs.getByRole('tab', { name: /Kurzfassung/ }).click();
  await expect(page.getByRole('tabpanel', { name: 'Fassung Kurzfassung (Management)' })).toContainText('Mit dieser Anleitung löschen Sie einen Datensatz.');
  expect(await axe()).toEqual([]);

  await nav.getByRole('link', { name: 'Prüferprofile' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Prüferprofile' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Kapitel', exact: true }).selectOption({ label: 'E2E Varianten Löschen – Version 1' });
  await expect(page.getByText('Für diese Version gibt es noch keine Prüfung.')).toBeVisible();
  await page.getByRole('button', { name: 'Prüfung starten' }).click();
  await expect(page.getByText('Prüfung abgeschlossen (4 Profile).')).toBeVisible();
  const compliance = page.getByRole('list', { name: 'Funde Compliance' });
  await expect(compliance).toContainText('Folgenreiche Aktion');
  await expect(compliance).toContainText('garantiert');
  for (const p of ['Fachlich', 'Redaktion', 'Compliance', 'Endanwender']) await expect(page.getByRole('heading', { level: 2, name: new RegExp(`^${p} `) })).toBeVisible();
  expect(await axe()).toEqual([]);
});

test('[T-340] Vorher/Nachher mit Schieberegler und Gegenüberstellung im Archiv, PowerPoint im Export – barrierefrei', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const red = { 'X-User-Id': 'u-redaktion' };
  const v1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAKAAAABaCAYAAAA/xl1SAAAABHNCSVQICAgIfAhkiAAAAAFzUkdCAK7OHOkAAAEDSURBVHic7dIxAcAgAMAwwL8zbgSgZMjosURBj8597jcgsuoA/s2ApAxIyoCkDEjKgKQMSMqApAxIyoCkDEjKgKQMSMqApAxIyoCkDEjKgKQMSMqApAxIyoCkDEjKgKQMSMqApAxIyoCkDEjKgKQMSMqApAxIyoCkDEjKgKQMSMqApAxIyoCkDEjKgKQMSMqApAxIyoCkDEjKgKQMSMqApAxIyoCkDEjKgKQMSMqApAxIyoCkDEjKgKQMSMqApAxIyoCkDEjKgKQMSMqApAxIyoCkDEjKgKQMSMqApAxIyoCkDEjKgKQMSMqApAxIyoCkDEjKgKQMSMqApAxIyoCkDEjqAf/GBDT62TtKAAAAAElFTkSuQmCC', 'base64');
  const v2 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAKAAAABaCAYAAAA/xl1SAAAABHNCSVQICAgIfAhkiAAAAAFzUkdCAK7OHOkAAAEhSURBVHic7duhEYNQFEXBkMGkPbqhArqhEXQKoApk0gHDYI5gV39xxZnn/rB9998LIu96AM8mQFICJCVAUgIkJUBSAiQ11gO4Z5qPesKpdflceucCkhIgKQGSEiApAZISICkBkhIgKQGSEiApAZISICkBkhIgKQGSGvwLpuQCkhIgKQGSEiApAZISICkBkhIgKQGSEiApAZISICkBkhIgKQGSEiApAZISICkBkhIgKQGSEiApAZISICkBkhIgKQGSEiApAZISICkBkhIgKQGSEiApAZISICkBkhIgKQGSEiApAZISICkBkhIgKQGSEiApAZISICkBkhIgKQGSEiApAZISICkBkhIgKQGSEiApAZISICkBkhIgKQGSEiApAZL6A5oOCrV9u+P3AAAAAElFTkSuQmCC', 'base64');
  const up = await (await request.post('/api/v1/media', { headers: red, multipart: { file: { name: 'e2e-maske.png', mimeType: 'image/png', buffer: v1 } } })).json();
  expect((await request.post(`/api/v1/image-archive/${up.sha256}/versions`, { headers: red, multipart: { file: { name: 'e2e-maske-neu.png', mimeType: 'image/png', buffer: v2 } } })).ok()).toBe(true);
  await request.patch(`/api/v1/image-archive/${up.sha256}`, { headers: red, data: { title: 'E2E Maske Verträge' } });

  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-redaktion');
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });
  await nav.getByRole('link', { name: 'Vorher/Nachher' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Vorher/Nachher' })).toBeVisible();
  const select = page.getByRole('combobox', { name: 'Bild', exact: true });
  await select.selectOption((await select.locator('option', { hasText: 'E2E Maske Verträge' }).first().getAttribute('value'))!);
  await expect(page.getByRole('combobox', { name: 'Nachher' })).toHaveValue(/[a-f0-9]{64}/);
  await page.getByRole('button', { name: 'Beleg anlegen' }).click();
  await expect(page.getByText('Vorher/Nachher-Beleg angelegt.')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Nachher: E2E Maske Verträge' }).first()).toBeVisible();
  await page.getByRole('slider', { name: 'Anteil Nachher: E2E Maske Verträge' }).first().fill('80');
  await expect(page.locator('figure.ba output').first()).toHaveText('80 %');
  await page.getByLabel('Anlass').first().fill('Release 2026.3');
  await page.getByLabel('Änderung').first().fill('Schaltfläche Export oben rechts');
  await page.getByLabel('Wirkung').first().fill('Verträge lassen sich direkt exportieren');
  await page.getByRole('button', { name: 'Speichern' }).first().click();
  await expect(page.getByText('Beleg gespeichert.')).toBeVisible();
  await page.getByRole('button', { name: 'Als Bild ins Archiv' }).first().click();
  await expect(page.getByText('Gegenüberstellung im Bildarchiv abgelegt.')).toBeVisible();
  await expect(page.getByText(/!\[Vorher\/Nachher: E2E Maske Verträge\]\(media:[a-f0-9]{64}\)/).first()).toBeVisible();
  expect(await axe()).toEqual([]);

  // PowerPoint im Export
  await nav.getByRole('link', { name: 'Export' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Export' })).toBeVisible();
  await page.getByLabel('Format').selectOption('pptx');
  await page.getByRole('button', { name: 'Export erstellen' }).click();
  await expect(page.getByText(/PowerPoint-Präsentation erstellt/)).toBeVisible();
  await expect(page.getByRole('button', { name: /\.pptx herunterladen/ })).toBeVisible();
});

test('[T-344] Textbausteine: wiederkehrenden Absatz übernehmen, verknüpfen, neue Fassung in Kapitel übernehmen – barrierefrei', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const red = { 'X-User-Id': 'u-redaktion' };
  const result = 'Der Auftrag erscheint danach in der Übersicht der offenen Aufträge mit dem Status Neu.';
  for (const t of ['E2E Baustein Auftrag anlegen', 'E2E Baustein Auftrag kopieren']) {
    const ch = await (await request.post('/api/v1/chapter-assistant', { headers: red, data: { title: t, purpose: `Mit dieser Anleitung ${t.endsWith('anlegen') ? 'legen' : 'kopieren'} Sie einen Auftrag.`, steps: ['Öffnen Sie **Aufträge**', 'Klicken Sie auf **Neu**'], result } })).json();
    expect(ch.versionId).toBeTruthy();
  }
  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-redaktion');
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });
  await nav.getByRole('link', { name: 'Textbausteine' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Textbausteine' })).toBeVisible();
  const cand = page.getByRole('list', { name: 'Wiederkehrende Absätze' }).getByRole('listitem').filter({ hasText: 'offenen Aufträge mit dem Status Neu' });
  await expect(cand).toContainText('in 2 Kapiteln');
  await cand.getByRole('button', { name: 'Als Textbaustein anlegen' }).click();
  await expect(page.getByText(/Textbaustein „.+“ angelegt\./)).toBeVisible();
  await page.getByRole('button', { name: 'Gleiche Absätze verknüpfen (2)' }).click();
  await expect(page.getByText('2 Kapitel verknüpft und aktualisiert.')).toBeVisible();
  const usage = page.getByRole('region', { name: 'Verwendung' });
  await expect(usage).toContainText('E2E Baustein Auftrag anlegen');
  await expect(usage.getByText('aktuell')).toHaveCount(2);
  expect(await axe()).toEqual([]);
  await page.getByLabel('Text des Bausteins (Markdown)').fill(result.replace('Status Neu', 'Status **Neu**'));
  await page.getByLabel('Änderungsnotiz').fill('Status hervorgehoben');
  await page.getByRole('button', { name: 'Neue Fassung speichern' }).click();
  await expect(page.getByText('Neue Fassung 2 gespeichert.')).toBeVisible();
  await expect(usage.getByText(/veraltet/)).toHaveCount(2);
  await page.getByRole('button', { name: 'In Kapitel aktualisieren (2)' }).click();
  await expect(page.getByText('Fassung 2 in 2 Kapitel übernommen.')).toBeVisible();
  await expect(usage.getByText('aktuell')).toHaveCount(2);
  expect(await axe()).toEqual([]);
});

test('[T-348] Ansprechperson je Markt mit Vertretung, Länderreview automatisch, „Meine Länderreviews“; Status LanguageTool – barrierefrei', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const red = { 'X-User-Id': 'u-redaktion' };
  const adm = { 'X-User-Id': 'u-admin' };
  const proj = (await (await request.get('/api/v1/projects', { headers: adm })).json()).find((p: any) => p.id === 'p_default');
  const languages = [...new Set([...(proj?.languages ?? []), 'fr'])];
  await request.patch('/api/v1/projects/p_default', { headers: adm, data: { languages } });
  const ch = await (await request.post('/api/v1/chapter-assistant', { headers: red, data: { title: 'E2E Länderreview Frankreich', purpose: 'Mit dieser Anleitung legen Sie einen Vertrag an.', steps: ['Öffnen Sie **Verträge**', 'Klicken Sie auf **Neu**'], result: 'Der Vertrag ist gespeichert.' } })).json();
  expect((await request.post(`/api/v1/chapter-versions/${ch.versionId}/submit`, { headers: red, data: {} })).ok()).toBe(true);
  expect((await request.post(`/api/v1/chapter-versions/${ch.versionId}/approve`, { headers: { 'X-User-Id': 'u-freigabe' }, data: { comment: 'ok' } })).ok()).toBe(true);
  const tr = await (await request.post('/api/v1/translations', { headers: red, data: { chapterId: ch.chapterId, language: 'fr' } })).json();

  // Administration: Ansprechperson für Frankreich mit Vertretung
  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  await page.goto('/einstellungen');
  const card = page.getByRole('group', { name: 'Ansprechperson festlegen' });
  await card.getByLabel('Markt', { exact: true }).fill('FR');
  await card.getByRole('combobox', { name: 'Ansprechperson', exact: true }).selectOption({ label: 'Fachprüfung (Demo)' });
  await card.getByRole('combobox', { name: 'Vertretung', exact: true }).selectOption({ label: 'Freigabe (Demo)' });
  await card.getByRole('button', { name: 'Ansprechperson speichern' }).click();
  await expect(page.getByText('Ansprechperson für FR gespeichert.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Ansprechpersonen je Markt' })).toContainText('Fachprüfung (Demo)');
  await expect(page.getByText(/nicht eingerichtet|verbunden|nicht erreichbar/).first()).toBeVisible();
  expect(await axe()).toEqual([]);

  // Redaktion fordert ohne Prüferin an → Ansprechperson des Marktes; die Vertretung sieht es unter „Meine Länderreviews“
  const rev = await (await request.post(`/api/v1/translations/${tr.id}/reviews`, { headers: red, data: { market: 'FR' } })).json();
  expect(rev).toMatchObject({ reviewer: 'u-fachpruefung', deputy: 'u-freigabe', assignedBy: 'market' });
  await page.getByLabel('Demo-Benutzer').selectOption('u-freigabe');
  await page.goto('/uebersetzungen');
  const mine = page.getByRole('list', { name: 'Meine Länderreviews' });
  await expect(mine).toContainText('E2E Länderreview Frankreich');
  await expect(mine).toContainText('als Vertretung für Fachprüfung (Demo)');
  expect(await axe()).toEqual([]);
});

test('[T-353] Regelsätze im Schreibstil einschalten, Vale-Stil einlesen, Fund in der Prüfung; Benachrichtigung zum Länderreview führt zur Übersetzung – barrierefrei', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const red = { 'X-User-Id': 'u-redaktion' };
  const adm = { 'X-User-Id': 'u-admin' };
  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  await page.goto('/schreibstil');
  await page.getByRole('tab', { name: 'Regeln' }).click();
  const tekom = page.getByRole('group', { name: 'Regelsatz Regelbasiertes Schreiben' });
  await tekom.getByRole('checkbox', { name: 'Regelbasiertes Schreiben' }).click();
  await expect(page.getByText('Regelsatz „Regelbasiertes Schreiben“ eingeschaltet.')).toBeVisible();
  await expect(tekom.getByRole('checkbox', { name: 'Regelbasiertes Schreiben' })).toBeChecked();
  await tekom.getByText(/Regeln \(7 von 7 aktiv\)/).click();
  await expect(tekom.getByRole('checkbox', { name: 'Eine Handlung je Schritt' })).toBeChecked();
  // Vale-Stil aus einer Regeldatei
  const vale = page.getByRole('group', { name: 'Vale-Stil einlesen' });
  await vale.getByLabel('Name des Stils').fill('E2E Haus');
  await vale.getByLabel('Sprache der Texte').selectOption('en');
  await vale.getByLabel('Regeldateien (.yml oder ZIP)').setInputFiles({ name: 'Weasel.yml', mimeType: 'application/x-yaml', buffer: Buffer.from("extends: existence\nmessage: \"'%s' is a weasel word!\"\nignorecase: true\nlevel: warning\ntokens:\n  - simply\n") });
  await vale.getByRole('button', { name: 'Vale-Stil einlesen' }).click();
  await expect(page.getByText('Vale-Stil „E2E Haus“ eingelesen: 1 Regel.')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Regelsatz E2E Haus' })).toContainText('Vale-Stil · Sprache en');
  expect(await axe()).toEqual([]);

  // Prüfung: Fund des Regelsatzes im Textfeld (Deutsch) und des Vale-Stils (Englisch)
  await page.getByRole('tab', { name: 'Textfeld' }).click();
  await page.getByRole('textbox', { name: 'Text' }).fill('1. Öffnen Sie **Verträge** und klicken Sie auf **Neu**.');
  await page.getByRole('button', { name: 'Prüfen', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Stilwert' })).toContainText('Regelsatz 1');
  await page.getByLabel('Sprache des Textes').selectOption('en');
  await page.getByRole('textbox', { name: 'Text' }).fill('Simply open the menu.');
  await page.getByRole('button', { name: 'Prüfen', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Stilwert' })).toContainText('Regelsatz 1');
  expect(await axe()).toEqual([]);
  // aufräumen: Regelsatz aus, Vale-Stil entfernen
  expect((await request.patch('/api/v1/style/rule-sets/tekom', { headers: adm, data: { enabled: false } })).ok()).toBe(true);
  expect((await request.delete(`/api/v1/style/rule-sets/${encodeURIComponent('vale:e2e-haus')}`, { headers: adm })).status()).toBe(204);

  // Länderreview: Benachrichtigung an die Prüferin, „öffnen“ führt direkt zur Übersetzung
  const proj = (await (await request.get('/api/v1/projects', { headers: adm })).json()).find((p: any) => p.id === 'p_default');
  await request.patch('/api/v1/projects/p_default', { headers: adm, data: { languages: [...new Set([...(proj?.languages ?? []), 'fr'])] } });
  const ch = await (await request.post('/api/v1/chapter-assistant', { headers: red, data: { title: 'E2E Hinweis Länderreview', purpose: 'Mit dieser Anleitung legen Sie einen Vertrag an.', steps: ['Öffnen Sie **Verträge**'], result: 'Der Vertrag ist gespeichert.' } })).json();
  expect((await request.post(`/api/v1/chapter-versions/${ch.versionId}/submit`, { headers: red, data: {} })).ok()).toBe(true);
  expect((await request.post(`/api/v1/chapter-versions/${ch.versionId}/approve`, { headers: { 'X-User-Id': 'u-freigabe' }, data: { comment: 'ok' } })).ok()).toBe(true);
  const tr = await (await request.post('/api/v1/translations', { headers: red, data: { chapterId: ch.chapterId, language: 'fr' } })).json();
  expect((await request.post(`/api/v1/translations/${tr.id}/reviews`, { headers: red, data: { reviewer: 'u-fachpruefung' } })).ok()).toBe(true);
  await page.getByLabel('Demo-Benutzer').selectOption('u-fachpruefung');
  await page.goto('/aufgaben');
  const hint = page.locator('.comment-list li').filter({ hasText: 'Länderreview für „E2E Hinweis Länderreview“' });
  await expect(hint).toContainText('ist Ihnen zugewiesen');
  expect(await axe()).toEqual([]);
  await hint.getByRole('link', { name: 'öffnen' }).click();
  await expect(page).toHaveURL(/\/uebersetzungen\?kapitel=/);
  await expect(page.getByRole('heading', { name: 'Französisch: E2E Hinweis Länderreview' })).toBeVisible();
  expect(await axe()).toEqual([]);
});

test('[T-356] Terminologie: „MO-Prüfungen“ mit UI-Begriff „MO Checks“ – im Fließtext gemeldet, im Menüpfad erlaubt – barrierefrei', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const adm = { 'X-User-Id': 'u-admin' };
  const term = await (await request.post('/api/v1/terminology', { headers: adm, data: { preferred: 'MO-Prüfungen', avoid: ['MO Checks'] } })).json();
  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  await page.goto('/terminologie');
  await page.getByRole('row', { name: /MO-Prüfungen/ }).getByRole('button', { name: 'Bearbeiten' }).click();
  await page.getByRole('checkbox', { name: /als UI-Begriff in Menüpfaden/ }).check();
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Begriff gespeichert.')).toBeVisible();
  await expect(page.getByRole('row', { name: /MO-Prüfungen/ }).getByText('UI-Begriff erlaubt')).toBeVisible();
  expect(await axe()).toEqual([]);

  await page.goto('/schreibstil');
  await page.getByRole('textbox', { name: 'Text' }).fill('Die MO Checks laufen nachts. Öffnen Sie **Vertragserstellung › MO Checks**.');
  await page.getByRole('button', { name: 'Prüfen', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Stilwert' })).toContainText('Terminologie 1');
  await page.getByRole('button', { name: /Automatisch korrigieren/ }).click();
  await expect(page.getByRole('textbox', { name: 'Text' })).toHaveValue('Die MO-Prüfungen laufen nachts. Öffnen Sie **Vertragserstellung › MO Checks**.');
  expect(await axe()).toEqual([]);
  // aufräumen
  expect((await request.patch(`/api/v1/terminology/${term.id}`, { headers: adm, data: { status: 'retired' } })).ok()).toBe(true);
});

test('[T-357] Oberfläche mit einheitlichen SVG-Icons: Navigation, Startseite und Schaltflächen ohne Emoji, Icons für Screenreader ausgeblendet, eingeklappt und dunkel – barrierefrei', async ({ page }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' });
  // jeder Eintrag hat ein SVG-Icon, das Screenreader überspringen; die Namen sind reiner Text
  const links = nav.getByRole('link');
  expect(await links.count()).toBeGreaterThan(50);
  expect(await nav.locator('a svg.nav-icon[aria-hidden="true"]').count()).toBe(await nav.locator('a').count());
  expect(emoji.test(await nav.innerText())).toBe(false);
  await expect(nav.getByRole('link', { name: 'Schreibstil', exact: true })).toBeVisible();
  // Startseite: Aufgaben-Kacheln mit Icon
  const tasks = page.getByRole('navigation', { name: 'Hauptaufgaben' });
  // wartet, bis die Startseite nach dem Benutzerwechsel neu aufgebaut ist
  await expect(tasks.locator('.task-icon svg')).toHaveCount(5);
  expect(emoji.test(await tasks.innerText())).toBe(false);
  expect(await axe()).toEqual([]);
  // eingeklappt: nur Icons, Namen bleiben als zugänglicher Name erhalten
  await page.getByRole('button', { name: 'Navigation einklappen' }).click();
  await expect(nav.getByRole('link', { name: 'Schreibstil', exact: true }).locator('svg')).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Schreibstil', exact: true }).locator('.nav-label')).toBeHidden();
  await page.getByRole('button', { name: 'Navigation ausklappen' }).click();
  // dunkle Darstellung
  await page.getByLabel('Darstellung').selectOption('dark');
  expect(await axe()).toEqual([]);
  await page.getByLabel('Darstellung').selectOption('system');
});

test('[T-358] Seiten ohne Emoji: Einlesen, Schreibstil, Optimierungen, Rückmeldungen, Leseransicht und Werkstatt zeigen Lucide-Icons – barrierefrei', async ({ page }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  // bunte Bildzeichen; einfarbige Textzeichen wie ✓ ✎ ✖ bleiben erlaubt, Rollen- und Spartenzeichen stammen aus den Stammdaten
  const emoji = /[\u{1F300}-\u{1FAFF}\u{26A0}\u{26D4}\u{2705}\u{274C}\u{2728}\u{2B50}\u{2606}\u{2605}]/u;
  await page.goto('/');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  for (const path of ['/metadaten/einlesen', '/schreibstil', '/optimierungen', '/rueckmeldungen', '/lesen', '/kapitel-assistent']) {
    await page.goto(path);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    const text = await main.innerText();
    expect(text.match(emoji), `${path}: ${text.match(emoji)?.[0]}`).toBeNull();
  }
  // Einlesen: Formate mit SVG-Icon
  await page.goto('/metadaten/einlesen');
  await expect(page.getByRole('cell', { name: 'Markdown', exact: true }).locator('svg.ico')).toBeVisible();
  expect(await axe()).toEqual([]);
});

test('[T-361] Designvorlagen: Quick Reference Guide und Handbuch-Kapitel als Muster ansehen, für den HTML-Export wählen, Felder im Firmen-Layout – barrierefrei', async ({ page, context }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async (p = page) => (await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  await page.goto('/export');
  const card = page.locator('.card', { has: page.getByRole('heading', { name: 'Designvorlagen' }) });
  await expect(card.getByRole('heading', { name: 'Quick Reference Guide' })).toBeVisible();
  await expect(card.getByRole('heading', { name: 'Handbuch-Kapitel (Fachdokumentation)' })).toBeVisible();
  await expect(card.locator('h3 svg.ico')).toHaveCount(2);
  expect(await axe()).toEqual([]);

  // Muster öffnet sich als eigene Seite mit fiktiven Inhalten
  const [qr] = await Promise.all([context.waitForEvent('page'), card.locator('.design-template', { hasText: 'Quick Reference Guide' }).getByRole('button', { name: 'Muster ansehen' }).click()]);
  await qr.waitForLoadState();
  await expect(qr.getByRole('heading', { level: 1 })).toHaveText('oneSCM – Servicevertrag anlegen und verwalten');
  await expect(qr.getByRole('heading', { name: 'Die Prozesse im Überblick' })).toBeVisible();
  await expect(qr.locator('.qr-warn').first()).toContainText('Zahlungsintervall');
  expect(await axe(qr)).toEqual([]);
  await qr.close();
  const [fd] = await Promise.all([context.waitForEvent('page'), card.locator('.design-template', { hasText: 'Handbuch-Kapitel' }).getByRole('button', { name: 'Muster ansehen' }).click()]);
  await fd.waitForLoadState();
  await expect(fd.getByRole('heading', { level: 1 })).toHaveText('Kapitel 4: Vertragsberechnung');
  await expect(fd.locator('.fd-kpi')).toHaveCount(4);
  expect(await axe(fd)).toEqual([]);
  await fd.close();

  // Für den Export wählen: Format (PDF, da der E2E-Server einen Browser hat – ADR-113), Design und Profil Quick Guide gesetzt
  await card.locator('.design-template', { hasText: 'Quick Reference Guide' }).getByRole('button', { name: 'Für den Export wählen' }).click();
  await expect(page.getByLabel('Format')).toHaveValue('pdf');
  await expect(page.getByLabel('Design')).toHaveValue('quickref');
  await expect(page.getByLabel('Ausgabe')).toHaveValue('quickguide');
  await page.getByLabel('Format').selectOption('md');
  await expect(page.getByLabel('Design')).toHaveCount(0);

  // Firmen-Layout: neue Felder für die Designvorlagen
  await page.goto('/einstellungen');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  await expect(page.getByLabel('Zusatz unter der Marke')).toBeVisible();
  await expect(page.getByLabel('Dokumentart in der Kopfzeile')).toBeVisible();
  await expect(page.getByLabel(/Wichtige Links und Ansprechpartner/)).toBeVisible();
});

test('[T-364] PDF im Design: Hinweis auf den lokalen Browser, Muster als PDF, Export als Quick Reference Guide und Handbuch-Kapitel – barrierefrei', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  await page.goto('/export');
  const card = page.locator('.card', { has: page.getByRole('heading', { name: 'Designvorlagen' }) });
  await expect(card.getByRole('note')).toContainText('PDF im Design ist eingerichtet');
  // Muster als PDF herunterladen
  const [sample] = await Promise.all([page.waitForEvent('download'), card.locator('.design-template', { hasText: 'Handbuch-Kapitel' }).getByRole('button', { name: 'Muster als PDF' }).click()]);
  expect(sample.suggestedFilename()).toBe('muster-fachdoku.pdf');
  expect(fs.readFileSync(await sample.path()).subarray(0, 5).toString()).toBe('%PDF-');

  // Export: Format PDF mit Design – braucht ein freigegebenes Kapitel (aus den vorigen Tests vorhanden)
  await page.getByLabel('Format').selectOption('pdf');
  await page.getByLabel('Design').selectOption('quickref');
  await expect(page.getByLabel('Ausgabe')).toHaveValue('quickguide');
  await page.getByRole('button', { name: 'Export erstellen' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Export erstellt' })).toContainText('Export erstellt');
  const button = page.getByRole('button', { name: /onescm-handbuch-quickref-quickguide-.*\.pdf herunterladen/ });
  await expect(button).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent('download'), button.click()]);
  expect(file.suggestedFilename()).toMatch(/^onescm-handbuch-quickref-quickguide-\d{4}-\d{2}-\d{2}\.pdf$/);
  expect(fs.readFileSync(await file.path()).subarray(0, 5).toString()).toBe('%PDF-');
  expect(await axe()).toEqual([]);
  // Handbuch-Kapitel über die API: PDF im Hochformat
  const h = { 'X-User-Id': 'u-redaktion' };
  const exp = await (await request.post('/api/v1/exports', { headers: h, data: { format: 'pdf', design: 'fachdoku', profile: 'full' } })).json();
  expect(exp.fileName).toMatch(/-fachdoku-.*\.pdf$/);
  const pdf = await (await request.get(exp.downloadUrl, { headers: h })).body();
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
});

test('[T-367] Designvorlagen anpassen: Farbe mit Kontrastprüfung, Schrift und Logo, Vorschau, speichern und zurücksetzen – barrierefrei', async ({ page }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async (p: import('@playwright/test').Page, exclude?: string) => {
    const builder = new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']);
    return (await (exclude ? builder.exclude(exclude) : builder).analyze()).violations
      .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  };
  await page.goto('/einstellungen');
  await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
  const card = page.locator('.card', { has: page.getByRole('heading', { name: 'Designvorlagen anpassen' }) });
  await card.getByLabel('Vorlage').selectOption('fachdoku');
  const preview = card.frameLocator('iframe[title^="Vorschau"]');
  await expect(preview.getByRole('heading', { level: 1 })).toHaveText('Kapitel 4: Vertragsberechnung');

  // zu helle Hauptfarbe: Hinweis, Speichern gesperrt
  const primary = card.getByLabel('Hauptfarbe als Farbwert');
  await primary.fill('#9ab0d0');
  await expect(card.getByRole('status').first()).toContainText('mind. 4,5 : 1');
  await expect(card.getByRole('button', { name: 'Anpassung speichern' })).toBeDisabled();
  // dunkle Farbe, Serifen, Logo links: Vorschau folgt
  await primary.fill('#5b2a86');
  await card.getByLabel('Schrift der Überschriften').selectOption('serif');
  await card.getByLabel('Logo').selectOption('left');
  await expect(preview.locator('h1')).toHaveCSS('color', 'rgb(91, 42, 134)');
  await expect(preview.locator('h1')).toHaveCSS('font-family', /Georgia/);
  // Die Vorschau ist ein iframe mit sandbox="" (ohne Skripte). Ab Chromium 159 kehrt axe darin nicht zurück (Etappe 118):
  // Seite ohne die Vorschau prüfen, den Inhalt der Vorschau als eigene Seite, den Titel des iframe ausdrücklich
  const frame = card.locator('iframe.theme-preview');
  await expect(frame).toHaveAttribute('title', 'Vorschau: Handbuch-Kapitel (Fachdokumentation)');
  expect(await axe(page, 'iframe.theme-preview')).toEqual([]);
  const own = await page.context().newPage();
  try {
    await own.setContent((await frame.getAttribute('srcdoc')) ?? '');
    await expect(own.locator('h1')).toHaveCSS('color', 'rgb(91, 42, 134)');
    expect(await axe(own)).toEqual([]);
  } finally {
    await own.close();
  }
  await card.getByRole('button', { name: 'Anpassung speichern' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'gespeichert' })).toBeVisible();
  await expect(card.getByLabel('Vorlage').locator('option:checked')).toHaveText('Handbuch-Kapitel (Fachdokumentation) (angepasst)');

  // wirkt im Muster
  const sample = await page.request.get('/api/v1/design-templates/fachdoku/sample', { headers: { 'X-User-Id': 'u-leser' } });
  expect(await sample.text()).toContain('--fd-navy:#5b2a86;');
  // zurücksetzen
  await card.getByRole('button', { name: 'Auf Standard zurücksetzen' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'zurückgesetzt' })).toBeVisible();
  await expect(primary).toHaveValue('#1f3a68');
  await expect(card.getByRole('button', { name: 'Auf Standard zurücksetzen' })).toHaveCount(0);
});

test('[T-370] Designvorlagen als Word: Muster als Word, Export Word im Design ohne Prüffassung – barrierefrei', async ({ page }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  await page.goto('/export');
  const card = page.locator('.card', { has: page.getByRole('heading', { name: 'Designvorlagen' }) });
  const [sample] = await Promise.all([page.waitForEvent('download'), card.locator('.design-template', { hasText: 'Quick Reference Guide' }).getByRole('button', { name: 'Muster als Word' }).click()]);
  expect(sample.suggestedFilename()).toBe('muster-quickref.docx');
  expect(fs.readFileSync(await sample.path()).subarray(0, 2).toString()).toBe('PK');

  await page.getByLabel('Format').selectOption('docx');
  await expect(page.getByLabel(/Prüffassung für Word/)).toBeVisible();
  await page.getByLabel('Design').selectOption('fachdoku');
  // Prüffassung gibt es nur im Standard-Design
  await expect(page.getByLabel(/Prüffassung für Word/)).toHaveCount(0);
  await page.getByLabel('Ausgabe').selectOption('full');
  await page.getByRole('button', { name: 'Export erstellen' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Export erstellt' })).toContainText('Export erstellt');
  await expect(page.getByText(/Word-Dokument erstellt/)).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /onescm-handbuch-fachdoku-.*\.docx herunterladen/ }).click()]);
  expect(file.suggestedFilename()).toMatch(/^onescm-handbuch-fachdoku-\d{4}-\d{2}-\d{2}\.docx$/);
  expect(fs.readFileSync(await file.path()).subarray(0, 2).toString()).toBe('PK');
  expect(await axe()).toEqual([]);
});

test('[T-373] Designvorlagen als PowerPoint: Muster als PowerPoint, Export PowerPoint im Design – barrierefrei', async ({ page }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  await page.goto('/export');
  const card = page.locator('.card', { has: page.getByRole('heading', { name: 'Designvorlagen' }) });
  const [sample] = await Promise.all([page.waitForEvent('download'), card.locator('.design-template', { hasText: 'Handbuch-Kapitel' }).getByRole('button', { name: 'Muster als PowerPoint' }).click()]);
  expect(sample.suggestedFilename()).toBe('muster-fachdoku.pptx');
  expect(fs.readFileSync(await sample.path()).subarray(0, 2).toString()).toBe('PK');

  await page.getByLabel('Format').selectOption('pptx');
  await page.getByLabel('Design').selectOption('quickref');
  await expect(page.getByLabel('Ausgabe')).toHaveValue('quickguide');
  await page.getByRole('button', { name: 'Export erstellen' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Export erstellt' })).toContainText('Export erstellt');
  await expect(page.getByText(/PowerPoint-Präsentation erstellt/)).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /onescm-handbuch-quickref-quickguide-.*\.pptx herunterladen/ }).click()]);
  expect(file.suggestedFilename()).toMatch(/^onescm-handbuch-quickref-quickguide-\d{4}-\d{2}-\d{2}\.pptx$/);
  expect(await axe()).toEqual([]);
});

test('[T-375] Lesestil Handbuch-Kapitel: in den Einstellungen wählen, Leseransicht mit Farben und Balken der Designvorlage, zurück auf Standard – barrierefrei', async ({ page }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const setStyle = async (label: string) => {
    await page.goto('/einstellungen');
    await page.getByLabel('Demo-Benutzer').selectOption('u-admin');
    await page.getByLabel('Stil für Leseransicht, Druck und Online-Hilfe').selectOption({ label });
    await page.getByRole('button', { name: 'Layout speichern' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Layout gespeichert' })).toBeVisible();
  };
  await setStyle('Handbuch-Kapitel (Farben und Schriften der Designvorlage)');
  const openChapter = async () => {
    await page.goto('/lesen');
    // erstes Kapitel aus „Inhalt“ (vorhanden auch ohne die vorigen Tests)
    const toc = page.getByRole('navigation', { name: 'Inhaltsverzeichnis' });
    await expect(toc.getByRole('heading', { name: 'Inhalt', exact: true })).toBeVisible();
    if (await toc.getByText('Noch keine freigegebenen Kapitel').isVisible()) await toc.getByLabel('Entwürfe einblenden').check();
    await toc.locator('h2:text-is("Inhalt") ~ ul a, h2:text-is("Inhalt") ~ ol a').first().click();
    await expect(page.locator('.reader-section').first()).toBeVisible();
  };
  await openChapter();
  const styled = page.locator('.reading-fachdoku').first();
  await expect(styled).toBeVisible();
  // Überschriften der Abschnitte in der Hauptfarbe mit Balken (Standard der Vorlage #1f3a68)
  await expect(styled.locator('h3').first()).toHaveCSS('color', 'rgb(31, 58, 104)');
  await expect(styled.locator('h3').first()).toHaveCSS('border-left-width', '4px');
  expect(await axe()).toEqual([]);
  await setStyle('Standard (Hausfarbe)');
  await openChapter();
  await expect(page.locator('.reader-section').first()).toBeVisible();
  await expect(page.locator('.reading-fachdoku')).toHaveCount(0);
});

test('[T-378] Barrierefreies PDF im Design: Prüfbericht nach dem Export ohne Befund, Standard-PDF mit Hinweis – barrierefrei', async ({ page }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  await page.goto('/export');
  await page.getByLabel('Format').selectOption('pdf');
  await page.getByLabel('Design').selectOption('fachdoku');
  await page.getByLabel('Ausgabe').selectOption('full');
  await page.getByRole('button', { name: 'Export erstellen' }).click();
  const report = page.getByRole('region', { name: 'Barrierefreiheit (PDF)' });
  await expect(report).toBeVisible();
  for (const label of ['Getaggtes PDF (Tagged PDF)', 'Dokumentsprache angegeben (de)', 'Lesezeichen (Gliederung)', 'Überschriften ausgezeichnet']) await expect(report).toContainText(label);
  await expect(report.locator('.ico.fail')).toHaveCount(0);
  expect(await axe()).toEqual([]);
  // Standard-PDF: nicht getaggt, Hinweis auf PDF im Design
  await page.getByLabel('Design').selectOption('standard');
  await page.getByRole('button', { name: 'Export erstellen' }).click();
  await expect(report.getByText('Getaggte, barrierefreie PDFs entstehen mit einer Designvorlage')).toBeVisible();
});

test('[T-380] Kontexthilfe im Lesestil Handbuch-Kapitel: Farben, Balken, Box mit Icon und Beschriftung, Rückmeldung mit Icons – barrierefrei', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const admin = { 'X-User-Id': 'u-admin' };
  const project = await (await request.post('/api/v1/projects', { headers: admin, data: { name: 'E2E-Hilfe-Lesestil', visibility: 'open' } })).json();
  const as = (user: string) => ({ 'X-User-Id': user, 'X-Project-Id': project.id });
  const md = '---\nroles: [all]\ndivisions: [all]\nevidence_status: source_confirmed\nhelp_context: contract.extend\n---\n# 3. Vertrag verlängern\n\n## 3.1 Zweck\n\nSie verlängern einen laufenden Vertrag.\n\n## 3.2 Schritte\n\n1. Öffnen Sie die **Vertragsverwaltung**.\n\nAchtung: Eine Verlängerung ist nur vor Vertragsende möglich.\n';
  expect((await request.post('/api/v1/imports', { headers: as('u-admin'), multipart: { file: { name: 'vertrag.md', mimeType: 'text/markdown', buffer: Buffer.from(md) } } })).status()).toBe(202);
  let ch: any;
  await expect.poll(async () => (ch = (await (await request.get('/api/v1/chapters', { headers: as('u-admin') })).json()).find((c: any) => c.title === '3. Vertrag verlängern'))).toBeTruthy();
  const v = await (await request.post(`/api/v1/chapters/${ch.id}/generate`, { headers: as('u-redaktion') })).json();
  for (const b of v.sections.flatMap((s: any) => s.blocks)) if (b.kind === 'gap') await request.delete(`/api/v1/content-blocks/${b.id}?reason=entfällt`, { headers: as('u-redaktion') });
  expect((await request.post(`/api/v1/chapter-versions/${v.id}/submit`, { headers: as('u-redaktion'), data: {} })).ok()).toBe(true);
  expect((await request.post(`/api/v1/chapter-versions/${v.id}/approve`, { headers: as('u-freigabe'), data: { comment: 'ok' } })).ok()).toBe(true);
  expect((await request.post('/api/v1/releases', { headers: as('u-freigabe'), data: { version: 'e2e-lesestil' } })).status()).toBe(201);
  expect((await request.put('/api/v1/help-settings', { headers: as('u-admin'), data: { public: true } })).ok()).toBe(true);
  expect((await request.put('/api/v1/layout', { headers: as('u-admin'), data: { readingStyle: 'fachdoku' } })).ok()).toBe(true);

  await page.goto(`/help/embed/${project.id}/contract.extend`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('3. Vertrag verlängern');
  await expect(page.locator('h2').first()).toHaveCSS('border-left-width', '4px');
  await expect(page.locator('h2').first()).toHaveCSS('color', 'rgb(31, 58, 104)');
  await expect(page.locator('.kind-warning .label')).toHaveText('Warnung');
  await expect(page.locator('.kind-warning .label svg[aria-hidden="true"]')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Ja', exact: true })).toBeVisible();
  const violations = (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  expect(violations).toEqual([]);
});

test('[T-383] Barrierefreiheit Word und PowerPoint: Prüfbericht nach dem Export im Design ohne Befund – barrierefrei', async ({ page }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  await page.goto('/export');
  await page.getByLabel('Ausgabe').selectOption('full');
  await page.getByLabel('Format').selectOption('docx');
  await page.getByLabel('Design').selectOption('fachdoku');
  await page.getByRole('button', { name: 'Export erstellen' }).click();
  const word = page.getByRole('region', { name: 'Barrierefreiheit (Word)' });
  await expect(word).toBeVisible();
  for (const label of ['Dokumentsprache angegeben (de-DE)', 'Überschriften als Formatvorlage', 'Bilder mit Alternativtext', 'Tabellen mit Kopfzeile']) await expect(word).toContainText(label);
  await expect(word.locator('.ico.fail')).toHaveCount(0);
  expect(await axe()).toEqual([]);
  await page.getByLabel('Format').selectOption('pptx');
  await page.getByLabel('Design').selectOption('quickref');
  await page.getByRole('button', { name: 'Export erstellen' }).click();
  const slides = page.getByRole('region', { name: 'Barrierefreiheit (PowerPoint)' });
  await expect(slides).toContainText('Jede Folie mit Titel');
  await expect(slides.locator('.ico.fail')).toHaveCount(0);
});

test('[T-386] Barrierefreiheit HTML: Prüfbericht nach dem HTML-Export im Standard und im Design ohne Befund – barrierefrei', async ({ page }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  await page.goto('/export');
  await page.getByLabel('Ausgabe').selectOption('full');
  await page.getByLabel('Format').selectOption('html');
  await page.getByLabel('Design').selectOption('quickref');
  await page.getByRole('button', { name: 'Export erstellen' }).click();
  const report = page.getByRole('region', { name: 'Barrierefreiheit (HTML)' });
  for (const label of ['Sprache der Seite angegeben (de)', 'Hauptbereich ausgezeichnet', 'Überschriften ohne übersprungene Ebene', 'Links mit erkennbarem Namen']) await expect(report).toContainText(label);
  await expect(report.locator('.ico.fail')).toHaveCount(0);
  expect(await axe()).toEqual([]);
  await page.getByLabel('Design').selectOption('standard');
  await page.getByRole('button', { name: 'Export erstellen' }).click();
  await expect(report).toContainText('Hauptbereich ausgezeichnet');
  await expect(report.locator('.ico.fail')).toHaveCount(0);
});

test('[T-388] Rollen, Sparten und Label-Gruppen mit Lucide-Icons statt Emoji: Export-Filter, Quellen, Übersicht oneSCM_Metadaten – barrierefrei', async ({ page }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  await page.goto('/export');
  for (const legend of ['Rollen', 'Sparten']) {
    const group = page.locator('fieldset', { has: page.locator('legend', { hasText: legend }) }).first();
    await expect(group.locator('.badge svg.ico[aria-hidden="true"]').first()).toBeVisible();
    expect(await group.locator('.badge').count()).toBe(await group.locator('.badge svg.ico').count());
    expect(emoji.test(await group.innerText())).toBe(false);
  }
  expect(await axe()).toEqual([]);
  await page.goto('/metadaten');
  const groups = page.locator('table', { has: page.getByRole('cell', { name: 'Sparte', exact: true }) });
  await expect(groups.getByRole('cell', { name: 'Sparte', exact: true }).locator('svg.ico')).toBeVisible();
  expect(emoji.test(await groups.innerText())).toBe(false);
  expect(await axe()).toEqual([]);
});

test('[T-390] Feinschliff nach Sichtprüfung: Quick Reference Guide zweispaltig am Bildschirm, Kennzahlen bündig, Box „Wichtig“, Schweregrade auf Deutsch – barrierefrei', async ({ page }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  await page.setViewportSize({ width: 1440, height: 900 });
  // Quick Reference Guide: Karten stehen in beiden Spalten
  await page.goto('/api/v1/design-templates/quickref/sample');
  const cols = page.locator('.qr-cols');
  const box = (await cols.boundingBox())!;
  const lefts = await page.locator('.qr-cols > *').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().left));
  expect(lefts.some((x) => x > box.x + box.width / 2)).toBe(true);
  expect(lefts.some((x) => x < box.x + box.width / 2)).toBe(true);
  // Handbuch-Kapitel: Kennzahlen bündig mit dem Titel, Box „Wichtig“ ohne doppeltes Signalwort
  await page.goto('/api/v1/design-templates/fachdoku/sample');
  const h1 = (await page.locator('h1').first().boundingBox())!;
  const kpis = (await page.locator('.fd-kpis').boundingBox())!;
  expect(Math.abs(kpis.x - h1.x)).toBeLessThan(2);
  const tip = page.locator('.fd-box.tip').first();
  await expect(tip.locator('.t')).toHaveText('Wichtig');
  await expect(tip).not.toContainText('Wichtig:');
  expect(await axe()).toEqual([]);
  // Einstellungen: Schweregrade auf Deutsch, Regelname im zugänglichen Namen
  await page.goto('/einstellungen');
  const sel = page.getByLabel('Schweregrad Negation (erlaubt vs. nicht erlaubt)');
  await expect(sel).toBeVisible();
  await expect(sel.locator('option')).toHaveText(['Blocker', 'Hoch', 'Mittel', 'Niedrig']);
  await expect(sel).toHaveValue('blocker');
  expect(await axe()).toEqual([]);
});

/** alle Seiten ohne Pfadparameter (wie in App.tsx) – für die Seitenprüfungen T-391 und T-392 */
const ALL_PAGES = ['/', '/agenten', '/agenten/goal', '/analytik', '/anleitungs-check', '/assistent', '/aufgaben', '/backlog', '/benutzer', '/bildarchiv', '/bilder', '/regelwerk', '/vormerkungen',
  '/cluster', '/dashboard', '/dopplungen', '/draft-manual', '/einstellungen', '/evidenz', '/export', '/fehlerliste', '/freigabe', '/generator', '/integrationen',
  '/intern', '/kapitel-assistent', '/kapitelbewertung', '/kapitelsteuerung', '/kontexthilfe', '/lesen', '/lesen/druck', '/lesen/faq', '/lesen/lesezeichen',
  '/metadaten', '/metadaten/befragung', '/metadaten/chunks', '/metadaten/dubletten', '/metadaten/einlesen', '/metadaten/fragen', '/metadaten/inhalte',
  '/metadaten/kapitel-quellen', '/metadaten/qualitaet', '/metadaten/rueckfragen', '/metadaten/triage', '/metadaten/ueberschriften', '/metadaten/wissensnotizen',
  '/metadaten/zugriffsmatrix', '/metadaten/zuordnung', '/optimierungen', '/pipeline', '/projekte', '/pruefprofile', '/quellen', '/quellenaenderungen',
  '/release-abgleich', '/releaseletter', '/rollen', '/rueckmeldungen', '/schreibstil', '/sparten', '/stammdaten', '/stammdaten/abkuerzungen',
  '/stammdaten/bildverzeichnis', '/stammdaten/faq', '/stammdaten/glossar', '/stammdaten/inhaltsverzeichnis', '/stammdaten/planung', '/suche', '/terminologie',
  '/textbausteine', '/textvarianten', '/ueberarbeitung', '/uebersetzungen', '/uebersetzungen/glossar', '/uebersetzungen/speicher', '/veroeffentlichung',
  '/vorher-nachher', '/werkstatt', '/widersprueche'];

test('[T-391] Alle Seiten auf Deutsch ohne rohe Status-Codes, farbige Emoji, „undefined“/„NaN“ und ohne Konsolenfehler', async ({ page }) => {
  test.setTimeout(240_000);
  // Traceability zeigt API-Pfade, die Labelverwaltung Codes – beides gewollt
  const routes = ALL_PAGES;
  // farbige Emoji (einfarbige Zeichen wie ✓ und Pfeile sind erlaubt, ADR-111)
  const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}]/u;
  const raw = /\b(draft|in_review|approved|rejected|pending|superseded|source_confirmed|manually_confirmed|unconfirmed|manually_edited|ai_rewritten|needs_regeneration|completed_with_errors|undefined|NaN)\b|\[object Object\]/;
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${page.url()}: ${m.text().slice(0, 160)}`); });
  page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message.slice(0, 160)}`));
  const findings: string[] = [];
  for (const r of routes) {
    await page.goto(r);
    await page.waitForLoadState('networkidle');
    const text = await page.locator('main').innerText();
    const e = emoji.exec(text);
    const c = raw.exec(text);
    if (e) findings.push(`${r}: Emoji ${e[0]}`);
    if (c) findings.push(`${r}: „${text.slice(Math.max(0, c.index - 30), c.index + c[0].length + 10).replace(/\s+/g, ' ')}“`);
  }
  // Seitenleiste (auf allen Seiten gleich): auch ohne Berechtigungs-Codes wie „read, edit“
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const side = await page.locator('.sidebar').innerText();
  for (const m of [emoji.exec(side), raw.exec(side), /\b(read|edit|decide|approve|admin)\b/.exec(side)]) {
    if (m) findings.push(`Seitenleiste: „${side.slice(Math.max(0, m.index - 30), m.index + m[0].length + 10).replace(/\s+/g, ' ')}“`);
  }
  expect(findings).toEqual([]);
  expect(errors).toEqual([]);
});

test('[T-392] Barrierefreiheit aller Seiten: axe (WCAG 2.2 AA) ohne Befund auf allen Seiten ohne Pfadparameter', async ({ page }) => {
  test.setTimeout(360_000);
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const findings: string[] = [];
  for (const r of ALL_PAGES) {
    await page.goto(r);
    await page.waitForLoadState('networkidle');
    const v = (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations;
    for (const x of v) findings.push(`${r}: ${x.id} (${x.impact}) ${x.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
  }
  expect(findings).toEqual([]);
});

test('[T-393] Barrierefreiheit aller Seiten im dunklen Modus: axe (WCAG 2.2 AA, u. a. Kontrast) ohne Befund', async ({ page }) => {
  test.setTimeout(360_000);
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  // Darstellung „System“ folgt dem Betriebssystem (ADR-035) – hier dunkel
  await page.emulateMedia({ colorScheme: 'dark' });
  const findings: string[] = [];
  for (const r of ALL_PAGES) {
    await page.goto(r);
    await page.waitForLoadState('networkidle');
    const v = (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations;
    for (const x of v) findings.push(`${r}: ${x.id} (${x.impact}) ${x.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
  }
  expect(findings).toEqual([]);
});

test('[T-394] Alle Seiten in Smartphone-Breite (390 px): kein waagerechtes Scrollen der Seite (WCAG 1.4.10), nichts Großes klebt und verdeckt den Inhalt, axe ohne Befund', async ({ page }) => {
  test.setTimeout(360_000);
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  await page.setViewportSize({ width: 390, height: 844 });
  const findings: string[] = [];
  for (const r of ALL_PAGES) {
    await page.goto(r);
    await page.waitForLoadState('networkidle');
    // breite Tabellen dürfen in ihrem eigenen Bereich scrollen, die Seite selbst nicht
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (overflow > 1) findings.push(`${r}: Seite ${overflow} px zu breit`);
    // einspaltig darf nichts Großes am oberen Rand kleben – es verdeckte sonst beim Scrollen den Inhalt (z. B. Suche der Leseransicht)
    const sticky = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('body *')]
      .filter((el) => getComputedStyle(el).position === 'sticky' && el.getBoundingClientRect().height > window.innerHeight * 0.25)
      .map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}`));
    for (const x of sticky) findings.push(`${r}: ${x} klebt beim Scrollen und verdeckt den Inhalt`);
    const v = (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations;
    for (const x of v) findings.push(`${r}: ${x.id} (${x.impact}) ${x.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
  }
  expect(findings).toEqual([]);
});

test('[T-395] Tastaturbedienung aller Seiten: Sprunglink zuerst, sichtbarer und nicht verdeckter Fokus, kein Kreisen (WCAG 2.1.2, 2.4.1, 2.4.7, 2.4.11)', async ({ page }) => {
  test.setTimeout(480_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  const findings: string[] = [];
  const probe = () => page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return null;
    const name = `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).join('.') : ''}`
      + `${el.getAttribute('aria-label') ? `[${el.getAttribute('aria-label')}]` : ''} „${(el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30)}“`;
    const cs = getComputedStyle(el);
    const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== 'none';
    // verdeckt, wenn an Mitte und beiden Ecken ein fremdes Element liegt (z. B. eine fixierte Spalte) oder das Element außerhalb liegt
    const rc = el.getBoundingClientRect();
    const labels = (el as HTMLInputElement).labels ? [...(el as HTMLInputElement).labels!] : [];
    const obscured = rc.width === 0 || rc.height === 0 || [[rc.left + rc.width / 2, rc.top + rc.height / 2], [rc.left + 2, rc.top + 2], [rc.right - 2, rc.bottom - 2]]
      .every(([x, y]) => {
        if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return true;
        const hit = document.elementFromPoint(x, y);
        return !!hit && !el.contains(hit) && !hit.contains(el) && !labels.some((l) => l.contains(hit));
      });
    const key = el.dataset.t395 || (el.dataset.t395 = String(Math.random()));
    return { name, key, ring, obscured, inMain: !!el.closest('main') };
  });
  const check = (r: string, f: { name: string; ring: boolean; obscured: boolean }) => {
    if (!f.ring) findings.push(`${r}: kein sichtbarer Fokus ${f.name}`);
    if (f.obscured) findings.push(`${r}: Fokus verdeckt ${f.name}`);
  };
  // Kopf und Menü einmal vollständig (auf allen Seiten gleich)
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  for (let i = 0; i < 120; i++) {
    await page.keyboard.press('Tab');
    const f = await probe();
    if (!f || f.inMain) break;
    check('Kopf/Menü', f);
  }
  // je Seite: Sprunglink als erster Tabstopp, dann der Inhaltsbereich (bis zu 80 Tabstopps)
  for (const r of ALL_PAGES) {
    await page.goto(r);
    await page.waitForLoadState('networkidle');
    await page.keyboard.press('Tab');
    const first = await probe();
    if (!first?.name.startsWith('a.skip-link')) findings.push(`${r}: erster Tabstopp ${first?.name ?? 'keiner'}`);
    await page.keyboard.press('Enter');
    const seen = new Set<string>();
    let prev = '';
    let same = 0;
    for (let i = 0; i < 80; i++) {
      await page.keyboard.press('Tab');
      const f = await probe();
      if (!f || !f.inMain) break;
      // Datumsfelder: Tag, Monat und Jahr sind eigene Tabstopps im selben Element
      if (f.key === prev) {
        if (++same > 5) { findings.push(`${r}: Fokus hängt bei ${f.name}`); break; }
        continue;
      }
      same = 0;
      prev = f.key;
      if (seen.has(f.key)) { findings.push(`${r}: Fokus kreist bei ${f.name}`); break; }
      seen.add(f.key);
      check(r, f);
    }
  }
  expect(findings).toEqual([]);
  // Weiterleitung nach einem Klick (/werkstatt → erstes Kapitel): Fokus auf der Seitenüberschrift (WCAG 2.4.3)
  await page.goto('/quellen');
  await page.waitForLoadState('networkidle');
  await page.locator('.sidebar').getByRole('link', { name: 'Kapitelwerkstatt', exact: true }).click();
  await expect(page).toHaveURL(/\/werkstatt\/.+/);
  await expect(page.locator('main h1')).toBeFocused();
});

test('[T-396] Vergrößerung und Textabstände: alle Seiten bei 320 px (400 % Zoom) ohne waagerechtes Scrollen, mit vergrößerten Textabständen kein abgeschnittener Text (WCAG 1.4.10, 1.4.12)', async ({ page }) => {
  test.setTimeout(360_000);
  // Textabstände nach WCAG 1.4.12: Zeilenhöhe 1,5, Absatzabstand 2-fach, Buchstaben 0,12 em, Wörter 0,16 em
  const spacing = '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }';
  const findings: string[] = [];
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const r of ALL_PAGES) {
      await page.goto(r);
      await page.waitForLoadState('networkidle');
      await page.addStyleTag({ content: spacing });
      const found = await page.evaluate(() => {
        const f: string[] = [];
        const over = document.documentElement.scrollWidth - document.documentElement.clientWidth;
        if (over > 1) f.push(`Seite ${over} px zu breit`);
        const name = (e: Element) => `${e.tagName.toLowerCase()}${typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).join('.') : ''} „${(e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30)}“`;
        // abgeschnitten: ein Element mit verstecktem Überlauf, dessen Text nicht hineinpasst
        for (const el of document.querySelectorAll<HTMLElement>('body *')) {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden' || el.closest('.sr-only, [aria-hidden="true"], svg, select')) continue;
          const clipX = cs.overflowX === 'hidden' || cs.overflowX === 'clip';
          const clipY = cs.overflowY === 'hidden' || cs.overflowY === 'clip';
          if ((!clipX && !clipY) || !(el.textContent || '').trim()) continue;
          if (clipX && el.scrollWidth > el.clientWidth + 2 && !(cs.textOverflow === 'ellipsis' && el.title)) f.push(`abgeschnitten ${name(el)}`);
          if (clipY && el.scrollHeight > el.clientHeight + 2) f.push(`abgeschnitten ${name(el)}`);
        }
        return f;
      });
      for (const x of found) findings.push(`${width} px ${r}: ${x}`);
    }
  }
  expect(findings).toEqual([]);
});

test('[T-397] Hinweise ohne Ortsangaben: kein „Wählen Sie links …“ in den Oberflächentexten aller Sprachen, Leseransicht auf dem Smartphone verweist auf „Inhalt“ (WCAG 1.3.3)', async ({ page }) => {
  const { readdirSync, readFileSync, statSync } = await import('node:fs');
  const { join } = await import('node:path');
  const root = join(__dirname, '..', '..', 'apps', 'web', 'src');
  const files: string[] = [];
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(f)) files.push(p); } };
  walk(root);
  // Ortsangaben, die nur in einem Layout stimmen (auf dem Smartphone steht die Liste oben, nicht links)
  const where = /Wählen Sie (links|rechts)|\b(links|rechts) ein(en|e)? (Kapitel|Bild|Eintrag|Absatz)|in der Mitte auswählen|on the (left|right)\b|à (gauche|droite)\b|a la (izquierda|derecha)|a (sinistra|destra)\b|\blinks een\b|po (lewej|prawej)|\b(vlevo|vpravo)\b|à (esquerda|direita)/;
  const findings: string[] = [];
  for (const f of files) {
    readFileSync(f, 'utf8').split('\n').forEach((line, n) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
      const m = where.exec(line);
      if (m) findings.push(`${f.slice(root.length + 1)}:${n + 1}: „${m[0]}“`);
    });
  }
  expect(findings).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/lesen');
  await expect(page.getByText('Wählen Sie unter „Inhalt“ ein Kapitel.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Inhalt', exact: true })).toBeVisible();
});

test('[T-398] Kontrast von Eingabefeldern und Fokusrahmen: mindestens 3:1 auf allen Seiten, hell und dunkel (WCAG 1.4.11)', async ({ page }) => {
  test.setTimeout(480_000);
  // Hilfsfunktionen im Browser: Farben lesen, mischen, Kontrast nach WCAG; Hintergrund = erste deckende Fläche nach oben
  const helpers = `
    const parse = (c) => { const m = c && c.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const v = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return { r: v[0], g: v[1], b: v[2], a: v[3] ?? 1 }; };
    const lum = ({ r, g, b }) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
    const blend = (t, u) => ({ r: t.r * t.a + u.r * (1 - t.a), g: t.g * t.a + u.g * (1 - t.a), b: t.b * t.a + u.b * (1 - t.a), a: 1 });
    const bgOf = (el) => { const st = []; for (let a = el; a; a = a.parentElement) { const c = parse(getComputedStyle(a).backgroundColor); if (c && c.a > 0) { st.push(c); if (c.a >= 1) break; } } let res = { r: 255, g: 255, b: 255, a: 1 }; for (let i = st.length - 1; i >= 0; i--) res = blend(st[i], res); return res; };
    const name = (e) => e.tagName.toLowerCase() + (e.type ? '[' + e.type + ']' : '') + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\\s+/).slice(0, 3).join('.') : '');`;
  // Eingabefelder brauchen einen erkennbaren Rand (Rahmen oder Fläche); Schaltflächen erkennt man an ihrer Beschriftung
  const fieldCheck = `(() => {${helpers}
    const f = [];
    for (const el of document.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]):not([type=file]), select, textarea')) {
      const rc = el.getBoundingClientRect(); if (!rc.width || !rc.height) continue;
      const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || el.disabled || el.closest('.sr-only')) continue;
      const outside = bgOf(el.parentElement), own = bgOf(el);
      const bc = parse(cs.borderTopColor), bw = parseFloat(cs.borderTopWidth);
      const border = bw > 0 && bc && cs.borderTopStyle !== 'none' ? Math.min(ratio(blend(bc, outside), outside), ratio(blend(bc, own), own)) : 0;
      const best = Math.max(border, ratio(own, outside));
      if (best < 3) f.push(name(el) + ' Feldrahmen ' + best.toFixed(2));
    }
    return f;
  })()`;
  const focusCheck = `(() => {${helpers}
    const el = document.activeElement; if (!el || el === document.body) return null;
    const cs = getComputedStyle(el);
    if (cs.outlineStyle === 'none' || !parseFloat(cs.outlineWidth)) return null; // Fokus ohne Rahmen prüft T-395
    const behind = (parseFloat(cs.outlineOffset) || 0) < 0 ? bgOf(el) : bgOf(el.parentElement);
    const rr = ratio(blend(parse(cs.outlineColor), behind), behind);
    return rr < 3 ? name(el) + ' Fokusrahmen ' + rr.toFixed(2) : null;
  })()`;
  const findings = new Set<string>();
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const r of ALL_PAGES) {
      await page.goto(r);
      await page.waitForLoadState('networkidle');
      for (const x of (await page.evaluate(fieldCheck)) as string[]) findings.add(`${scheme} ${r}: ${x}`);
      // Sprunglink, Kopf und Menü (Seitenleiste) bzw. Inhaltsbereich: je bis zu 20 Tabstopps
      await page.keyboard.press('Tab');
      for (let i = 0; i < 21; i++) {
        const x = (await page.evaluate(focusCheck)) as string | null;
        if (x) findings.add(`${scheme} ${r}: ${x}`);
        if (i === 0 && r !== '/') await page.keyboard.press('Enter');
        await page.keyboard.press('Tab');
      }
    }
  }
  expect([...findings]).toEqual([]);
});

test('[T-400] Statusmeldungen für Screenreader: Live-Regionen von Anfang an vorhanden, jede Meldung neu angesagt, Fehler als Alarm (WCAG 4.1.3)', async ({ page }) => {
  await page.goto('/einstellungen');
  const status = page.locator('[data-live="status"]');
  const alarm = page.locator('[data-live="alert"]');
  // vor der ersten Meldung: beide Regionen vorhanden und leer (sonst sagen viele Screenreader die erste Meldung nicht an)
  await expect(status).toHaveAttribute('role', 'status');
  await expect(status).toHaveAttribute('aria-live', 'polite');
  await expect(alarm).toHaveAttribute('role', 'alert');
  await expect(status).toHaveText('');
  await expect(alarm).toHaveText('');
  await page.evaluate(() => {
    (window as any).__liveAdds = 0;
    new MutationObserver((m) => { (window as any).__liveAdds += m.reduce((n, r) => n + r.addedNodes.length, 0); })
      .observe(document.querySelector('[data-live="status"]')!, { childList: true, subtree: true });
  });
  const save = page.getByRole('button', { name: 'Speichern', exact: true });
  await save.click();
  await expect(status).toHaveText('Einstellungen gespeichert.');
  await expect.poll(() => page.evaluate(() => (window as any).__liveAdds)).toBe(1);
  // dieselbe Meldung noch einmal: neuer Knoten, also erneute Ansage
  await save.click();
  await expect.poll(() => page.evaluate(() => (window as any).__liveAdds)).toBe(2);
  await expect(status).toHaveText('Einstellungen gespeichert.');
  // Fehler: im Alarm-Bereich, nicht als höfliche Statusmeldung
  await page.route('**/api/v1/settings', (route) => (route.request().method() === 'PUT'
    ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'E2E', message: 'E2E-Testfehler beim Speichern' }) })
    : route.continue()));
  await save.click();
  await expect(alarm).not.toHaveText('');
  await expect(status).toHaveText('');
  await page.unroute('**/api/v1/settings');
});

test('[T-401] Seitentitel: jede Seite mit eigenem Titel, Detailseiten nennen das geöffnete Kapitel bzw. die Gliederung (WCAG 2.4.2)', async ({ page, request }) => {
  test.setTimeout(240_000);
  const app = ' – oneSCM Handbook Studio';
  const byTitle = new Map<string, string[]>();
  const findings: string[] = [];
  for (const r of ALL_PAGES) {
    await page.goto(r);
    await page.waitForLoadState('networkidle');
    const title = await page.title();
    if (!title.endsWith(app) || title === app.slice(3)) findings.push(`${r}: Titel „${title}“`);
    byTitle.set(title, [...(byTitle.get(title) ?? []), r]);
  }
  // gleicher Titel nur, wenn eine Adresse auf die andere weiterleitet (/stammdaten → Inhaltsverzeichnis)
  for (const [title, routes] of byTitle) if (routes.length > 1 && routes.join() !== '/stammdaten,/stammdaten/inhaltsverzeichnis') findings.push(`gleicher Titel „${title}“: ${routes.join(', ')}`);
  expect(findings).toEqual([]);
  // Detailseiten: geöffnetes Objekt – Seite – App
  const h = { 'X-User-Id': 'u-admin' };
  const ch = (await (await request.get('/api/v1/chapters', { headers: h })).json()).find((c: any) => c.versions?.length);
  await page.goto(`/werkstatt/${ch.id}`);
  await expect(page).toHaveTitle(`${ch.title} – Kapitelwerkstatt${app}`);
  await page.goto(`/evidenz/${ch.versions[0].id}`);
  await expect(page).toHaveTitle(`${ch.title} – Evidenz${app}`);
  const outline = (await (await request.get('/api/v1/outlines', { headers: h })).json()).items[0]
    ?? (await (await request.post('/api/v1/outlines', { headers: h, data: { name: 'E2E Titel-Gliederung', nodes: [{ title: 'Einführung' }] } })).json());
  await page.goto(`/stammdaten/inhaltsverzeichnis/${outline.id}`);
  await expect(page).toHaveTitle(`${outline.name} – Inhaltsverzeichnis${app}`);
});

test('[T-402] Sichtbare Beschriftung im zugänglichen Namen: Schaltflächen, Links und Felder mit eigenem Namen enthalten ihren sichtbaren Text (WCAG 2.5.3)', async ({ page }) => {
  test.setTimeout(240_000);
  const findings: string[] = [];
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    for (const r of ALL_PAGES) {
      await page.goto(r);
      await page.waitForLoadState('networkidle');
      // Nur Elemente mit aria-label oder aria-labelledby: Ohne sie ergibt sich der Name aus dem sichtbaren Text.
      // Werte von Schiebereglern (<output>) gehören nicht zur Beschriftung; Zahlen und Zeichen allein zählen nicht.
      const found = await page.evaluate(() => {
        const norm = (s: string | null) => (s ?? '').toLowerCase().replace(/­/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
        const hidden = (el: Element | null) => {
          for (let a = el; a; a = a.parentElement) {
            const cs = getComputedStyle(a);
            if (cs.display === 'none' || cs.visibility === 'hidden' || a.classList.contains('sr-only')) return true;
          }
          return false;
        };
        const visText = (el: Element) => {
          let t = '';
          const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          for (let n = w.nextNode(); n; n = w.nextNode()) if (!hidden(n.parentElement) && !n.parentElement?.closest('output, input, select, textarea')) t += ' ' + n.textContent;
          return t;
        };
        const nameOf = (el: Element) => {
          const ids = el.getAttribute('aria-labelledby');
          return ids ? ids.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ') : el.getAttribute('aria-label');
        };
        const out: string[] = [];
        const sel = 'a[href], button, summary, [role=button], [role=link], [role=tab], [role=menuitem], [role=checkbox], [role=radio], [role=switch], [role=option], input, select, textarea';
        for (const el of document.querySelectorAll(sel)) {
          if (!el.hasAttribute('aria-label') && !el.hasAttribute('aria-labelledby')) continue;
          const rc = el.getBoundingClientRect();
          if (!rc.width || !rc.height || hidden(el)) continue;
          const vis = /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)
            ? [...((el as HTMLInputElement).labels ?? [])].map(visText).join(' ')
            : visText(el);
          const v = norm(vis);
          if (v.replace(/[0-9 ]/g, '').length < 2) continue;
          if (!norm(nameOf(el)).includes(v)) out.push(`${el.tagName.toLowerCase()} sichtbar „${vis.trim().replace(/\s+/g, ' ').slice(0, 60)}“, Name „${(nameOf(el) ?? '').trim().slice(0, 80)}“`);
        }
        return out;
      });
      for (const f of found) findings.push(`${r} (${width} px): ${f}`);
    }
  }
  expect([...new Set(findings)]).toEqual([]);
  // Schieberegler: fester Name ohne den Wert, Wert mit Einheit über aria-valuetext
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/einstellungen');
  const slider = page.getByRole('slider', { name: 'Clusterschwelle', exact: true });
  await expect(slider).toHaveAttribute('aria-valuetext', /^\d+ %$/);
});

test('[T-403] Dialoge und Erklärungen per Tastatur: Fokus im Dialog, Tippen ohne Fokusverlust, Esc schließt, Fokus zurück; Glossar-Erklärung erreichbar und mit Esc schließbar (WCAG 2.1.2, 2.4.3, 1.4.13)', async ({ page, request }) => {
  test.setTimeout(120_000);
  const dialogs: [string, string][] = [
    ['/agenten', 'Neue Aufgabe'],
    ['/integrationen', 'Webhook anlegen'],
    ['/quellen', 'Verbindung anlegen'],
    ['/pipeline', 'Neuer Eintrag'],
  ];
  const inDialog = () => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'));
  for (const [route, opener] of dialogs) {
    await page.goto(route);
    const btn = page.getByRole('button', { name: opener, exact: true }).first();
    await btn.focus();
    await page.keyboard.press('Enter');
    const dlg = page.getByRole('dialog');
    await expect(dlg, route).toBeVisible();
    // Fokus im Dialog, auf dem ersten Eingabefeld
    expect(await page.evaluate(() => /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '') && !!document.activeElement?.closest('[role="dialog"]')), route).toBe(true);
    // Tippen Zeichen für Zeichen: Der Fokus bleibt im Feld, kein Zeichen geht verloren
    const field = dlg.locator('input[type="text"], input:not([type]), input[type="url"], textarea').first();
    await field.focus();
    await page.keyboard.type('Tastatur-Test', { delay: 20 });
    await expect(field, route).toBeFocused();
    await expect(field, route).toHaveValue(/Tastatur-Test$/);
    // Tab und Umschalt+Tab bleiben im Dialog
    for (let i = 0; i < 25; i++) { await page.keyboard.press('Tab'); expect(await inDialog(), `${route}: Tab ${i + 1}`).toBe(true); }
    for (let i = 0; i < 8; i++) { await page.keyboard.press('Shift+Tab'); expect(await inDialog(), `${route}: Umschalt+Tab ${i + 1}`).toBe(true); }
    // Esc schließt, der Fokus kehrt zum Auslöser zurück
    await page.keyboard.press('Escape');
    await expect(dlg).toHaveCount(0);
    await expect(btn, route).toBeFocused();
  }

  // Glossar: Erklärung per Maus erreichbar (WCAG 1.4.13 „hoverable“) und mit Esc schließbar, auch ohne Fokus auf dem Begriff
  const chapters = await (await request.get('/api/v1/chapters', { headers: { 'X-User-Id': 'u-admin' } })).json();
  const ch = chapters.find((c: any) => c.title === 'E2E Lieferschein');
  test.skip(!ch, 'Kapitel aus T-232 fehlt (Test einzeln gestartet)');
  await page.goto(`/lesen/${ch.id}`);
  const term = page.locator('article').getByRole('button', { name: 'DMS', exact: true }).first();
  await term.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await term.hover();
  const tip = page.getByRole('tooltip');
  await expect(tip).toHaveText('DMS = Dealer-Management-System');
  // Maus vom Begriff über den Abstand auf die Erklärung: Sie bleibt offen
  const tb = (await term.boundingBox())!, pb = (await tip.boundingBox())!;
  for (let y = tb.y + tb.height / 2; y <= pb.y + 8; y += 2) await page.mouse.move(tb.x + 4, y);
  await expect(tip).toBeVisible();
  await expect(term).not.toBeFocused();
  await page.keyboard.press('Escape');
  await expect(tip).toHaveCount(0);
});

test('[T-404] Screenshot-Editor ohne Ziehen: Rahmen, Pfeil, Unkenntlich, Lupe, Zuschneiden und Verschieben mit zwei Klicks; Esc bricht ab (WCAG 2.5.7)', async ({ page }) => {
  await page.goto('/bilder');
  await page.getByRole('tab', { name: 'Screenshot markieren' }).click();
  await page.getByTestId('screenshot-input').setInputFiles({ name: 'klicks.png', mimeType: 'image/png', buffer: png(400, 200, [240, 240, 240]) });
  const canvas = page.getByTestId('screenshot-canvas');
  await expect(canvas).toBeVisible();
  const hint = page.getByTestId('two-click-hint');
  // nur Klicks an zwei Stellen, ohne Bewegung bei gedrückter Taste
  const twoClicks = async (x1: number, y1: number, x2: number, y2: number) => {
    await canvas.click({ position: { x: x1, y: y1 } });
    await expect(hint).toHaveText('Anfangspunkt gesetzt – klicken Sie jetzt auf den Endpunkt. Esc bricht ab.');
    await canvas.click({ position: { x: x2, y: y2 } });
    await expect(hint).toHaveText('');
  };
  await page.getByRole('button', { name: '▭ Rahmen ziehen' }).click();
  await twoClicks(20, 20, 120, 80);
  await page.getByRole('button', { name: 'Pfeil ziehen' }).click();
  await twoClicks(150, 20, 250, 80);
  // Esc verwirft den Anfangspunkt: der nächste Klick beginnt neu
  await canvas.click({ position: { x: 300, y: 30 } });
  await page.keyboard.press('Escape');
  await expect(hint).toHaveText('');
  await canvas.click({ position: { x: 320, y: 60 } });
  await expect(hint).not.toHaveText('');
  await page.keyboard.press('Escape');
  // zweiter Druck mit leichter Mausbewegung: bleibt der Endpunkt zum gesetzten Anfangspunkt
  await page.getByRole('button', { name: '▭ Rahmen ziehen' }).click();
  await canvas.click({ position: { x: 300, y: 120 } });
  const cb = (await canvas.boundingBox())!;
  await page.mouse.move(cb.x + 380, cb.y + 180);
  await page.mouse.down();
  await page.mouse.move(cb.x + 386, cb.y + 186, { steps: 3 });
  await page.mouse.up();
  await expect(hint).toHaveText('');
  await expect(canvas).toHaveAttribute('aria-label', 'Screenshot mit 0 Nummern und 2 Rahmen, 1 Pfeilen');
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await page.getByRole('button', { name: '▦ Unkenntlich machen' }).click();
  await twoClicks(20, 110, 100, 160);
  await page.getByRole('button', { name: 'Lupe' }).click();
  await twoClicks(130, 120, 160, 140);
  await expect(canvas).toHaveAttribute('aria-label', 'Screenshot mit 0 Nummern und 1 Rahmen, 1 Pfeilen, 1 unkenntlichen Bereichen, 1 Lupen');
  // Verschieben: Nummer anklicken, dann die neue Stelle
  await page.getByRole('button', { name: '① Nummer setzen' }).click();
  await canvas.click({ position: { x: 200, y: 100 } });
  const x = page.getByLabel('Nummer 1 X in Prozent');
  await expect(x).toHaveValue('50');
  await page.getByRole('button', { name: 'Verschieben' }).click();
  await canvas.click({ position: { x: 200, y: 100 } });
  await expect(hint).toHaveText('Markierung angefasst – klicken Sie jetzt auf die neue Stelle. Esc bricht ab.');
  await canvas.click({ position: { x: 300, y: 100 } });
  await expect(x).toHaveValue('75');
  await page.getByRole('button', { name: 'Zuschneiden' }).click();
  await twoClicks(10, 10, 390, 190);
  await expect(canvas).toHaveAttribute('aria-label', /, zugeschnitten$/);
});

test('[T-405] Gesperrte Schaltflächen sagen, was fehlt: jede gesperrte Hauptschaltfläche nennt die fehlenden Angaben und ist mit dem Hinweis verknüpft (WCAG 3.3.2)', async ({ page }) => {
  test.setTimeout(240_000);
  const findings: string[] = [];
  for (const r of ALL_PAGES) {
    await page.goto(r);
    await page.waitForLoadState('networkidle');
    // Hauptschaltflächen (primary, nicht klein): gesperrt nur mit Hinweis; kleine Zeilenaktionen und „läuft gerade“ zählen nicht
    const found = await page.evaluate(() => [...document.querySelectorAll<HTMLButtonElement>('main button.primary[disabled]:not(.small)')]
      .filter((b) => b.getClientRects().length)
      .filter((b) => !(b.getAttribute('aria-describedby')?.split(/\s+/).map((id) => document.getElementById(id)?.textContent?.trim() ?? '').join('')))
      .map((b) => `„${b.textContent?.trim()}“`));
    for (const f of found) findings.push(`${r}: ${f} ohne Hinweis`);
  }
  expect(findings).toEqual([]);
  // Beispiel Terminologie: Hinweis sichtbar und verknüpft, nach dem Ausfüllen weg
  await page.goto('/terminologie');
  const create = page.getByRole('button', { name: 'Anlegen', exact: true });
  await expect(create).toBeDisabled();
  await expect(create).toHaveAccessibleDescription('Noch nötig: Bevorzugter Begriff.');
  await expect(page.getByText('Noch nötig: Bevorzugter Begriff.')).toBeVisible();
  await page.getByLabel('Bevorzugter Begriff').fill('E2E Hinweisbegriff');
  await expect(create).toBeEnabled();
  await expect(create).toHaveAccessibleDescription('');
  await expect(page.getByText('Noch nötig: Bevorzugter Begriff.')).toHaveCount(0);
  // mehrere fehlende Angaben, in der Reihenfolge der Felder
  await page.goto('/benutzer');
  const user = page.getByRole('button', { name: 'Benutzer anlegen' });
  await expect(user).toHaveAccessibleDescription('Noch nötig: Kennung mit mindestens 3 Zeichen, Name.');
  await page.getByLabel('Kennung').fill('u-e2e-hinweis');
  await expect(user).toHaveAccessibleDescription('Noch nötig: Name.');
});

test('[T-406] Gliederung jeder Seite: genau eine Überschrift erster Ebene am Anfang, keine übersprungenen Ebenen, aller Inhalt in Bereichen, Bereiche eindeutig benannt (WCAG 1.3.1, 2.4.6)', async ({ page }) => {
  test.setTimeout(240_000);
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const findings: string[] = [];
  for (const r of ALL_PAGES) {
    await page.goto(r);
    await page.waitForLoadState('networkidle');
    // axe führt diese Regeln unter „best-practice“; die WCAG-Prüfungen T-392/T-393 schließen sie nicht ein
    const res = await new AxeBuilder({ page }).withRules(['heading-order', 'page-has-heading-one', 'empty-heading', 'region', 'landmark-one-main', 'landmark-unique',
      'landmark-no-duplicate-main', 'landmark-main-is-top-level', 'landmark-complementary-is-top-level']).analyze();
    for (const v of res.violations) findings.push(`${r}: ${v.id} – ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
    const own = await page.evaluate(() => {
      const vis = (e: Element) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
      const h1 = [...document.querySelectorAll('h1')].filter(vis);
      const first = [...document.querySelectorAll('main :is(h1, h2, h3, h4, h5, h6)')].find(vis);
      const out: string[] = [];
      if (h1.length !== 1) out.push(`${h1.length} Überschriften erster Ebene`);
      if (first && first.tagName !== 'H1') out.push(`erste Überschrift im Inhalt ist ${first.tagName}`);
      return out;
    });
    for (const f of own) findings.push(`${r}: ${f}`);
  }
  expect(findings).toEqual([]);
});

test('[T-432] Regelwerk pflegen, Verstoß unter „Optimierungen“ sehen; Absatz in der Werkstatt für „In Planung“ vormerken, im Kapitel „In Planung“ sehen und zurück ins Handbuch', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  // Regelwerk: allgemeine Regel anlegen, ausschalten, löschen
  await page.goto('/regelwerk');
  const form = page.locator('.card', { hasText: 'Neue Regel' });
  await form.getByRole('combobox', { name: /^Art/ }).selectOption({ label: 'Verbotener Begriff' });
  await form.getByRole('textbox', { name: 'Begriff', exact: true }).fill('Faxnummer');
  await form.getByRole('combobox', { name: /^Schweregrad/ }).selectOption('high');
  await page.getByRole('button', { name: 'Regel anlegen' }).click();
  await expect(page.getByText('Regel angelegt.')).toBeVisible();
  const row = page.locator('tr', { hasText: 'Faxnummer' });
  await expect(row).toContainText('Allgemein');
  expect(await axe()).toEqual([]);
  await row.getByLabel('Regel „Faxnummer“ aktiv').click();
  await expect(page.getByText('Regel ausgeschaltet.')).toBeVisible();
  await expect(row.getByLabel('Regel „Faxnummer“ aktiv')).not.toBeChecked();
  await row.getByRole('button', { name: 'Regel „Faxnummer“ löschen' }).click();
  await expect(page.getByText('Regel gelöscht.')).toBeVisible();

  // Werkstatt: Absatz zur VAN-Laufleistung für „In Planung“ vormerken
  const h = { 'X-User-Id': 'u-redaktion' };
  const ch = (await (await request.get('/api/v1/chapters', { headers: h })).json()).find((c: any) => c.title === '4. Vertragsbearbeitung');
  expect((await request.post(`/api/v1/chapters/${ch.id}/generate`, { headers: h })).ok()).toBe(true);
  await page.goto(`/werkstatt/${ch.id}`);
  // Rollen- und Quellenübersicht fassen das Kapitel zusammen – dort kein „Vormerken für …“
  await expect(page.locator('article.block', { hasText: 'Quellen:' }).getByLabel('Für Intern oder In Planung vormerken')).toHaveCount(0);
  const block = page.locator('article.block', { hasText: 'Laufleistung' });
  await block.getByLabel('Für Intern oder In Planung vormerken').selectOption('planning');
  await expect(page.getByText('Für „In Planung“ vorgemerkt – der Absatz entfällt im Entwurf.')).toBeVisible();
  await expect(page.locator('article.block', { hasText: 'Laufleistung' })).toHaveCount(0);
  const toc = page.getByRole('list', { name: 'Nicht im Handbuch' });
  await expect(toc.locator('li', { hasText: 'In Planung' })).toContainText('1 vorgemerkt');
  await toc.getByRole('link', { name: 'In Planung' }).click();

  // Kapitel „In Planung“: Herkunft sichtbar, zurück ins Handbuch
  await expect(page.getByRole('heading', { name: 'Intern und In Planung', level: 1 })).toBeVisible();
  const item = page.locator('tr', { hasText: 'Laufleistung' });
  await expect(item).toContainText('4. Vertragsbearbeitung');
  expect(await axe()).toEqual([]);
  await item.getByRole('button', { name: /zurück ins Handbuch/ }).click();
  await expect(page.getByText('Zurück im Kapitel „4. Vertragsbearbeitung“ – ab dem nächsten Entwurf wieder im Text.')).toBeVisible();
  await expect(page.locator('tr', { hasText: 'Laufleistung' })).toHaveCount(0);

  // Verstoß als Befund: Kapitelregel anlegen, Analyse laufen lassen, unter „Optimierungen“ (Typ „Regelwerk“) sehen
  const rule = await (await request.post('/api/v1/rulebook/rules', { headers: h, data: { chapterId: ch.id, kind: 'forbidden', term: 'Arbeitsliste', message: 'heißt Aufgabenliste', severity: 'low' } })).json();
  expect(rule.chapterTitle).toBe('4. Vertragsbearbeitung');
  const run = await (await request.post('/api/v1/quality/analysis', { headers: h, data: {} })).json();
  await expect.poll(async () => (await (await request.get(`/api/v1/quality/analysis/${run.id}`, { headers: h })).json()).status, { timeout: 30000 }).toBe('completed');
  await page.goto('/optimierungen');
  await page.getByLabel('Befundtyp').selectOption({ label: 'Regelwerk' });
  await expect(page.locator('tr', { hasText: '„Arbeitsliste“ ist nicht erlaubt' })).toContainText('Regelwerk');
  expect((await request.delete(`/api/v1/rulebook/rules/${rule.id}`, { headers: h })).ok()).toBe(true);
});

test('[T-446] Übersetzungswunsch mit Begründung auf Tschechisch (grammatische Sprachform), Sprache mit Region (fr-ch) mit eigenen Beschriftungen, Begründung bei der Redaktion, FAQ-Stapelübersetzung, Wochenübersicht', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const red = { 'X-User-Id': 'u-redaktion' };
  expect((await request.patch('/api/v1/projects/p_default', { headers: { 'X-User-Id': 'u-admin' }, data: { languages: ['en', 'cs', 'fr-ch'] } })).ok()).toBe(true);
  const c = await (await request.post('/api/v1/chapter-assistant', { headers: red, data: {
    title: 'E2E Inventur zählen', purpose: 'Mit dieser Anleitung zählen Sie den Bestand eines Lagerplatzes.', steps: ['Öffnen Sie **Lager › Inventur**', 'Klicken Sie auf **Zählen**'], result: 'Erledigt.',
  } })).json();
  expect((await request.post(`/api/v1/chapter-versions/${c.versionId}/submit`, { headers: red, data: {} })).ok()).toBe(true);
  expect((await request.post(`/api/v1/chapter-versions/${c.versionId}/approve`, { headers: { 'X-User-Id': 'u-freigabe' }, data: { comment: 'ok' } })).ok()).toBe(true);
  await request.post('/api/v1/faq', { headers: red, data: { question: 'E2E Wie zähle ich einen Lagerplatz?', answer: 'Öffnen Sie die Inventur und zählen Sie den Platz.', status: 'published' } });

  // Leseransicht auf Tschechisch: Sprachname grammatisch („do češtiny“), Auswahl mit Eigenbezeichnung
  await page.goto(`/lesen/${c.chapterId}?lang=cs`);
  await expect(page.getByLabel('Jazyk')).toHaveValue('cs');
  await expect(page.getByLabel('Jazyk').locator('option[value="cs"]')).toHaveText(/^Čeština/);
  const article = page.getByRole('article', { name: 'E2E Inventur zählen' });
  await expect(article.getByText('Tato kapitola zatím není přeložena do češtiny – čtete německou verzi.')).toBeVisible();
  // Übersetzung anfordern mit Begründung
  await article.getByRole('button', { name: 'Požádat o překlad' }).click();
  await article.getByLabel('K čemu překlad potřebujete? (nepovinné)').fill('Školení nových kolegů ve skladu');
  expect(await axe()).toEqual([]);
  await article.getByRole('button', { name: 'Odeslat žádost' }).click();
  await expect(article.getByText('O překlad bylo požádáno – redakce byla informována.')).toBeVisible();

  // Sprache mit Region (fr-ch, Etappe 48): französische Beschriftungen, Zielsprache mit Land
  await page.goto(`/lesen/${c.chapterId}?lang=fr-ch`);
  const fr = page.getByRole('article', { name: 'E2E Inventur zählen' });
  await expect(fr.getByText('Ce chapitre n’est pas encore traduit en français (Suisse) – vous lisez la version allemande.')).toBeVisible();
  await expect(fr.getByRole('button', { name: 'Demander une traduction' })).toBeVisible();

  // Redaktion: Begründung beim Wunsch (ohne Namen)
  await page.goto('/uebersetzungen');
  const row = page.locator('.card', { hasText: 'Gewünschte Übersetzungen' }).getByRole('row', { name: /E2E Inventur zählen/ });
  await expect(row).toContainText('Tschechisch');
  await row.getByText('1 Begründung').click();
  await expect(row).toContainText('„Školení nových kolegů ve skladu“');
  expect(await axe()).toEqual([]);

  // Stammdaten › FAQ: alle fehlenden tschechischen Übersetzungen in einem Schritt als KI-Entwurf
  await page.goto('/stammdaten/faq?sprache=cs');
  const batch = page.locator('.card', { hasText: 'Häufige Fragen übersetzen' });
  await expect(batch.getByLabel('Sprache')).toHaveValue('cs');
  await expect(batch).toContainText(/\d+ fehlen · \d+ veraltet · \d+ Entwürfe warten auf Freigabe/);
  expect(await axe()).toEqual([]);
  await batch.getByRole('button', { name: /fehlende und veraltete mit KI übersetzen/ }).click();
  await expect(batch.getByRole('status', { name: 'Stand der KI-Übersetzung Tschechisch' })).toContainText('abgeschlossen', { timeout: 30_000 });
  await expect(batch).toContainText('0 fehlen · 0 veraltet');
  await expect(batch.getByText('✓ Alle Fragen liegen in Tschechisch aktuell vor (als Entwurf oder freigegeben).')).toBeVisible();
  await expect(page.locator('details.faq-entry', { hasText: 'E2E Wie zähle ich einen Lagerplatz?' }).locator('summary')).toContainText('CS ✎');
  expect(await axe()).toEqual([]);

  // Wochenübersicht (Vorschau): offene Übersetzungswünsche
  await page.goto('/rueckmeldungen');
  const preview = page.getByLabel('Vorschau Ihrer Übersicht');
  await expect(preview).toContainText(/Übersetzungsw(unsch|ünsche) offen/);
  await expect(preview).toContainText('E2E Inventur zählen (Tschechisch): 1');
  expect(await axe()).toEqual([]);
});

test('[T-464] Kapitel als Stapel übersetzen (Fortschritt, Ergebnis) und FAQ-Sammelfreigabe mit Vier-Augen-Prinzip', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const red = { 'X-User-Id': 'u-redaktion' };
  expect((await request.patch('/api/v1/projects/p_default', { headers: { 'X-User-Id': 'u-admin' }, data: { languages: ['en', 'pl'] } })).ok()).toBe(true);
  const c = await (await request.post('/api/v1/chapter-assistant', { headers: red, data: {
    title: 'E2E Umlagerung buchen', purpose: 'Mit dieser Anleitung buchen Sie eine Umlagerung.', steps: ['Öffnen Sie **Lager › Umlagerung**', 'Klicken Sie auf **Buchen**'], result: 'Erledigt.',
  } })).json();
  expect((await request.post(`/api/v1/chapter-versions/${c.versionId}/submit`, { headers: red, data: {} })).ok()).toBe(true);
  expect((await request.post(`/api/v1/chapter-versions/${c.versionId}/approve`, { headers: { 'X-User-Id': 'u-freigabe' }, data: { comment: 'ok' } })).ok()).toBe(true);

  // Übersetzungen: alle Kapitel ohne polnische Übersetzung in einem Schritt vorübersetzen
  await page.goto('/uebersetzungen?sprache=pl');
  const batch = page.locator('.card', { hasText: 'Kapitel als Stapel übersetzen' });
  await expect(batch.getByLabel('Sprache')).toHaveValue('pl');
  await expect(batch).toContainText(/\d+ Kapitel ohne Übersetzung · \d+ mit veralteter Übersetzung/);
  await batch.getByText('Welche Kapitel?').click();
  await expect(batch).toContainText('E2E Umlagerung buchen');
  expect(await axe()).toEqual([]);
  await batch.getByRole('button', { name: /Kapitel mit KI vorübersetzen/ }).click();
  await expect(batch.getByRole('status', { name: 'Stand der Kapitel-Übersetzung Polnisch' })).toContainText('abgeschlossen', { timeout: 60_000 });
  await expect(batch.getByText(/Alle freigegebenen Kapitel haben in Polnisch eine Übersetzung der aktuellen Fassung/)).toBeVisible();
  // der Entwurf des neuen Kapitels ist da
  await page.getByLabel('Kapitel für Übersetzungen').selectOption({ label: 'E2E Umlagerung buchen' });
  await expect(page.getByRole('row', { name: /Polnisch/ })).toContainText('Entwurf');
  expect(await axe()).toEqual([]);

  // FAQ: zwei polnische Entwürfe der Redaktion, Sammelfreigabe durch die Administration
  const f1 = await (await request.post('/api/v1/faq', { headers: red, data: { question: 'E2E Wie buche ich eine Umlagerung?', answer: 'Öffnen Sie die Umlagerung und buchen Sie.', status: 'published' } })).json();
  const f2 = await (await request.post('/api/v1/faq', { headers: red, data: { question: 'E2E Wer prüft Umlagerungen?', answer: 'Die Lagerleitung prüft.', status: 'published' } })).json();
  await request.put(`/api/v1/faq/${f1.id}/translations/pl`, { headers: red, data: { question: 'E2E Jak zaksięgować przesunięcie?', answer: 'Otwórz przesunięcie i zaksięguj.' } });
  await request.put(`/api/v1/faq/${f2.id}/translations/pl`, { headers: red, data: { question: 'E2E Kto sprawdza przesunięcia?', answer: 'Kierownik magazynu sprawdza.' } });
  await page.goto('/stammdaten/faq?sprache=pl');
  const approve = page.locator('.card', { hasText: 'Übersetzungen freigeben' });
  await expect(approve.getByLabel('Sprache')).toHaveValue('pl');
  await expect(approve.getByText('E2E Jak zaksięgować przesunięcie?')).toBeVisible();
  await expect(approve.getByRole('checkbox', { name: /E2E Jak zaksięgować przesunięcie\?/ })).toBeChecked();
  await expect(approve.getByRole('checkbox', { name: /E2E Kto sprawdza przesunięcia\?/ })).toBeChecked();
  expect(await axe()).toEqual([]);
  await approve.getByRole('button', { name: /ausgewählte freigeben/ }).click();
  await expect(page.getByText(/Übersetzungen? \(Polnisch\) freigegeben/)).toBeVisible();
  await expect(approve.getByText('E2E Jak zaksięgować przesunięcie?')).toHaveCount(0);
  await expect(page.locator('details.faq-entry', { hasText: 'E2E Wie buche ich eine Umlagerung?' }).locator('summary')).toContainText('PL ✓');
  expect(await axe()).toEqual([]);
});

test('[T-465] Kapitel-Sammelfreigabe mit Kommentar, Aufwandsvorschau der Stapelübersetzung, Übersetzungswunsch mit Termin', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const red = { 'X-User-Id': 'u-redaktion' };
  expect((await request.patch('/api/v1/projects/p_default', { headers: { 'X-User-Id': 'u-admin' }, data: { languages: ['en', 'pl', 'nl'] } })).ok()).toBe(true);
  const c = await (await request.post('/api/v1/chapter-assistant', { headers: red, data: {
    title: 'E2E Wareneingang prüfen', purpose: 'Mit dieser Anleitung prüfen Sie einen Wareneingang.', steps: ['Öffnen Sie **Lager › Wareneingang**', 'Klicken Sie auf **Prüfen**'], result: 'Erledigt.',
  } })).json();
  expect((await request.post(`/api/v1/chapter-versions/${c.versionId}/submit`, { headers: red, data: {} })).ok()).toBe(true);
  expect((await request.post(`/api/v1/chapter-versions/${c.versionId}/approve`, { headers: { 'X-User-Id': 'u-freigabe' }, data: { comment: 'ok' } })).ok()).toBe(true);
  // zweites Kapitel ohne niederländische Übersetzung (für die Aufwandsvorschau)
  const c2 = await (await request.post('/api/v1/chapter-assistant', { headers: red, data: {
    title: 'E2E Wareneingang buchen', purpose: 'Mit dieser Anleitung buchen Sie einen Wareneingang.', steps: ['Öffnen Sie **Lager › Wareneingang**', 'Klicken Sie auf **Buchen**'], result: 'Erledigt.',
  } })).json();
  await request.post(`/api/v1/chapter-versions/${c2.versionId}/submit`, { headers: red, data: {} });
  await request.post(`/api/v1/chapter-versions/${c2.versionId}/approve`, { headers: { 'X-User-Id': 'u-freigabe' }, data: { comment: 'ok' } });
  // niederländische Übersetzung vollständig durch die Redaktion
  const tr = await (await request.post('/api/v1/translations', { headers: red, data: { chapterId: c.chapterId, language: 'nl' } })).json();
  const d = await (await request.get(`/api/v1/translations/${tr.id}`, { headers: red })).json();
  for (const b of d.sections.flatMap((s: any) => s.blocks)) await request.patch(`/api/v1/translation-blocks/${b.id}`, { headers: red, data: { text: b.sourceText.replace(/^(\s*\d+[.)]\s+)?/gm, (m: string) => `${m}NL `) } });
  await request.patch(`/api/v1/translations/${tr.id}`, { headers: red, data: { title: 'E2E Goederenontvangst controleren' } });

  // Übersetzungen: Aufwandsvorschau und Sammelfreigabe (Administration)
  await page.goto('/uebersetzungen?sprache=nl');
  const batch = page.locator('.card', { hasText: 'Kapitel als Stapel übersetzen' });
  await expect(batch.getByText(/Aufwand: \d+ Absätze und \d+ Titel · [\d.]+ Zeichen · ca\. [\d.]+ Token Eingabe/)).toBeVisible();
  const approve = page.locator('.card', { hasText: 'Kapitelübersetzungen freigeben' });
  await expect(approve.getByLabel('Sprache')).toHaveValue('nl');
  const box = approve.getByRole('checkbox', { name: /E2E Goederenontvangst controleren/ });
  await expect(box).toBeChecked();
  const send = approve.getByRole('button', { name: /ausgewählte freigeben/ });
  await expect(send).toBeDisabled(); // ohne Kommentar
  await approve.getByLabel('Kommentar zur Freigabe').fill('Stichprobe geprüft');
  expect(await axe()).toEqual([]);
  await send.click();
  // Ergebnis statt Hinweis prüfen: Liste leer, Übersetzung freigegeben
  await expect(approve.getByText('✓ Keine Entwürfe in Niederländisch warten auf Freigabe.')).toBeVisible();
  await page.getByLabel('Kapitel für Übersetzungen').selectOption({ label: 'E2E Wareneingang prüfen' });
  await expect(page.getByRole('row', { name: /Niederländisch E2E Goederenontvangst controleren/ })).toContainText('freigegeben');

  // Leseransicht auf Englisch: Wunsch mit Termin
  const due = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
  await page.goto(`/lesen/${c.chapterId}?lang=en`);
  const article = page.getByRole('article', { name: 'E2E Wareneingang prüfen' });
  await article.getByRole('button', { name: 'Request translation' }).click();
  await article.getByLabel('Needed by (optional)').fill(due);
  expect(await axe()).toEqual([]);
  await article.getByRole('button', { name: 'Send request' }).click();
  await expect(article.getByText('Translation requested – the editorial team has been notified.')).toBeVisible();
  // Redaktion: Termin in der Liste, Wünsche mit Termin oben
  await page.goto('/uebersetzungen');
  const wishes = page.locator('.card', { hasText: 'Gewünschte Übersetzungen' });
  const row = wishes.getByRole('row', { name: /E2E Wareneingang prüfen/ });
  await expect(row).toContainText(new Date(`${due}T00:00:00`).toLocaleDateString('de-DE'));
  await expect(wishes.getByRole('row').nth(1)).toContainText('E2E Wareneingang prüfen');
  expect(await axe()).toEqual([]);
});

test('[T-466] Wünsche filtern (mit Termin, überfällig), tatsächlicher Verbrauch nach dem Kapitel-Stapel, Aufwand vor KI-Umformulierung und KI-Stilkorrektur', async ({ page, request }) => {
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const axe = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  const red = { 'X-User-Id': 'u-redaktion' };
  expect((await request.patch('/api/v1/projects/p_default', { headers: { 'X-User-Id': 'u-admin' }, data: { languages: ['en', 'pl', 'nl'] } })).ok()).toBe(true);
  const c = await (await request.post('/api/v1/chapter-assistant', { headers: red, data: {
    title: 'E2E Versand vorbereiten', purpose: 'Mit dieser Anleitung bereiten Sie einen Versand vor.', steps: ['Öffnen Sie **Versand**', 'Klicken Sie auf **Vorbereiten**'], result: 'Erledigt.',
  } })).json();
  await request.post(`/api/v1/chapter-versions/${c.versionId}/submit`, { headers: red, data: {} });
  await request.post(`/api/v1/chapter-versions/${c.versionId}/approve`, { headers: { 'X-User-Id': 'u-freigabe' }, data: { comment: 'ok' } });
  const due = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  expect((await request.post('/api/v1/reader/translation-requests', { headers: { 'X-User-Id': 'u-leser' }, data: { chapterId: c.chapterId, language: 'nl', neededBy: due } })).ok()).toBe(true);

  // Wünsche filtern
  await page.goto('/uebersetzungen');
  const wishes = page.locator('.card', { hasText: 'Gewünschte Übersetzungen' });
  await wishes.getByLabel('Termin').selectOption('dated');
  await expect(wishes.getByRole('row', { name: /E2E Versand vorbereiten/ })).toBeVisible();
  await wishes.getByLabel('Termin').selectOption('overdue');
  await expect(wishes.getByText('Keine Wünsche für diese Auswahl.')).toBeVisible();
  await wishes.getByLabel('Termin').selectOption('all');
  await wishes.getByLabel('Sprache').selectOption('nl');
  await expect(wishes.getByRole('row', { name: /E2E Versand vorbereiten/ })).toBeVisible();
  expect(await axe()).toEqual([]);

  // Kapitel-Stapel Niederländisch: danach Verbrauch neben der Schätzung
  const batch = page.locator('.card', { hasText: 'Kapitel als Stapel übersetzen' });
  await batch.getByLabel('Sprache').selectOption('nl');
  await batch.getByRole('button', { name: /Kapitel mit KI vorübersetzen/ }).click();
  await expect(batch.getByRole('status', { name: 'Stand der Kapitel-Übersetzung Niederländisch' })).toContainText('abgeschlossen', { timeout: 60_000 });
  await expect(batch.getByText(/Verbrauch: [\d.]+ Token Eingabe und [\d.]+ Token Ausgabe \(geschätzt: [\d.]+ \/ [\d.]+\)/)).toBeVisible();
  expect(await axe()).toEqual([]);

  // Werkstatt: Aufwand vor der KI-Umformulierung des Kapitels und vor der KI-Stilkorrektur
  // eigener, bearbeitbarer Entwurf (unabhängig von anderen Tests)
  const draft = await (await request.post('/api/v1/chapter-assistant', { headers: red, data: {
    title: 'E2E Versand abschließen', purpose: 'Mit dieser Anleitung schließen Sie einen Versand ab.', steps: ['Öffnen Sie **Versand**', 'Klicken Sie auf **Abschließen**'], result: 'Erledigt.',
  } })).json();
  await page.goto(`/werkstatt/${draft.chapterId}`);
  await page.getByRole('button', { name: 'Kapitel umformulieren' }).click();
  const panel = page.getByRole('region', { name: 'KI-Umformulierung des Kapitels' });
  // Assistenten-Kapitel haben keine Absätze aus Quelltexten: Hinweis statt Start
  await expect(panel.getByText(/Keine geeigneten Absätze: umformuliert werden nur Absätze, die aus einem Quelltext stammen/)).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Vorschläge für alle Absätze anfordern' })).toBeDisabled();
  await panel.getByRole('button', { name: 'Schließen' }).click();
  await page.getByRole('button', { name: 'Stil korrigieren', exact: true }).click();
  const dlg = page.getByRole('dialog', { name: 'Schreibstil: Kapitel automatisch korrigieren' });
  await expect(dlg.getByText(/Aufwand: KI-Varianten: \d+ Absätze/)).toBeVisible();
  expect(await axe()).toEqual([]);
});
