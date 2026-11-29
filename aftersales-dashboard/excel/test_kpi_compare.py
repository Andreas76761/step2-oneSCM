"""Vergleicht die Kennzahlen der 16 Register im Excel-Template (Ist, Vormonat, Ziel) mit den Dashboard-Rechnungen (kpi_*) für mehrere Region/Monat-Kombinationen.
Aufruf: CHROMIUM_PATH=... python3 excel/test_kpi_compare.py   (benötigt openpyxl, soffice, node + playwright)"""
import json, os, subprocess, sys, tempfile, shutil
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import openpyxl
COMBOS = [['Alle', '2026-09', 'Alle', 'Alle'], ['DACH', '2026-06', 'Baumuster', 'K1 Diesel'], ['Osteuropa', '2026-03', 'Alter', '3-5 J'], ['Westeuropa', '2025-12', 'Alle', 'Alle']]
ORDER = ['mo', 'pm', 'pr', 'lg', 'tr', 'wa', 'cu', 'co', 'mt', 'iv', 'mk', 'tv', 'er', 'qg', 'lx', 'el']
tmp = tempfile.mkdtemp(); dump = os.path.join(tmp, 'dump.json')
subprocess.run(['node', os.path.join(HERE, '..', 'test', 'kpi-dump.js'), dump, json.dumps(COMBOS)], check=True, timeout=120)
D = json.load(open(dump)); base = os.path.join(tmp, 'b.xlsx'); subprocess.run([sys.executable, os.path.join(HERE, 'main.py'), base], check=True, capture_output=True)
bad = []; n = 0; miss = []
for rg, mo, dm, mb in COMBOS:
    wb = openpyxl.load_workbook(base)
    for bu in ORDER:
        ws = wb['R_' + bu.upper()]; ws['B4'] = rg; ws['B5'] = mo; ws['B6'] = 'Monat'
        if ws['A7'].value == 'Dimension': ws['B7'] = dm; ws['B8'] = mb
    f = os.path.join(tmp, 'm.xlsx'); wb.save(f); subprocess.run(['soffice', '--headless', '--calc', '--convert-to', 'xlsx', '--outdir', os.path.join(tmp, 'o'), f], capture_output=True, timeout=400)
    wv = openpyxl.load_workbook(os.path.join(tmp, 'o', 'm.xlsx'), data_only=True)
    for bu in ORDER:
        ws = wv['R_' + bu.upper()]; ex = {}
        for r in range(13, 40):
            k = ws.cell(r, 10).value
            if k: ex[k] = (ws.cell(r, 3).value, ws.cell(r, 4).value, ws.cell(r, 5).value)
        for row in D[f'{bu}|{rg}|{mo}|{dm}|{mb}']:
            if row['kpi'] not in ex: miss.append((bu, row['kpi'])); continue
            e = ex[row['kpi']]
            for lab, js, xl in (('Ist', row['value'], e[0]), ('Vormonat', row['prev'], e[1]), ('Ziel', row['target'], e[2])):
                if js is None and xl in (None, ''): continue
                n += 1
                if not (isinstance(xl, (int, float)) and js is not None and abs(xl - js) <= 1e-6 * max(1, abs(js))): bad.append((rg, mo, dm, mb, bu, row['kpi'], lab, js, xl))
shutil.rmtree(tmp, ignore_errors=True)
print(f'{n} Werte verglichen, {len(bad)} Abweichungen, {len(miss)} Kennzahlen fehlen im Excel')
for b in bad[:40]: print('  ', b)
for m in miss[:10]: print('  fehlt', m)
sys.exit(1 if bad or miss else 0)
