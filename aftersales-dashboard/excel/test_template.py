"""Prüft das Excel-Template: baut es, rechnet es mit LibreOffice neu und vergleicht Kernwerte mit den Daten.
Aufruf: python3 excel/test_template.py   (benötigt openpyxl und soffice)"""
import json, os, shutil, subprocess, sys, tempfile, statistics as st
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import openpyxl
from lib import load
res = []
def chk(name, ok, info=''):
    res.append(ok); print(('  ok     ' if ok else '  FEHLER ') + name + ('' if ok else '  → ' + str(info)))
tmp = tempfile.mkdtemp(); src = os.path.join(tmp, 'template.xlsx')
subprocess.run([sys.executable, os.path.join(HERE, 'main.py'), src], check=True, capture_output=True)
subprocess.run(['soffice', '--headless', '--calc', '--convert-to', 'xlsx', '--outdir', os.path.join(tmp, 'rc'), src], capture_output=True, timeout=300)
wb = openpyxl.load_workbook(os.path.join(tmp, 'rc', 'template.xlsx'), data_only=True)
errs = [(w.title, c.coordinate) for w in wb for row in w.iter_rows() for c in row if isinstance(c.value, str) and (c.value.startswith('#') or c.value.startswith('Err:'))]
chk('keine Formelfehler', not errs, errs[:3])
chk('16 Register, Treiberbaum, 10 Simulationsblätter', sum(n.startswith('R_') and n not in ('R_DT', 'R_Ranking', 'R_ToDo', 'R_Haendler') for n in wb.sheetnames) == 16 and sum(n.startswith('Sim_') for n in wb.sheetnames) == 10 and 'R_DT' in wb.sheetnames and 'R_Ranking' in wb.sheetnames and 'R_ToDo' in wb.sheetnames and 'R_Haendler' in wb.sheetnames, wb.sheetnames[:8])
mo = [r for r in load('mo_monthly') if r['region'] == 'Alle' and r['dim'] == 'Alle' and r['member'] == 'Alle' and r['month'] == '2026-09'][0]
r = wb['R_MO']; chk('R_MO Umsatz Sept. 2026 = Rohdaten', abs(r['C13'].value - mo['revenue_k']) < 1e-6, (r['C13'].value, mo['revenue_k']))
er = [x for x in load('er_monthly') if x['region'] == 'Alle']; ref = sum(x['ebit_k'] for x in er)
def by_label(ws, text):
    for rw in range(1, 80):
        if text in str(ws.cell(rw, 1).value): return ws.cell(rw, 2).value if ws.cell(rw, 2).value is not None else ws.cell(rw, 5).value
g = wb['Sim_Gesamt']; ohne = by_label(g, 'ohne Hebel (k€)'); abw = by_label(g, 'Abweichung ohne Hebel')
chk('Sim_Gesamt: ohne Hebel = Betriebsergebnis Register Ertrag', isinstance(ohne, (int, float)) and abs(ohne - ref) < 0.01, (ohne, ref))
chk('Sim_Gesamt: Abweichung zum Register = 0', isinstance(abw, (int, float)) and abs(abw) < 1e-6, abw)
p = wb['Sim_Preis_Zoll']; chk('Sim_Preis_Zoll: Zeile „Neue Regionen“ vorhanden', any('Neue Regionen' in str(p.cell(rw, 1).value) for rw in range(20, 35)))
s1 = wb['Sim_Stresstest']; chk('Sim_Stresstest: Umsatz im Risiko = Dashboard-Referenz (429,19)', abs(by_label(s1, 'Umsatz im Risiko') - 429.194423) < 0.01, by_label(s1, 'Umsatz im Risiko'))
chk('Sim_Preis_Zoll: Δ Umsatz = Dashboard-Referenz (−1355,29)', abs(by_label(p, 'Δ Umsatz') + 1355.289716) < 0.01, by_label(p, 'Δ Umsatz'))
import json as _j
base = _j.load(open(os.path.join(HERE, '..', 'test', 'baseline.json'), encoding='utf-8'))['s2']; e = wb['Sim_Elektro']
chk('Sim_Elektro: Teileumsatz 2035 gegen 2026 = Dashboard', abs(e['I5'].value - base[0][1]) < 1e-4, (e['I5'].value, base[0][1]))
chk('Sim_Elektro: Spitzenjahr, Verbrenner 2040, Haltekosten = Dashboard', e['I6'].value == base[1][1] and abs(e['I8'].value - base[3][1]) < 1e-3 and abs(e['I9'].value - base[4][1]) < 1e-6, [e['I6'].value, e['I8'].value, e['I9'].value])
d = wb['R_DT']; diff = by_label(d, 'Prüfung: Differenz'); chk('R_DT: Beiträge der Endknoten summieren sich zur Umsatzänderung', diff is not None and abs(d.cell(next(r for r in range(1, 60) if str(d.cell(r, 1).value).startswith('Prüfung')), 5).value) < 1e-6, diff)
z = wb['Sim_Zufall']; chk('Sim_Zufall: Mittelwert der 500 Läufe liegt nahe am Planwert (±3 %)', abs(z['E8'].value / z['E9'].value - 1) < 0.03 and z['E5'].value < z['E6'].value < z['E7'].value, [z.cell(5 + i, 5).value for i in range(5)])
B = _j.load(open(os.path.join(HERE, '..', 'test', 'baseline.json'), encoding='utf-8'))
near = lambda v, ref, tol: isinstance(v, (int, float)) and abs(v / ref - 1) <= tol
w4 = wb['Sim_Bestand']; v4 = [w4.cell(5 + i, 9).value for i in range(5)]
chk('Sim_Bestand: Servicegrad nahe Ziel, Kapital nahe Dashboard (±25 %), Zuteilung spart gegenüber gleichem Faktor', 96.5 <= v4[0] <= 99.5 and near(v4[1], B['s4'][1][1], 0.25) and v4[4] > 0, v4)
w6 = wb['Sim_Garantie']; v6 = [w6.cell(5 + i, 7).value for i in range(5)]
chk('Sim_Garantie: Erwartung und P50 nahe Dashboard (±15 %), P90 ±20 %, P99 ±30 %, Reihenfolge P50 < P90 < P99', near(v6[0], B['s6'][0][1], 0.15) and near(v6[1], B['s6'][1][1], 0.15) and near(v6[2], B['s6'][2][1], 0.2) and near(v6[3], B['s6'][3][1], 0.3) and v6[1] < v6[2] < v6[3], v6)
w7 = wb['Sim_Werkstatt']; v7 = [w7.cell(32, c).value for c in range(2, 8)]; sc7 = [w7.cell(32 + s, 2).value for s in range(4)]
chk('Sim_Werkstatt: Auslastung nahe Dashboard (±6 Pkt.), Aufträge je Tag ±10 %, Wartezeit plausibel, mehr Kapazität senkt die Wartezeit', abs(v7[2] - B['s7'][2][1]) < 6 and near(v7[4], B['s7'][4][1], 0.1) and 0.2 < v7[0] < 3.5 and min(sc7[1:]) <= sc7[0] and w7['B17'].value == 'in Ordnung', (v7, sc7))
w8 = wb['Sim_Programme']; v8 = [w8.cell(5 + i, 7).value for i in range(5)]
chk('Sim_Programme: mittlerer Fall (±15 %), Gewinnwahrscheinlichkeit (±4 Pkt.) und Amortisation (±1 Monat) nahe Dashboard', near(v8[0], B['s8'][0][1], 0.15) and abs(v8[3] - B['s8'][3][1]) < 4 and abs(v8[4] - B['s8'][4][1]) <= 1 and v8[1] < v8[0] < v8[2], v8)
w5 = wb['Sim_Netz']; v5 = [w5.cell(5 + i, 6).value for i in range(5)]
chk('Sim_Netz: Ausgangslage = Dashboard (Lieferzeit, P90, Fracht, Fixkosten, Gesamtkosten)', all(abs(v5[i] - B['s5'][i][1]) < 0.01 for i in range(5)), v5)
rr = wb['R_Ranking']; tvd = load('tv_dealer'); so = sorted(tvd, key=lambda d: d['order_to_shop_h'])[:15]
chk('R_Ranking: erste 15 Händler (Bestellung bis Werkstatt) = Rohdaten, Anzahl unter Ziel stimmt', [rr.cell(13 + i, 2).value for i in range(15)] == [d['name'] for d in so] and rr['J8'].value == sum(d['order_to_shop_h'] > 36 for d in tvd), (rr['J8'].value,))
hr = next(i for i in range(30, 70) if rr.cell(i, 1).value == 'Register')
def rk_(ds, k, hib):
    rows = load(ds); me = next(z for z in rows if z['id'] == 'H-001')[k]; return 1 + sum(1 for y in rows if (y[k] > me if hib else y[k] < me))
chk('R_Ranking: Händler-Steckbrief (Rang in Umsatz, Teileverfügbarkeit, Deckungsgrad) = Rohdaten', [rr.cell(hr + 1 + i, 4).value for i in (0, 2, 8)] == [rk_('mo_dealer', 'revenue_k', 1), rk_('tv_dealer', 'order_to_shop_h', 0), rk_('er_dealer', 'absorption_pct', 1)], [rr.cell(hr + 1 + i, 4).value for i in (0, 2, 8)])
import datetime as _dt, re as _re
td = wb['R_ToDo']; tsrc = open(os.path.join(HERE, '..', 'src', 'td.js'), encoding='utf-8').read()
seed = _re.findall(r"\{ id: '(T\d+)', t: '.*?', bu: '.*?', who: '.*?', s: '(.*?)', d: '(.*?)'", tsrc); tday = _dt.date.today()
n_open = sum(1 for _, s, d in seed if s != 'Erledigt'); n_late = sum(1 for _, s, d in seed if s != 'Erledigt' and _dt.date.fromisoformat(d) < tday)
vt = [td.cell(4 + i, 2).value for i in range(1, 5)]
chk('R_ToDo: 13 To-dos aus dem Dashboard, Zähler offen, überfällig, in Arbeit, erledigt stimmen mit der Liste und dem Tagesdatum', len(seed) == 13 and vt[0] == n_open and vt[1] == n_late and vt[3] == 13 - n_open, (vt, n_open, n_late, len(seed)))
chk('R_ToDo: Überfällig-Hinweis nur bei offenen Punkten mit Termin vor heute', all((td.cell(13 + i, 10).value == 'überfällig') == (seed[i][1] != 'Erledigt' and _dt.date.fromisoformat(seed[i][2]) < tday) for i in range(13)), [td.cell(13 + i, 10).value for i in range(13)])
hv = wb['R_Haendler']; dmo = sorted([r for r in load('dealer_monthly') if r['id'] == 'H-001'], key=lambda r: r['month'])
okv = len(dmo) == 12 and all(abs((hv.cell(15 + i, 2 + j).value or 0) - dmo[i][k]) < 1e-9 for i in range(12) for j, k in enumerate(['revenue_k', 'orders', 'margin_pct', 'days_to_pay', 'overdue_pct', 'last_order_days']))
chk('R_Haendler: zwölf Monate Verlauf von H-001 (sechs Kennzahlen) und Summe Umsatz = Rohdaten', okv and abs(hv['B27'].value - sum(r['revenue_k'] for r in dmo)) < 1e-6, (okv, hv['B27'].value))
me = next(d for d in load('dealers') if d['id'] == 'H-001'); pr0 = next(i for i in range(30, 60) if hv.cell(i, 1).value == 'Register')
def rr(ds, k, hib):
    rows = load(ds); v = next(z for z in rows if z['id'] == 'H-001')[k]; better = lambda y: (y[k] > v if hib else y[k] < v)
    reg = [y for y in rows if y['region'] == me['region']]; return 1 + sum(map(better, rows)), 1 + sum(map(better, reg)), len(reg)
exp = [rr('mo_dealer', 'revenue_k', 1), rr('tv_dealer', 'order_to_shop_h', 0), rr('er_dealer', 'absorption_pct', 1)]; got = [(hv.cell(pr0 + 1 + i, 4).value, hv.cell(pr0 + 1 + i, 6).value, hv.cell(pr0 + 1 + i, 7).value) for i in (0, 2, 8)]
chk('R_Haendler: Rang gesamt und Rang in der Region (Umsatz, Teileverfügbarkeit, Deckungsgrad) = Rohdaten', exp == got, (exp, got))
chk('Blatt Szenarien (Vorlage) vorhanden', 'Szenarien' in wb.sheetnames)
abs_ = [x['absorption_pct'] for x in load('er_monthly')]; chk('Absorptionsquote ohne Deckelung', max(abs_) >= 100, max(abs_))
shutil.rmtree(tmp, ignore_errors=True)
print('\n%d von %d Prüfungen bestanden' % (sum(res), len(res))); sys.exit(0 if all(res) else 1)
