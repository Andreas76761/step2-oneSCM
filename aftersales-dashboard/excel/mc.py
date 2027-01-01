"""Excel-Blätter für die Simulationen 4, 6, 7 und 8 (Zufallsmodelle) mit festen Zufallszahlen.
Die Zufallszahlen stehen als feste Werte in den Blättern, damit sich das Ergebnis nicht bei jeder Berechnung ändert.
Alles andere sind Formeln: Regler ändern, Ergebnis rechnet neu. Die Werte weichen von den Dashboard-Läufen leicht ab (andere Zufallszahlen)."""
import random
from lib import *
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.chart import BarChart, Reference
from sims import pv, inputs
from extra import SA

def _s(ws, a, v, nf=None, bold=False, fill=None):
    c = ws[a]; c.value = v
    if nf: c.number_format = nf
    if bold: c.font = BOLD
    if fill: c.fill = fill
    return c

# ============================================================ Simulation 4: Bestandspolitik
KS = [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]   # Sicherheitsfaktoren (Raster bis 2; Dashboard: 17 Faktoren bis 4)
D4 = 800                                   # Tage je Lauf
def s4(wb):
    ws = wb.create_sheet('Sim_Bestand'); rc = wb.create_sheet('Rechn_Bestand'); ws['A1'] = 'Simulation 4: Bestandspolitik – Servicegrad gegen gebundenes Kapital (feste Zufallszahlen)'; ws['A1'].font = TITLE
    ws['A2'] = ('Je Teileklasse und Sicherheitsfaktor läuft eine Tagesrechnung über ' + str(D4) + ' Tage (Blatt Rechn_Bestand): Bedarf und Wiederbeschaffungszeit zufällig (lognormal, feste Zufallszahlen), Bestellung täglich auf Zielbestand, Verlust bei Fehlmenge. '
                'Das Dashboard rechnet 14 Läufe à 240 Tage mit 17 Faktoren (0 bis 4); hier gilt ein Raster von 0 bis 2 in Schritten von 0,25, die Werte weichen deshalb leicht ab. Gelbe Zellen sind Eingaben.')
    c = inputs(ws, 4, [('Zielservicegrad', 'tg', pv('s4.service_target'), '%'), ('Wiederbeschaffungszeit', 'lt', pv('s4.lead_time'), 'Tage'), ('Streuung Wiederbeschaffungszeit', 'lc', pv('s4.lead_cv'), '%'), ('Streuung Bedarf', 'dc', pv('s4.demand_cv'), '%'), ('Kapitalkosten', 'hp', pv('s4.holding_pct'), '% p. a.')])
    ws['A9'] = 'Artikel gesamt (Annahme)'; ws['B9'] = '=' + SA('s4', 'items'); ws['A10'] = 'lognormal s² Bedarf'; ws['B10'] = '=LN(1+(B7/100)^2)'; ws['A11'] = 'lognormal s² Wiederbeschaffung'; ws['B11'] = '=LN(1+(B6/100)^2)'
    # Klassen
    head(ws, 13, ['Teileklasse', 'Anteil Artikel %', 'Bedarf je Tag', 'Stückkosten €', 'Umsatzanteil %', 'Artikel (Stück)'])
    for i in range(4):
        r = 14 + i
        for j, cl in enumerate('ABCDE'): ws.cell(r, 1 + j, f'=sim_sku!{cl}{i+2}')
        ws.cell(r, 6, f'=$B$9*B{r}/100')
    # Kurven je Klasse
    nK = len(KS)
    head(ws, 20, ['Servicegrad % je Klasse und Faktor k →'] + KS)
    head(ws, 27, ['Ø Lagerbestand je Artikel (Stück) →'] + KS)
    head(ws, 34, ['Lagerwert der Klasse (Mio. €) →'] + KS)
    for i in range(4):
        base = 4 + i * (2 + 3 * nK); xc, ac = CL(base), CL(base + 1)
        for j in range(nK):
            sc = CL(base + 2 + 3 * j + 1); oc = CL(base + 2 + 3 * j + 2)
            r1 = 21 + i; ws.cell(r1, 1, f'=A{14+i}'); ws.cell(27 + 1 + i, 1, f'=A{14+i}'); ws.cell(34 + 1 + i, 1, f'=A{14+i}')
            ws.cell(r1, 2 + j, f"=SUM(Rechn_Bestand!{sc}$6:{sc}${5+D4})/SUM(Rechn_Bestand!{xc}$6:{xc}${5+D4})*100").number_format = '0.0'
            ws.cell(28 + i, 2 + j, f"=AVERAGE(Rechn_Bestand!{oc}$6:{oc}${5+D4})").number_format = '0.0'
            ws.cell(35 + i, 2 + j, f'={CL(2+j)}{28+i}*$F${14+i}*$D${14+i}/1000000').number_format = '0.00'
    # gierige Verteilung
    T0 = 44; head(ws, T0 - 1, ['Schritt', 'Stufe A', 'Stufe B', 'Stufe C', 'Stufe D', 'Servicegrad %', 'Lagerwert (Mio. €)', 'Nutzen/Kosten A', 'Nutzen/Kosten B', 'Nutzen/Kosten C', 'Nutzen/Kosten D', 'nächste Klasse', 'Ziel erreicht'])
    ws.cell(T0 - 2, 1, 'Zuteilung: Der Sicherheitsfaktor wird dort erhöht, wo je zusätzlichem Kapital am meisten Servicegrad entsteht, bis das Ziel erreicht ist (wie im Dashboard).').font = BOLD
    steps = 4 * (nK - 1) + 1
    for s in range(steps):
        r = T0 + s; ws.cell(r, 1, s)
        for i in range(4):
            cc = CL(2 + i)
            ws.cell(r, 2 + i, 0 if s == 0 else f'={cc}{r-1}+IF(AND($M{r-1}=0,$L{r-1}={i+1}),1,0)')
        ws.cell(r, 6, f'=(INDEX($B$21:$J$21,B{r}+1)*$E$14+INDEX($B$22:$J$22,C{r}+1)*$E$15+INDEX($B$23:$J$23,D{r}+1)*$E$16+INDEX($B$24:$J$24,E{r}+1)*$E$17)/SUM($E$14:$E$17)').number_format = '0.00'
        ws.cell(r, 7, f'=INDEX($B$35:$J$35,B{r}+1)+INDEX($B$36:$J$36,C{r}+1)+INDEX($B$37:$J$37,D{r}+1)+INDEX($B$38:$J$38,E{r}+1)').number_format = '0.00'
        for i in range(4):
            idx = f'{CL(2+i)}{r}'; fr = 21 + i; vr = 35 + i
            df = f'(INDEX($B${fr}:$J${fr},{idx}+2)-INDEX($B${fr}:$J${fr},{idx}+1))*$E${14+i}'; di = f'(INDEX($B${vr}:$J${vr},{idx}+2)-INDEX($B${vr}:$J${vr},{idx}+1))'
            ws.cell(r, 8 + i, f'=IF({idx}>={nK-1},-1,IF({di}>0.000000001,{df}/{di},IF({df}>0,1E9,-1)))').number_format = '0.00'
        ws.cell(r, 12, f'=MATCH(MAX(H{r}:K{r}),H{r}:K{r},0)'); ws.cell(r, 13, f'=IF(F{r}>=$B$4,1,0)')
    END = T0 + steps - 1
    # gleicher Faktor für alle
    U0 = END + 4; head(ws, U0 - 1, ['Faktor k (für alle Klassen gleich)', 'Servicegrad %', 'Lagerwert (Mio. €)', 'Lagerwert, wenn Ziel erreicht'])
    for j in range(nK):
        r = U0 + j; ws.cell(r, 1, KS[j]); ws.cell(r, 2, f'=SUMPRODUCT({CL(2+j)}21:{CL(2+j)}24,$E$14:$E$17)/SUM($E$14:$E$17)').number_format = '0.00'; ws.cell(r, 3, f'=SUM({CL(2+j)}35:{CL(2+j)}38)').number_format = '0.00'; ws.cell(r, 4, f'=IF(B{r}>=$B$4,C{r},1E9)')
    UE = U0 + nK - 1
    # Ergebnisse
    ws['H4'] = 'Ergebnis'; ws['H4'].font = BOLD
    res = [('Servicegrad (umsatzgewichtet)', f'=F{END}', '0.0" %"'), ('Gebundenes Kapital (Mio. €)', f'=G{END}', '0.00'), ('Kapitalkosten p. a. (Mio. €)', f'=G{END}*B8/100', '0.00'),
           ('Gleicher Faktor für alle: Lagerwert (Mio. €)', f'=IF(MIN(D{U0}:D{UE})>=1E9,C{UE},MIN(D{U0}:D{UE}))', '0.00'), ('Einsparung gegenüber gleichem Faktor für alle (Mio. €)', '=I8-I6', '0.00')]
    for i, (a, f, nf) in enumerate(res): ws.cell(5 + i, 8, a); c = ws.cell(5 + i, 9, f); c.number_format = nf; c.font = BOLD
    # Ergebnistabelle je Klasse
    head(ws, 12, ['Teileklasse (Ergebnis)', 'Sicherheitsfaktor', 'Servicegrad %', 'Lagerwert (Mio. €)'], col=8)
    for i in range(4):
        r = 13 + i; ws.cell(r, 8, f'=A{14+i}'); ws.cell(r, 9, f'=INDEX($B$20:$J$20,1,INDEX($B${END}:$E${END},{i+1})+1)'); ws.cell(r, 10, f'=INDEX($B${21+i}:$J${21+i},INDEX($B${END}:$E${END},{i+1})+1)').number_format = '0.0'; ws.cell(r, 11, f'=INDEX($B${35+i}:$J${35+i},INDEX($B${END}:$E${END},{i+1})+1)').number_format = '0.00'
    widths(ws, {'A': 46, 'B': 14, 'H': 44, 'I': 14}); [ws.column_dimensions.__getitem__(CL(i)).__setattr__('width', 13) for i in range(3, 8)]
    # ---- Rechenblatt
    rc['A1'] = 'Rechenblatt zu Sim_Bestand (nicht ändern): Tagesrechnung je Klasse und Sicherheitsfaktor. Zufallszahlen fest.'; rc['A1'].font = BOLD
    rnd = random.Random(20261104)
    head(rc, 5, ['Tag', 'z Bedarf', 'z Wiederbeschaffung'])
    M = 'Sim_Bestand!'
    for t in range(1, D4 + 1):
        r = 5 + t; rc.cell(r, 1, t); rc.cell(r, 2, round(rnd.gauss(0, 1), 5)); rc.cell(r, 3, round(rnd.gauss(0, 1), 5))
    for i in range(4):
        base = 4 + i * (2 + 3 * nK); xc, ac = CL(base), CL(base + 1)
        rc.cell(1, base, f'={M}A{14+i}'); rc.cell(2, base, 'Bedarf je Tag:'); rc.cell(2, base + 1, f'={M}C{14+i}')
        head(rc, 5, ['Bedarf x', 'Ankunftstag'], col=base)
        d = f'{M}$C${14+i}'
        for t in range(1, D4 + 1):
            r = 5 + t
            rc.cell(r, base, f'={d}*EXP(SQRT({M}$B$10)*$B{r}-{M}$B$10/2)'); rc.cell(r, base + 1, f'=$A{r}+MAX(1,ROUND({M}$B$5*EXP(SQRT({M}$B$11)*$C{r}-{M}$B$11/2),0))')
        for j in range(nK):
            c0 = base + 2 + 3 * j; ar, sc, oc = CL(c0), CL(c0 + 1), CL(c0 + 2)
            rc.cell(2, c0, 'k ='); rc.cell(2, c0 + 1, KS[j]); rc.cell(3, c0, 'Zielbestand S'); rc.cell(3, c0 + 1, f'={d}*{M}$B$5+{CL(c0+1)}2*SQRT({M}$B$5*({d}*{M}$B$7/100)^2+({d}*{M}$B$5*{M}$B$6/100)^2)')
            head(rc, 5, ['Zugang', 'Verkauf', 'Bestand'], col=c0)
            S = f'${CL(c0+1)}$3'
            for t in range(1, D4 + 1):
                r = 5 + t
                if t == 1:
                    rc.cell(r, c0, 0); rc.cell(r, c0 + 1, f'=MIN({S},{xc}{r})'); rc.cell(r, c0 + 2, f'={S}-{sc}{r}')
                else:
                    rc.cell(r, c0, f'=SUMIFS({sc}$6:{sc}{r-1},{ac}$6:{ac}{r-1},$A{r})'); rc.cell(r, c0 + 1, f'=MIN({oc}{r-1}+{ar}{r},{xc}{r})'); rc.cell(r, c0 + 2, f'={oc}{r-1}+{ar}{r}-{sc}{r}')
    # Sim_Bestand ruft die Rechenblatt-Spalten über Blattnamen, daher Blattname Rechn_Bestand fest
    rc.sheet_properties.tabColor = 'C0504D'

# ============================================================ Simulation 6: Garantie und Rückruf
N6 = 2000
def s6(wb):
    ws = wb.create_sheet('Sim_Garantie'); ws['A1'] = 'Simulation 6: Garantie und Rückruf – Spannweite der Jahreskosten (' + f'{N6:,}'.replace(',', '.') + ' feste Zufallsläufe)'; ws['A1'].font = TITLE
    ws['A2'] = 'Wie im Dashboard: Reklamationsrate schwankt, seltener systemischer Serienfehler, seltener Rückruf; Kosten je Fall lognormal. Die Zufallszahlen sind fest (Spalten A bis F ab Zeile 24); das Dashboard rechnet mit 4.000 Läufen, die Werte weichen deshalb leicht ab. Gelbe Zellen sind Eingaben.'
    inputs(ws, 4, [('Fahrzeugbestand', 'v', pv('s6.vehicles_k'), 'Tsd.'), ('Reklamationen je 1.000 Fahrzeuge', 'c', pv('s6.claims_1000'), ''), ('Kosten je Reklamation', 'k', pv('s6.cost_claim'), '€'), ('Streuung Kosten je Fall', 'sv', pv('s6.severity_cv'), '%'), ('Wahrscheinlichkeit Rückruf p. a.', 'rp', pv('s6.recall_prob'), '%'), ('Rückruf: betroffene Fahrzeuge', 'rv', pv('s6.recall_veh_k'), 'Tsd.'), ('Rückruf: Kosten je Fahrzeug', 'rk', pv('s6.recall_cost'), '€'), ('Wahrscheinlichkeit Serienfehler p. a.', 'sp', pv('s6.systemic_prob'), '%')])
    ws['A12'] = 'Schwankung Reklamationsrate (Annahme)'; ws['B12'] = '=' + SA('s6', 'base_cv_pct'); ws['C12'] = '%'
    ws['A13'] = 'Faktor Serienfehler (Annahme)'; ws['B13'] = '=' + SA('s6', 'systemic_mult'); ws['A14'] = 'Streuung Extremfälle (Annahme)'; ws['B14'] = '=' + SA('s6', 'tail_cv')
    ws['A15'] = 'lognormal s²'; ws['B15'] = '=LN(1+B14^2)'; ws['A16'] = 'Erwartete Reklamationen je Jahr'; ws['B16'] = '=B4*B5'; ws['B16'].number_format = '#,##0'
    N0 = 24; E = N0 + N6 - 1
    head(ws, N0 - 1, ['z Rate', 'u Serienfehler', 'z Faktor', 'z Kosten', 'u Rückruf', 'z Rückruf', 'Reklamationen', 'Serienfehler (1=ja)', 'Faktor', 'Fälle', 'Kosten laufend (k€)', 'Rückruf (1=ja)', 'Rückrufkosten (k€)', 'Gesamt (Mio. €)', 'davon laufend (Mio. €)', 'davon Rückruf (Mio. €)', 'davon Serienfehler (Mio. €)'])
    rnd = random.Random(20261105)
    for i in range(N6):
        r = N0 + i
        for j in range(6): ws.cell(r, 1 + j, round(rnd.random() if j in (1, 4) else rnd.gauss(0, 1), 5))
        ws.cell(r, 7, f'=$B$16*MAX(0.3,1+$B$12/100*A{r})'); ws.cell(r, 8, f'=IF(B{r}<$B$11/100,1,0)')
        ws.cell(r, 9, f'=IF(H{r}=1,$B$13*EXP(SQRT($B$15)*C{r}-$B$15/2),1)'); ws.cell(r, 10, f'=G{r}*I{r}')
        ws.cell(r, 11, f'=J{r}*$B$6*MAX(0.5,1+($B$7/100)/SQRT(MAX(1,J{r}))*D{r})/1000'); ws.cell(r, 12, f'=IF(E{r}<$B$8/100,1,0)')
        ws.cell(r, 13, f'=IF(L{r}=1,$B$9*$B$10*EXP(SQRT($B$15)*F{r}-$B$15/2),0)'); ws.cell(r, 14, f'=(K{r}+M{r})/1000'); ws.cell(r, 15, f'=G{r}*$B$6/1000000'); ws.cell(r, 16, f'=M{r}/1000')
        ws.cell(r, 17, f'=IF(H{r}=1,(K{r}-G{r}*$B$6/1000)/1000,0)')
        for c in (7, 10, 11, 13): ws.cell(r, c).number_format = '#,##0'
        for c in (14, 15, 16, 17): ws.cell(r, c).number_format = '0.00'
    rg = f'$N${N0}:$N${E}'
    ws['E4'] = 'Ergebnis'; ws['E4'].font = BOLD
    res = [('Erwartung (Mio. €)', f'=AVERAGE({rg})', '0.0'), ('P50 mittlerer Fall (Mio. €)', f'=PERCENTILE({rg},0.5)', '0.0'), ('P90 (Mio. €)', f'=PERCENTILE({rg},0.9)', '0.0'), ('P99 (Mio. €)', f'=PERCENTILE({rg},0.99)', '0.0'),
           ('Rückruf-Anteil im Risikoschwanz (%)', f'=IFERROR(SUMIF({rg},">"&G7,$P${N0}:$P${E})/SUMIF({rg},">"&G7,{rg})*100,0)', '0'), ('Reserve P90 über Erwartung (Mio. €)', '=G7-G5', '0.0'),
           ('Nur laufende Reklamationen (Mittel, Mio. €)', f'=AVERAGE($O${N0}:$O${E})', '0.0'), ('Mit Rückruf (nur Läufe mit Rückruf, Mio. €)', f'=IFERROR(AVERAGEIF($L${N0}:$L${E},1,{rg}),0)', '0.0'), ('Mit Serienfehler (nur diese Läufe, Mio. €)', f'=IFERROR(AVERAGEIF($H${N0}:$H${E},1,{rg}),0)', '0.0')]
    for i, (a, f, nf) in enumerate(res): ws.cell(5 + i, 5, a); c = ws.cell(5 + i, 7, f); c.number_format = nf; c.font = BOLD
    # Verteilung (Histogramm)
    ws['I4'] = 'Verteilung der Jahreskosten'; ws['I4'].font = BOLD; head(ws, 5, ['von (Mio. €)', 'bis', 'Läufe'], col=9)
    for k in range(12):
        r = 6 + k; ws.cell(r, 9, f'=ROUND(MIN({rg})+(MAX({rg})-MIN({rg}))*{k}/12,1)'); ws.cell(r, 10, f'=ROUND(MIN({rg})+(MAX({rg})-MIN({rg}))*{k+1}/12,1)')
        ws.cell(r, 11, f'=COUNTIFS({rg},">="&I{r},{rg},"<"&J{r})' if k < 11 else f'=COUNTIFS({rg},">="&I{r})')
    ch = BarChart(); ch.type = 'col'; ch.title = 'Verteilung der Jahreskosten (Mio. €)'; ch.height = 7; ch.width = 14; ch.add_data(Reference(ws, min_col=11, min_row=5, max_row=17), titles_from_data=True); ch.set_categories(Reference(ws, min_col=9, min_row=6, max_row=17)); ch.legend = None; ws.add_chart(ch, 'M3')
    widths(ws, {'A': 40, 'E': 46}); [ws.column_dimensions.__getitem__(CL(i)).__setattr__('width', 13) for i in range(2, 18) if i != 5]

# ============================================================ Simulation 7: Werkstatt-Kapazität
NJ, TM, LM = 1100, 16, 14   # Aufträge (Zeilen), Techniker, Hebebühnen (Höchstwerte der Rechenblätter)
PROF = [0.6, 1, 1.3, 1.2, 0.8, 0.9, 1.2, 1.1, 0.7]
SCEN7 = [('Ausgangslage', 0, 0, 0), ('2 Techniker mehr', 2, 0, 0), ('2 Hochvolt-Techniker mehr (mit)', 2, 2, 0), ('2 Hebebühnen mehr', 0, 0, 2)]
def s7(wb):
    ws = wb.create_sheet('Sim_Werkstatt'); ws['A1'] = 'Simulation 7: Werkstatt-Kapazität – Wartezeit und Auslastung (feste Zufallszahlen)'; ws['A1'].font = TITLE
    ws['A2'] = ('Zwanzig Arbeitstage mit zufälligen Aufträgen (Poisson mit Tagesprofil, feste Zufallszahlen), Dauer lognormal, Hochvolt-Aufträge nur durch zertifizierte Techniker, Hebebühne je Auftrag (Rechenblätter Rechn_W1 bis Rechn_W4, eines je Szenario). '
                'Grenzen der Rechenblätter: bis ' + str(TM - 2) + ' Techniker, ' + str(LM - 2) + ' Hebebühnen und etwa ' + str(NJ // 20) + ' Aufträge je Tag. Das Dashboard würfelt mit anderen Zufallszahlen, die Werte weichen deshalb leicht ab. Gelbe Zellen sind Eingaben.')
    inputs(ws, 4, [('Techniker', 't', pv('s7.techs'), ''), ('davon Hochvolt-zertifiziert', 'h', pv('s7.hv_techs'), ''), ('Hebebühnen', 'l', pv('s7.lifts'), ''), ('Aufträge je Tag', 'a', pv('s7.arrivals'), ''), ('Anteil Hochvolt-Aufträge', 'hs', pv('s7.hv_share'), '%'), ('Ø Dauer je Auftrag', 'j', pv('s7.job_h'), 'Std.')])
    ws['A10'] = 'Arbeitstage (Annahme)'; ws['B10'] = '=' + SA('s7', 'days'); ws['A11'] = 'Beginn (Uhr)'; ws['B11'] = '=' + SA('s7', 'open_h'); ws['A12'] = 'Ende (Uhr)'; ws['B12'] = '=' + SA('s7', 'close_h')
    ws['A13'] = 'Faktor Dauer Hochvolt (Annahme)'; ws['B13'] = '=' + SA('s7', 'hv_job_factor'); ws['A14'] = 'Streuung Dauer (Annahme)'; ws['B14'] = '=' + SA('s7', 'job_cv'); ws['A15'] = 'Längster Auftrag (Std., Annahme)'; ws['B15'] = '=' + SA('s7', 'max_job_h')
    ws['A16'] = 'lognormal s²'; ws['B16'] = '=LN(1+B14^2)'
    ws['A17'] = 'Prüfung Grenzen'; ws['B17'] = f'=IF(AND(B4<={TM-2},B6<={LM-2},B7*B10<={NJ-60}),"in Ordnung","Regler zu hoch für die Rechenblätter")'
    head(ws, 19, ['Stunde', 'Gewicht', 'Anteil kumuliert (Beginn)', 'Anteil']);
    for k, p in enumerate(PROF): r = 20 + k; ws.cell(r, 1, f'=B11+{k}'); ws.cell(r, 2, p); ws.cell(r, 3, 0 if k == 0 else f'=C{r-1}+D{r-1}'); ws.cell(r, 4, f'=B{r}/SUM($B$20:$B$28)')
    # Szenarien-Tabelle
    head(ws, 31, ['Szenario', 'Ø Wartezeit (Std.)', 'P90 Wartezeit (Std.)', 'Auslastung %', 'Aufträge über 8 Std. Wartezeit %', 'Aufträge je Tag', 'Aufträge', 'Techniker', 'Hochvolt', 'Hebebühnen'])
    for s, (nm, dt_, dh, dl) in enumerate(SCEN7):
        r = 32 + s; sh = f'Rechn_W{s+1}!'
        ws.cell(r, 1, nm); ws.cell(r, 2, f'={sh}$B$3'); ws.cell(r, 3, f'={sh}$B$4'); ws.cell(r, 4, f'={sh}$B$5'); ws.cell(r, 5, f'={sh}$B$6'); ws.cell(r, 6, f'={sh}$B$7'); ws.cell(r, 7, f'={sh}$B$8')
        ws.cell(r, 8, f'={sh}$F$2'); ws.cell(r, 9, f'={sh}$F$3'); ws.cell(r, 10, f'={sh}$F$4')
        for c in (2, 3, 6): ws.cell(r, c).number_format = '0.0'
        ws.cell(r, 4).number_format = '0.0'; ws.cell(r, 5).number_format = '0.0'
    ws['A37'] = 'Ergebnis der Ausgangslage'; ws['A37'].font = BOLD
    for i, (a, f, nf) in enumerate([('Ø Wartezeit bis Arbeitsbeginn (Std.)', '=B32', '0.0'), ('P90 Wartezeit (Std.)', '=C32', '0.0'), ('Auslastung Techniker (%)', '=D32', '0'), ('Aufträge mit über 8 Std. Wartezeit (%)', '=E32', '0.0'), ('Aufträge je Tag', '=F32', '0.0')]):
        ws.cell(38 + i, 1, a); c = ws.cell(38 + i, 2, f); c.number_format = nf; c.font = BOLD
    # Wartezeit nach Ankunftsstunde
    head(ws, 45, ['Ankunftsstunde', 'Ø Wartezeit (Std.)'])
    for k in range(9):
        r = 46 + k; ws.cell(r, 1, f'=A{20+k}'); ws.cell(r, 2, f'=IFERROR(AVERAGEIF(Rechn_W1!$H$12:$H${11+NJ},A{r},Rechn_W1!$T$12:$T${11+NJ}),0)').number_format = '0.0'
    ch = BarChart(); ch.type = 'col'; ch.title = 'Ø Wartezeit nach Ankunftsstunde (Std.)'; ch.height = 7; ch.width = 14; ch.legend = None; ch.add_data(Reference(ws, min_col=2, min_row=45, max_row=54), titles_from_data=True); ch.set_categories(Reference(ws, min_col=1, min_row=46, max_row=54)); ws.add_chart(ch, 'L4')
    widths(ws, {'A': 42, 'B': 16, 'C': 16, 'D': 14, 'E': 18}); [ws.column_dimensions.__getitem__(CL(i)).__setattr__('width', 13) for i in range(6, 11)]
    rnd = random.Random(20261106); E_ = [round(-__import__('math').log(1 - rnd.random()), 5) for _ in range(NJ)]; UH = [round(rnd.random(), 5) for _ in range(NJ)]; ZD = [round(rnd.gauss(0, 1), 5) for _ in range(NJ)]
    for s, (nm, dt_, dh, dl) in enumerate(SCEN7): _calc7(wb, s, nm, dt_, dh, dl, E_, UH, ZD)

def _calc7(wb, s, nm, dT, dH, dL, E_, UH, ZD):
    rc = wb.create_sheet(f'Rechn_W{s+1}'); M = 'Sim_Werkstatt!'; rc.sheet_properties.tabColor = 'C0504D'
    rc['A1'] = f'Rechenblatt Szenario {s+1}: {nm} (nicht ändern)'; rc['A1'].font = BOLD
    for i, (a, f, nf) in enumerate([('Ø Wartezeit (Std.)', '=AVERAGE(T12:T%d)' % (11 + NJ), '0.00'), ('P90 Wartezeit (Std.)', '=PERCENTILE(T12:T%d,0.9)' % (11 + NJ), '0.00'), ('Auslastung %', '=SUM(U12:U%d)/(F2*(%s$B$12-%s$B$11)*%s$B$10)*100' % (11 + NJ, M, M, M), '0.0'), ('Aufträge über 8 Std. %', '=COUNTIF(T12:T%d,">8")/COUNT(T12:T%d)*100' % (11 + NJ, 11 + NJ), '0.0'), ('Aufträge je Tag', '=SUM(E12:E%d)/%s$B$10' % (11 + NJ, M), '0.0'), ('Aufträge', '=SUM(E12:E%d)' % (11 + NJ), '0')]):
        rc.cell(3 + i, 1, a); rc.cell(3 + i, 2, f).number_format = nf
    rc['E2'] = 'Techniker'; rc['F2'] = f'=MIN({M}$B$4+{dT},{TM})'; rc['E3'] = 'Hochvolt'; rc['F3'] = f'=MIN({M}$B$5+{dH},F2)'; rc['E4'] = 'Hebebühnen'; rc['F4'] = f'=MIN({M}$B$6+{dL},{LM})'
    cols = ['i', 'E', 'cum', 'y', 'act', 'd', 'f', 'hi', 't', 'hv', 'dur', 'mHV', 'mNH', 'ft', 'tidx', 'ml', 'lidx', 'raw', 'start', 'end', 'wait', 'work', 'ok', 'uh', 'zd']
    # feste Spalten (Buchstaben): A i, B E, C cum, D y, E act, F day, G frac, H hour(Uhr), I t, J hv, K dur, L mHV, M mNH, N ft, O tidx, P ml, Q lidx, R raw, S start, T wait, U work, V end, W ok, X uh, Y zd
    head(rc, 11, ['i', 'Exp(1)', 'Summe', 'Tag (stetig)', 'aktiv', 'Tag', 'Anteil im Tag', 'Ankunftsstunde', 'Ankunft (Std.)', 'Hochvolt', 'Dauer', 'frei HV', 'frei übrige', 'gewählt frei', 'Techniker Nr.', 'frei Hebebühne', 'Hebebühne Nr.', 'Start roh', 'Start', 'Wartezeit', 'Arbeit', 'Ende', 'bearbeitet', 'u HV', 'z Dauer'])
    ts, ls = 26, 26 + TM   # erste Spalte Technikerzustand = Z (26), Hebebühnen danach
    head(rc, 11, [f'Tech {k+1}' for k in range(TM)] + [f'Lift {k+1}' for k in range(LM)], col=ts)
    T = '$F$2'; HV = '$F$3'; L = '$F$4'; A_ = f'{M}$B$7'; DAYS = f'{M}$B$10'; OP = f'{M}$B$11'; CL_ = f'{M}$B$12'
    # Anfangszustand Zeile 12 ist erster Auftrag; Zeile 10 = Ausgangszustand
    for k in range(TM): rc.cell(10, ts + k, f'=IF({k+1}<={T},0,1E9)')
    for k in range(LM): rc.cell(10, ls + k, f'=IF({k+1}<={L},0,1E9)')
    rc.cell(10, 1, 'Anfangszustand')
    tr = lambda r: f'${CL(ts)}{r}:${CL(ts+TM-1)}{r}'; lr = lambda r: f'${CL(ls)}{r}:${CL(ls+LM-1)}{r}'
    for n in range(NJ):
        r = 12 + n; p = 11 if n == 0 else r - 1; sp = 10 if n == 0 else r - 1
        rc.cell(r, 1, n + 1); rc.cell(r, 2, E_[n]); rc.cell(r, 24, UH[n]); rc.cell(r, 25, ZD[n])
        rc.cell(r, 3, f'=B{r}' if n == 0 else f'=C{r-1}+B{r}'); rc.cell(r, 4, f'=C{r}/{A_}'); rc.cell(r, 5, f'=IF(D{r}<{DAYS},1,0)'); rc.cell(r, 6, f'=INT(D{r})'); rc.cell(r, 7, f'=D{r}-F{r}')
        rc.cell(r, 8, f'={OP}+MATCH(G{r},{M}$C$20:$C$28,1)-1')
        rc.cell(r, 9, f'=F{r}*24+H{r}+(G{r}-INDEX({M}$C$20:$C$28,H{r}-{OP}+1))/INDEX({M}$D$20:$D$28,H{r}-{OP}+1)')
        rc.cell(r, 10, f'=IF(X{r}<{M}$B$8/100,1,0)'); rc.cell(r, 11, f'=MIN({M}$B$15,{M}$B$9*IF(J{r}=1,{M}$B$13,1)*EXP(SQRT({M}$B$16)*Y{r}-{M}$B$16/2))')
        st = tr(sp); sl = lr(sp)
        rc.cell(r, 12, f'=IF({HV}>0,MIN(INDEX({st},1):INDEX({st},{HV})),1E9)'); rc.cell(r, 13, f'=IF({T}>{HV},MIN(INDEX({st},{HV}+1):INDEX({st},{T})),1E9)')
        rc.cell(r, 14, f'=IF(J{r}=1,L{r},MIN(L{r},M{r}))')
        rc.cell(r, 15, f'=IF(AND(J{r}=1,{HV}=0),0,IF(J{r}=1,MATCH(N{r},INDEX({st},1):INDEX({st},{HV}),0),IF(M{r}<=L{r},{HV}+MATCH(M{r},INDEX({st},{HV}+1):INDEX({st},{T}),0),MATCH(L{r},INDEX({st},1):INDEX({st},{HV}),0))))')
        rc.cell(r, 16, f'=MIN(INDEX({sl},1):INDEX({sl},{L}))'); rc.cell(r, 17, f'=MATCH(P{r},INDEX({sl},1):INDEX({sl},{L}),0)')
        rc.cell(r, 18, f'=MAX(I{r},N{r},P{r})'); rc.cell(r, 19, f'=IF(R{r}-INT(R{r}/24)*24<{OP},INT(R{r}/24)*24+{OP},IF(R{r}-INT(R{r}/24)*24>={CL_},(INT(R{r}/24)+1)*24+{OP},R{r}))')
        rc.cell(r, 22, f'=IF(K{r}<=INT(S{r}/24)*24+{CL_}-S{r},S{r}+K{r},(INT(S{r}/24)+1)*24+{OP}+K{r}-(INT(S{r}/24)*24+{CL_}-S{r}))')
        rc.cell(r, 23, f'=IF(AND(E{r}=1,O{r}>0),1,0)')
        rc.cell(r, 20, f'=IF(E{r}=1,IF(O{r}=0,99,MAX(0,S{r}-I{r}-INT((S{r}-I{r})/24)*15)),"")'); rc.cell(r, 21, f'=IF(W{r}=1,K{r},0)')
        for k in range(TM): rc.cell(r, ts + k, f'=IF(AND($W{r}=1,$O{r}={k+1}),$V{r},{CL(ts+k)}{sp})')
        for k in range(LM): rc.cell(r, ls + k, f'=IF(AND($W{r}=1,$Q{r}={k+1}),$V{r},{CL(ls+k)}{sp})')
        for c in (4, 7, 9, 11, 18, 19, 20, 22): rc.cell(r, c).number_format = '0.00'
    rc.freeze_panes = 'B12'

# ============================================================ Simulation 8: Maßnahmen vorher bewerten
N8 = 2000
def s8(wb):
    ws = wb.create_sheet('Sim_Programme'); ws['A1'] = 'Simulation 8: Maßnahmen vorher bewerten – Nutzen, Amortisation, Gewinnwahrscheinlichkeit (' + f'{N8:,}'.replace(',', '.') + ' feste Zufallsläufe)'; ws['A1'].font = TITLE
    ws['A2'] = 'Wirkung, Teilnahme und Kosten sind unsicher (Normal- bzw. Schwankung ±12 %). Nutzen = Wirkung × Teilnahme × Umsatz je Prozentpunkt × Marge, mit Anlaufphase. Programmwerte aus dem Datenblatt sim_programs (mit * markiert: Annahme, kein Pilot). Zufallszahlen fest (Spalten A bis C ab Zeile 40); das Dashboard rechnet mit 2.000 Läufen und anderen Zufallszahlen, die Werte weichen deshalb leicht ab. Gelbe Zellen sind Eingaben.'
    ws['A4'] = 'Programm (Kennung)'; ws['B4'] = 'P1'; ws['B4'].fill = INP; dv = DataValidation(type='list', formula1='=sim_programs!$A$2:$A$6'); ws.add_data_validation(dv); dv.add('B4')
    inputs(ws, 5, [('Teilnahme', 'u', pv('s8.uptake'), '%'), ('Zeitraum', 'h', pv('s8.horizon'), 'Monate'), ('Händler', 'd', pv('s8.dealers'), ''), ('Kosten gegenüber Plan', 'c', pv('s8.cost_mult'), '%')])
    ws['A9'] = 'Bezugsgröße Händler (Annahme)'; ws['B9'] = '=' + SA('s8', 'scale_dealers'); ws['A10'] = 'Skalierung'; ws['B10'] = '=B7/B9'
    names = ['Name', 'Kennzahl', 'Wirkung (Pkt.)', 'Streuung Wirkung', 'Kosten (k€)', 'Anlaufmonate', 'Umsatz je Pkt. (k€)', 'Marge %', 'Quelle']
    for i, nm in enumerate(names): ws.cell(12 + i, 1, nm); ws.cell(12 + i, 2, f'=INDEX(sim_programs!${CL(2+i)}$2:${CL(2+i)}$6,MATCH($B$4,sim_programs!$A$2:$A$6,0))')
    ws['A22'] = 'Nutzen je Wirkungseinheit (k€ p. a.)'; ws['B22'] = '=B18/12*B10*B19/100'
    ws['A23'] = 'Anlauf-Summe bis Monat (Zeitraum)'; ws['B23'] = '=IF(B6<=B17,B6*(B6+1)/(2*B17),(B17+1)/2+B6-B17)'
    chk = [3, 6, 12, 24]; ws['A24'] = 'Prüfmonate für die Spannweite'
    for k, m in enumerate(chk): c = ws.cell(24, 2 + k, m); c.fill = INP
    ws['A25'] = 'Anlauf-Summe bis Prüfmonat'
    for k in range(4): ws.cell(25, 2 + k, f'=IF({CL(2+k)}24<=$B$17,{CL(2+k)}24*({CL(2+k)}24+1)/(2*$B$17),($B$17+1)/2+{CL(2+k)}24-$B$17)')
    N0 = 40; E = N0 + N8 - 1; rg = lambda c: f'${c}${N0}:${c}${E}'
    head(ws, N0 - 1, ['z Wirkung', 'z Teilnahme', 'z Kosten', 'Wirkung', 'Teilnahme', 'Kosten (k€)', 'Nutzen je Anlaufeinheit (k€)', 'Ergebnis nach Zeitraum (k€)', 'Rendite', 'Amortisation (Monat)', 'Monat 1', 'Monat 2', 'Monat 3', 'Monat 4'])
    ws.cell(N0 - 2, 11, 'Ergebnis nach Prüfmonat (k€)').font = BOLD
    for k in range(4): ws.cell(N0 - 1, 11 + k, f'="Monat "&{CL(2+k)}24')
    rnd = random.Random(20261107)
    for i in range(N8):
        r = N0 + i
        for j in range(3): ws.cell(r, 1 + j, round(rnd.gauss(0, 1), 5))
        ws.cell(r, 4, f'=MAX(0,$B$14+$B$15*A{r})'); ws.cell(r, 5, f'=$B$5/100*MIN(1.2,MAX(0.6,1+0.12*B{r}))'); ws.cell(r, 6, f'=$B$16*$B$8/100*$B$10*MAX(0.7,1+0.12*C{r})')
        ws.cell(r, 7, f'=D{r}*E{r}*$B$22'); ws.cell(r, 8, f'=-F{r}+G{r}*$B$23'); ws.cell(r, 9, f'=H{r}/F{r}')
        ws.cell(r, 10, f'=IF(G{r}<=0,$B$6+1,MIN($B$6+1,MAX(1,IF(F{r}/G{r}<=($B$17+1)/2,CEILING((-1+SQRT(1+8*$B$17*F{r}/G{r}))/2-0.000000001,1),$B$17+CEILING(F{r}/G{r}-($B$17+1)/2-0.000000001,1)))))')
        for k in range(4): ws.cell(r, 11 + k, f'=-F{r}+G{r}*{CL(2+k)}$25')
        for c in (6, 7, 8, 11, 12, 13, 14): ws.cell(r, c).number_format = '#,##0.0'
        ws.cell(r, 9).number_format = '0.00'
    ws['D4'] = 'Ergebnis'; ws['D4'].font = BOLD
    res = [('Nutzen minus Kosten, mittlerer Fall (k€)', f'=PERCENTILE({rg("H")},0.5)', '#,##0'), ('Ungünstiger Fall P10 (k€)', f'=PERCENTILE({rg("H")},0.1)', '#,##0'), ('Günstiger Fall P90 (k€)', f'=PERCENTILE({rg("H")},0.9)', '#,##0'),
           ('Wahrscheinlichkeit, dass es sich lohnt (%)', f'=COUNTIF({rg("H")},">0")/{N8}*100', '0.0'), ('Amortisation (mittlerer Fall, Monat)', f'=IF(PERCENTILE({rg("J")},0.5)>B6,"nicht im Zeitraum",PERCENTILE({rg("J")},0.5))', '0')]
    for i, (a, f, nf) in enumerate(res): ws.cell(5 + i, 4, a); c = ws.cell(5 + i, 7, f); c.number_format = nf; c.font = BOLD
    head(ws, 27, ['Prüfmonat', 'P10 (k€)', 'P50 (k€)', 'P90 (k€)'])
    for k in range(4): r = 28 + k; ws.cell(r, 1, f'={CL(2+k)}24'); [ws.cell(r, 2 + q, f'=PERCENTILE({rg(CL(11+k))},{p})').__setattr__('number_format', '#,##0') for q, p in enumerate((0.1, 0.5, 0.9))]
    # Rangliste aller Programme (gleiche Zufallszahlen)
    ws['D13'] = 'Rangliste aller Programme (Rendite mittlerer Fall)'; ws['D13'].font = BOLD; head(ws, 14, ['Programm', 'Rendite P50 %', 'Ungünstig P10 %', 'Gewinnwahrscheinlichkeit %'], col=4)
    for p in range(5):
        r = 15 + p; pr = f'sim_programs!'; q = p + 2
        ws.cell(r, 4, f'=sim_programs!A{q}&" – "&sim_programs!B{q}&IF(LEFT(sim_programs!J{q},7)="Annahme"," *","")')
        col = CL(20 + p)   # Hilfsspalten T..X
        ws.cell(N0 - 1, 20 + p, f'=sim_programs!A{q}')
        for i in range(N8):
            rr = N0 + i
            cost = f'(sim_programs!$F${q}*$B$8/100*$B$10*MAX(0.7,1+0.12*$C{rr}))'
            gain = f'(MAX(0,sim_programs!$D${q}+sim_programs!$E${q}*$A{rr})*$B$5/100*MIN(1.2,MAX(0.6,1+0.12*$B{rr}))*sim_programs!$H${q}/12*$B$10*sim_programs!$I${q}/100*IF($B$6<=sim_programs!$G${q},$B$6*($B$6+1)/(2*sim_programs!$G${q}),(sim_programs!$G${q}+1)/2+$B$6-sim_programs!$G${q}))'
            ws.cell(rr, 20 + p, f'=({gain}-{cost})/{cost}').number_format = '0.00'
        ws.cell(r, 5, f'=PERCENTILE({col}${N0}:{col}${E},0.5)*100').number_format = '0.0'; ws.cell(r, 6, f'=PERCENTILE({col}${N0}:{col}${E},0.1)*100').number_format = '0'; ws.cell(r, 7, f'=COUNTIF({col}${N0}:{col}${E},">0")/{N8}*100').number_format = '0'
    ws.cell(N0 - 2, 20, 'Rendite je Programm (Hilfsspalten)').font = BOLD
    ws['D21'] = 'Beste Rendite im mittleren Fall:'; ws['G21'] = '=INDEX(D15:D19,MATCH(MAX(E15:E19),E15:E19,0))'
    widths(ws, {'A': 42, 'B': 18, 'D': 48, 'E': 16, 'F': 16, 'G': 22}); [ws.column_dimensions.__getitem__(CL(i)).__setattr__('width', 14) for i in range(8, 20)]

# ============================================================ Simulation 5: Netz und Standorte (deterministisch, ohne Zufall)
def s5(wb):
    from openpyxl.chart import ScatterChart, Series
    ws = wb.create_sheet('Sim_Netz'); rc = wb.create_sheet('Rechn_Netz'); rc.sheet_properties.tabColor = 'C0504D'
    ws['A1'] = 'Simulation 5: Netz und Standorte – Lager dazu, Niederlassungen weniger (Formeln, ohne Zufall)'; ws['A1'].font = TITLE
    ws['A2'] = ('Jede Niederlassung wird vom nächstgelegenen aktiven Lager versorgt (Luftlinie × Straßenfaktor). Lieferzeit = Bearbeitung + Strecke ÷ Geschwindigkeit; Fracht und Fixkosten je Lager. '
                'Lager ein- oder ausschalten: Spalte „Aktiv im Szenario“ (1 = aktiv). Die Ausgangslage sind die Lager, die im Datenblatt sim_hubs aktiv sind. Rechenweg im Blatt Rechn_Netz. Gelbe Zellen sind Eingaben.')
    inputs(ws, 4, [('Niederlassungen schließen (die kleinsten)', 'rp', pv('s5.remove_pct'), '%'), ('Bearbeitung im Lager', 'hh', pv('s5.handling_h'), 'Std.'), ('Geschwindigkeit', 'v', pv('s5.speed_kmh'), 'km/h'), ('Frachtkosten', 'f', pv('s5.freight_eur_km'), '€/km')])
    ws['A8'] = 'Straßenfaktor (Annahme)'; ws['B8'] = '=' + SA('s5', 'road_factor'); ws['A9'] = 'Sendungen je Händler und Woche (Annahme)'; ws['B9'] = '=' + SA('s5', 'shipments_per_dealer_week'); ws['A10'] = 'Händler je Lkw-Bezugsgröße (Annahme)'; ws['B10'] = '=' + SA('s5', 'shipments_scale_dealers')
    ws['A11'] = 'Niederlassungen behalten'; ws['B11'] = '=ROUND(COUNTA(branches!$A$2:$A$201)*(1-B4/100),0)'
    head(ws, 13, ['Lager', 'Breite', 'Länge', 'Fixkosten (k€ p. a.)', 'Aktiv in der Ausgangslage', 'Aktiv im Szenario', 'Niederlassungen', 'Händler', 'Ø Lieferzeit (Std.)'])
    NH = 8
    for j in range(NH):
        r = 14 + j; q = j + 2
        ws.cell(r, 1, f'=sim_hubs!A{q}'); ws.cell(r, 2, f'=sim_hubs!B{q}'); ws.cell(r, 3, f'=sim_hubs!C{q}'); ws.cell(r, 4, f'=sim_hubs!E{q}'); ws.cell(r, 5, f'=sim_hubs!F{q}'); c = ws.cell(r, 6, f'=sim_hubs!F{q}'); c.fill = INP
        ws.cell(r, 7, f'=COUNTIFS(Rechn_Netz!$AG$5:$AG$204,{j+1},Rechn_Netz!$G$5:$G$204,1)'); ws.cell(r, 8, f'=SUMIFS(Rechn_Netz!$C$5:$C$204,Rechn_Netz!$AG$5:$AG$204,{j+1},Rechn_Netz!$G$5:$G$204,1)')
        ws.cell(r, 9, f'=IF(H{r}=0,"–",SUMPRODUCT((Rechn_Netz!$AG$5:$AG$204={j+1})*Rechn_Netz!$G$5:$G$204*Rechn_Netz!$C$5:$C$204*Rechn_Netz!$AI$5:$AI$204)/H{r})').number_format = '0.0'
    dv = DataValidation(type='list', formula1='"0,1"'); ws.add_data_validation(dv); dv.add('F14:F21')
    ws['A22'] = 'Prüfung'; ws['B22'] = '=IF(SUM(F14:F21)=0,"Mindestens ein Lager aktivieren","in Ordnung")'
    # Ergebnisse
    head(ws, 4, ['Kennzahl', 'Szenario', 'Ausgangslage'], col=5)
    R = 'Rechn_Netz!'; rg = lambda c: f'{R}${c}$5:${c}$204'; wsum = f'SUMPRODUCT({rg("G")},{rg("C")})'
    res = [('Ø Bestellung bis Werkstatt (Std.)', f'=SUMPRODUCT({rg("G")},{rg("C")},{rg("AI")})/{wsum}', f'=SUMPRODUCT({rg("G")},{rg("C")},{rg("AJ")})/{wsum}', '0.0'),
           ('P90 Lieferzeit (Std.)', f'=MIN({rg("AM")})', f'=MIN({rg("AO")})', '0.0'),
           ('Frachtkosten (k€ p. a.)', f'=SUMPRODUCT({rg("G")},{rg("AP")})', f'=SUMPRODUCT({rg("G")},{rg("AQ")})', '#,##0'),
           ('Lagerfixkosten (k€ p. a.)', '=SUMPRODUCT(F14:F21,D14:D21)', '=SUMPRODUCT(E14:E21,D14:D21)', '#,##0')]
    for i, (a, f1, f0, nf) in enumerate(res):
        r = 5 + i; ws.cell(r, 5, a); c = ws.cell(r, 6, f1); c.number_format = nf; c.font = BOLD; ws.cell(r, 7, f0).number_format = nf
    ws['E9'] = 'Gesamtkosten (k€ p. a.)'; ws['F9'] = '=F7+F8'; ws['G9'] = '=G7+G8'; ws['F9'].font = BOLD
    for c in ('F9', 'G9'): ws[c].number_format = '#,##0'
    ws['E10'] = 'Veränderung der Gesamtkosten (k€)'; ws['F10'] = '=F9-G9'; ws['F10'].number_format = '+#,##0;-#,##0;0'
    ws['E11'] = 'Niederlassungen / Händler im Szenario'; ws['F11'] = f'=COUNTIF({rg("G")},1)'; ws['G11'] = f'=SUMPRODUCT({rg("G")},{rg("C")})'
    # Rechenblatt
    rc['A1'] = 'Rechenblatt zu Sim_Netz (nicht ändern): Entfernung jeder Niederlassung zu jedem Lager, nächstes aktives Lager, Lieferzeit, Fracht.'; rc['A1'].font = BOLD
    hn = [f'Strecke Lager {j+1}' for j in range(NH)]; pu = [f'Szenario Lager {j+1}' for j in range(NH)]; pb = [f'Basis Lager {j+1}' for j in range(NH)]
    head(rc, 4, ['Kennung', 'Ort', 'Händler', 'Breite', 'Länge', 'Rang', 'behalten'] + hn + pu + pb + ['Strecke Szenario', 'Lager Nr.', 'Strecke Basis', 'Lieferzeit Szenario', 'Lieferzeit Basis', 'Gewicht P90', 'Anzahl ≤ (Szenario)', 'Kandidat P90 Szenario', 'Anzahl ≤ (Basis)', 'Kandidat P90 Basis', 'Fracht Szenario (k€)', 'Fracht Basis (k€)'])
    S = 'Sim_Netz!'
    for n in range(200):
        r = 5 + n; q = n + 2
        rc.cell(r, 1, f'=branches!A{q}'); rc.cell(r, 2, f'=branches!B{q}'); rc.cell(r, 3, f'=branches!H{q}'); rc.cell(r, 4, f'=branches!E{q}'); rc.cell(r, 5, f'=branches!F{q}')
        rc.cell(r, 6, f'=COUNTIF($C$5:$C$204,">"&C{r})+COUNTIF($C$5:C{r},C{r})'); rc.cell(r, 7, f'=IF(F{r}<={S}$B$11,1,0)')
        for j in range(NH):
            hr = 14 + j
            rc.cell(r, 8 + j, f'=SQRT((({S}$C${hr}-E{r})*PI()/180*COS((D{r}+{S}$B${hr})/2*PI()/180))^2+(({S}$B${hr}-D{r})*PI()/180)^2)*6371*{S}$B$8')
            rc.cell(r, 16 + j, f'=IF({S}$F${hr}=1,{CL(8+j)}{r},1E9)'); rc.cell(r, 24 + j, f'=IF({S}$E${hr}=1,{CL(8+j)}{r},1E9)')
        rc.cell(r, 32, f'=MIN(P{r}:W{r})'); rc.cell(r, 33, f'=MATCH(AF{r},P{r}:W{r},0)'); rc.cell(r, 34, f'=MIN(X{r}:AE{r})')
        rc.cell(r, 35, f'={S}$B$5+AF{r}/{S}$B$6'); rc.cell(r, 36, f'={S}$B$5+AH{r}/{S}$B$6')
        rc.cell(r, 37, f'=ROUND(C{r}/5,0)*G{r}')
        for col, tcol in (('AL', 'AI'), ('AN', 'AJ')):
            rc[f'{col}{r}'] = f'=SUMIF(${tcol}$5:${tcol}$204,"<="&{tcol}{r},$AK$5:$AK$204)'
        k0 = '(INT(0.9*(SUM($AK$5:$AK$204)-1))+1)'
        rc[f'AM{r}'] = f'=IF(AND(AK{r}>0,AL{r}>={k0}),AI{r},1E9)'; rc[f'AO{r}'] = f'=IF(AND(AK{r}>0,AN{r}>={k0}),AJ{r},1E9)'
        ship = f'C{r}*{S}$B$9*52/{S}$B$10'
        rc[f'AP{r}'] = f'=AF{r}*{S}$B$7*{ship}/1000'; rc[f'AQ{r}'] = f'=AH{r}*{S}$B$7*{ship}/1000'
    rc.freeze_panes = 'C5'
    # Karte
    sc = ScatterChart(); sc.title = 'Niederlassungen und Lager (Breite gegen Länge)'; sc.style = 13; sc.height = 9; sc.width = 16; sc.x_axis.title = 'Länge'; sc.y_axis.title = 'Breite'
    s1 = Series(Reference(rc, min_col=4, min_row=5, max_row=204), Reference(rc, min_col=5, min_row=5, max_row=204), title='Niederlassungen'); s1.marker.symbol = 'circle'; s1.marker.size = 4; s1.graphicalProperties.line.noFill = True
    s2 = Series(Reference(ws, min_col=2, min_row=14, max_row=21), Reference(ws, min_col=3, min_row=14, max_row=21), title='Lager'); s2.marker.symbol = 'square'; s2.marker.size = 9; s2.graphicalProperties.line.noFill = True
    sc.series.append(s1); sc.series.append(s2); ws.add_chart(sc, 'K13')
    widths(ws, {'A': 44, 'B': 14, 'C': 12, 'D': 18, 'E': 40, 'F': 16, 'G': 16, 'H': 12, 'I': 18})
