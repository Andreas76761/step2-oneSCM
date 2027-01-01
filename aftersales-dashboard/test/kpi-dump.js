// Schreibt die Kennzahlen aller 16 Register (Wert, Vormonat, Ziel) für ausgewählte Region/Monat-Kombinationen als JSON – Gegenstück zu excel/test_kpi_compare.py
const fs = require('fs'); const { chromium } = require('playwright'), { start } = require('./server');
(async () => {
  const out = process.argv[2], combos = JSON.parse(process.argv[3]);
  const srv = await start(0), browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] } : {}), page = await browser.newPage();
  await page.goto('http://127.0.0.1:' + srv.address().port + '/', { waitUntil: 'load' }); await page.waitForTimeout(900);
  const res = await page.evaluate((cs) => {
    const R = {}; ['mo', 'pm', 'pr', 'lg', 'tr', 'wa', 'cu', 'co', 'mt', 'iv', 'mk', 'tv', 'er', 'qg', 'lx', 'el'].forEach((bu) => {
      const d = dash.data('kpi_' + bu); if (d.status !== 'ok') { R[bu] = 'Fehler: ' + (d.error || d.status); return; }
      cs.forEach(([rg, mo, dm, mb]) => { R[bu + '|' + rg + '|' + mo + '|' + dm + '|' + mb] = d.data.filter((r) => r.region === rg && r.month === mo && (r.dim == null || (r.dim === dm && r.member === mb))).map((r) => ({ kpi: r.kpi, value: r.value, prev: r.prev, target: r.target })); });
    }); return R;
  }, combos);
  fs.writeFileSync(out, JSON.stringify(res)); await browser.close(); srv.close();
})();
