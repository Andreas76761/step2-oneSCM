"""Händler-Rankings im Excel-Template: Blatt R_Ranking (Ranking je Register, Händler-Steckbrief) und Rechenblatt Rechn_Ranking."""
from lib import *
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.styles import Font
# (Register, Datensatz, [(Spalte, Bezeichnung, höher=besser, Ziel)]) – die erste Kennzahl ist die Ranggröße im Dashboard
RK = [
 ('Market Operation', 'mo_dealer', [('revenue_k', 'Umsatz (12 Monate, k€)', 1, None), ('orders_12m', 'Aufträge', 1, None), ('aov_eur', 'Ø Auftragswert (€)', 1, 500), ('margin_pct', 'Marge (%)', 1, None), ('growth_pct', 'Wachstum 3 Monate (%)', 1, 5)]),
 ('Pricing', 'pr_dealer', [('realization_pct', 'Preisdurchsetzung (%)', 1, 97), ('margin_pct', 'Rohertragsmarge (%)', 1, 36), ('discount_pct', 'Rabattquote (%)', 0, 12), ('price_index', 'Preisindex', 0, 102)]),
 ('Teileverfügbarkeit', 'tv_dealer', [('order_to_shop_h', 'Bestellung bis Werkstatt (Std.)', 0, 36), ('first_fill_pct', 'Erstanruf-Lieferquote (%)', 1, 92), ('rush_pct', 'Eilbestellquote (%)', 0, 8), ('vor_pct', 'VOR-Quote (%)', 0, 4), ('days_to_repair', 'Tage bis Reparatur', 0, 3.5), ('orders_month', 'Bestellungen je Monat', 1, None)]),
 ('Logistik', 'lg_dealer', [('otif_pct', 'OTIF (%)', 1, 95), ('fill_rate_pct', 'Lieferbereitschaft (%)', 1, 97), ('backorder_pct', 'Rückstandsquote (%)', 0, 3), ('lead_time_days', 'Lieferzeit (Tage)', 0, 2)]),
 ('Training', 'tr_dealer', [('certified_pct', 'Zertifizierungsgrad (%)', 1, 85), ('satisfaction', 'Zufriedenheit', 1, 4.5), ('completion_pct', 'Abschlussquote (%)', 1, 90), ('participants', 'Teilnehmer', 1, None)]),
 ('Warranty', 'wa_dealer', [('claim_rate_pct', 'Reklamationsquote (%)', 0, 1.2), ('processing_days', 'Bearbeitungsdauer (Tage)', 0, 5), ('recovery_pct', 'Lieferantenregress (%)', 1, 60)]),
 ('Customer', 'cu_dealer', [('csi_score', 'CSI', 1, 82), ('nps_score', 'NPS', 1, 38), ('churn_pct', 'Abwanderung (%)', 0, 9), ('repeat_pct', 'Wiederkaufrate (%)', 1, 72)]),
 ('Marketing', 'mt_dealer', [('conv_pct', 'Lead-Conversion (%)', 1, 12), ('cac_eur', 'Kosten je Neukunde (€)', 0, 85), ('online_pct', 'Online-Anteil (%)', 1, 28), ('leads', 'Leads', 1, None)]),
 ('Ertrag und Händler', 'er_dealer', [('absorption_pct', 'Deckungsgrad (%)', 1, 100), ('margin_per_ro', 'Marge je Auftrag (€)', 1, 215), ('oe_share_pct', 'Originalteile-Anteil (%)', 1, 68), ('customer_pay_pct', 'Kundenzahler (%)', 1, 62), ('warranty_pct', 'Garantie (%)', 0, 27), ('ro_month', 'Aufträge je Monat', 1, None), ('labor_parts_ratio', 'Lohn zu Teile', 1, None)]),
 ('Qualität und Garantie', 'qg_dealer', [('claims_per_1000', 'Reklamationen je 1000 Fahrzeuge', 0, 14.5), ('warranty_cost_per_veh', 'Garantiekosten je Fahrzeug (€)', 0, 118), ('repeat_repair_pct', 'Wiederholreparaturen (%)', 0, 3), ('recall_completion_pct', 'Rückrufabarbeitung (%)', 1, 92), ('vehicles_serviced_month', 'Servicefahrzeuge je Monat', 1, None)]),
 ('Luxus und Kundenerlebnis', 'lx_dealer', [('package_attach_pct', 'Servicepaket-Quote (%)', 1, 38), ('pickup_pct', 'Hol- und Bringservice (%)', 1, 24), ('loaner_pct', 'Ersatzwagen-Quote (%)', 1, 30), ('wait_days', 'Wartezeit (Tage)', 0, 5), ('csi_score', 'CSI', 1, None)]),
 ('Elektro, Nachhaltigkeit, Digital', 'el_dealer', [('hv_certified_techs', 'HV-zertifizierte Techniker', 1, 2), ('hv_repair_orders_month', 'HV-Aufträge je Monat', 1, None), ('battery_damage_1000', 'Batterieschäden je 1000', 0, 2.2), ('app_booking_pct', 'App-Buchungsquote (%)', 1, 35), ('reman_pct', 'Aufbereitete Teile (%)', 1, 12)]),
]
NR = 300
def build(wb):
    ws = wb.create_sheet('R_Ranking'); rc = wb.create_sheet('Rechn_Ranking'); rc.sheet_properties.tabColor = '1F3A5F'; ws.sheet_properties.tabColor = '1F3A5F'
    ws['A1'] = 'Händler-Ranking: Rang je Register und Händler-Steckbrief (Formeln)'; ws['A1'].font = TITLE
    ws['A2'] = 'Teil 1: Register, Kennzahl und Region wählen (gelbe Zellen) – Rang 1 ist der Beste (bei „niedriger ist besser“ der niedrigste Wert). Teil 2: Händler wählen und seinen Rang in allen Registern sehen. Händlerdaten sind erfundene Testdaten; die Ziele entsprechen dem Dashboard.'
    # Metatabelle (rechts) ab Spalte O
    M0 = 5; head(ws, M0 - 1, ['Register', 'Datensatz', 'Spalte', 'Kennzahl', 'Spalten-Nr.', 'höher = besser', 'Ziel'], col=15)
    ws.cell(M0 - 2, 15, 'Auswahl- und Rechentabelle (nicht ändern)').font = BOLD
    meta = []; r = M0; first = {}; cnt = {}
    for reg, ds, ks in RK:
        keys = list(load(ds)[0].keys()); first[reg] = r; cnt[reg] = len(ks)
        for k, lab, hib, tg in ks:
            for j, v in enumerate([reg, ds, k, lab, keys.index(k) + 1, hib, tg]): ws.cell(r, 15 + j, v)
            meta.append((reg, ds, k, lab, hib, tg)); r += 1
    ML = r - 1
    # Registerliste (eindeutig) in Spalte W
    head(ws, M0 - 1, ['Registerliste', 'erste Zeile', 'Anzahl'], col=23)
    for i, (reg, ds, ks) in enumerate(RK): ws.cell(M0 + i, 23, reg); ws.cell(M0 + i, 24, first[reg] - M0 + 1); ws.cell(M0 + i, 25, cnt[reg])
    RL = M0 + len(RK) - 1
    # Eingaben
    for a, v in (('A4', 'Register'), ('A5', 'Kennzahl'), ('A6', 'Region')): ws[a] = v; ws[a].font = BOLD
    ws['B4'] = 'Teileverfügbarkeit'; ws['B5'] = 'Bestellung bis Werkstatt (Std.)'; ws['B6'] = 'Alle'
    for c in ('B4', 'B5', 'B6'): ws[c].fill = INP
    dv = DataValidation(type='list', formula1=f'=$W${M0}:$W${RL}'); ws.add_data_validation(dv); dv.add('B4')
    dv = DataValidation(type='list', formula1=f'=OFFSET($R${M0},MATCH($B$4,$W${M0}:$W${RL},0)*0+INDEX($X${M0}:$X${RL},MATCH($B$4,$W${M0}:$W${RL},0))-1,0,INDEX($Y${M0}:$Y${RL},MATCH($B$4,$W${M0}:$W${RL},0)),1)'); ws.add_data_validation(dv); dv.add('B5')
    dv = DataValidation(type='list', formula1='=Listen!$B$2:$B$7'); ws.add_data_validation(dv); dv.add('B6')
    ws['D4'] = 'Datensatz'; ws['E4'] = f'=INDEX($P${M0}:$P${ML},MATCH(1,INDEX(($O${M0}:$O${ML}=$B$4)*($R${M0}:$R${ML}=$B$5),0),0))'
    ws['D5'] = 'Zeile in der Tabelle'; ws['E5'] = f'=MATCH(1,INDEX(($O${M0}:$O${ML}=$B$4)*($R${M0}:$R${ML}=$B$5),0),0)'
    ws['D6'] = 'Spalten-Nr.'; ws['E6'] = f'=INDEX($S${M0}:$S${ML},E5)'; ws['D7'] = 'Höher = besser'; ws['E7'] = f'=INDEX($T${M0}:$T${ML},E5)'; ws['D8'] = 'Ziel'; ws['E8'] = f'=IF(INDEX($U${M0}:$U${ML},E5)="","",INDEX($U${M0}:$U${ML},E5))'
    # Rechenblatt: 300 Zeilen
    head(rc, 1, ['Zeile', 'Name', 'Region', 'Wert', 'aufgenommen', 'Rang'])
    R = 'Sim_dummy'
    for i in range(NR):
        r2 = 2 + i; q = i + 2
        rc.cell(r2, 1, i + 1)
        rc.cell(r2, 2, f'=INDEX(INDIRECT("\'"&R_Ranking!$E$4&"\'!$B$2:$B${NR+1}"),A{r2})'); rc.cell(r2, 3, f'=INDEX(INDIRECT("\'"&R_Ranking!$E$4&"\'!$C$2:$C${NR+1}"),A{r2})')
        rc.cell(r2, 4, f'=INDEX(INDIRECT("\'"&R_Ranking!$E$4&"\'!$A$2:$N${NR+1}"),A{r2},R_Ranking!$E$6)')
        rc.cell(r2, 5, f'=IF(OR(R_Ranking!$B$6="Alle",C{r2}=R_Ranking!$B$6),1,0)')
        rc.cell(r2, 6, f'=IF(E{r2}=0,"",IF(R_Ranking!$E$7=1,COUNTIFS($E$2:$E${NR+1},1,$D$2:$D${NR+1},">"&D{r2})+COUNTIFS($E$2:E{r2},1,$D$2:D{r2},D{r2}),COUNTIFS($E$2:$E${NR+1},1,$D$2:$D${NR+1},"<"&D{r2})+COUNTIFS($E$2:E{r2},1,$D$2:D{r2},D{r2})))')
    # Kennzahlen
    ws['G4'] = 'Auswertung'; ws['G4'].font = BOLD
    st = [('Händler im Ranking', f'=SUM(Rechn_Ranking!$E$2:$E${NR+1})', '0'), ('Mittelwert', f'=SUMPRODUCT(Rechn_Ranking!$E$2:$E${NR+1},Rechn_Ranking!$D$2:$D${NR+1})/J5', '0.00'),
          ('Bester Wert', '=D13', '0.00'),
          ('Schlechter als das Ziel', f'=IF(E8="","kein Ziel",IF(E7=1,COUNTIFS(Rechn_Ranking!$E$2:$E${NR+1},1,Rechn_Ranking!$D$2:$D${NR+1},"<"&E8),COUNTIFS(Rechn_Ranking!$E$2:$E${NR+1},1,Rechn_Ranking!$D$2:$D${NR+1},">"&E8)))', '0')]
    for i, (a, f, nf) in enumerate(st): ws.cell(5 + i, 7, a); c = ws.cell(5 + i, 10, f); c.number_format = nf; c.font = BOLD
    # Tabelle Top 15 und letzte 5
    T0 = 13; head(ws, T0 - 1, ['Rang', 'Händler', 'Region', 'Wert', 'Ziel erreicht']); ws.cell(T0 - 2, 1, 'Die ersten 15').font = BOLD
    def line(r, rk_expr):
        ws.cell(r, 1, rk_expr); mt = f'MATCH(A{r},Rechn_Ranking!$F$2:$F${NR+1},0)'
        ws.cell(r, 2, f'=IFERROR(INDEX(Rechn_Ranking!$B$2:$B${NR+1},{mt}),"")'); ws.cell(r, 3, f'=IFERROR(INDEX(Rechn_Ranking!$C$2:$C${NR+1},{mt}),"")'); ws.cell(r, 4, f'=IFERROR(INDEX(Rechn_Ranking!$D$2:$D${NR+1},{mt}),"")').number_format = '0.00'
        ws.cell(r, 5, f'=IF(OR(D{r}="",$E$8=""),"",IF(IF($E$7=1,D{r}>=$E$8,D{r}<=$E$8),"ja","nein"))')
    for k in range(15): line(T0 + k, k + 1)
    L0 = T0 + 15 + 3; ws.cell(L0 - 2, 1, 'Die letzten 5').font = BOLD; head(ws, L0 - 1, ['Rang', 'Händler', 'Region', 'Wert', 'Ziel erreicht'])
    for k in range(5): line(L0 + k, f'=$J$5-{4-k}')
    # Steckbrief
    S0 = L0 + 9; ws.cell(S0 - 3, 1, 'Händler-Steckbrief').font = Font(bold=True, size=12); ws.cell(S0 - 2, 1, 'Händler-Kennung'); ws.cell(S0 - 2, 2, 'H-001').fill = INP
    ws.cell(S0 - 2, 3, 'Name'); ws.cell(S0 - 2, 4, f'=INDEX(dealers!$B$2:$B${NR+1},MATCH(B{S0-2},dealers!$A$2:$A${NR+1},0))'); ws.cell(S0 - 2, 5, 'Region'); ws.cell(S0 - 2, 6, f'=INDEX(dealers!$C$2:$C${NR+1},MATCH(B{S0-2},dealers!$A$2:$A${NR+1},0))')
    dv = DataValidation(type='list', formula1=f'=dealers!$A$2:$A${NR+1}'); ws.add_data_validation(dv); dv.add(f'B{S0-2}')
    head(ws, S0 - 1, ['Register', 'Kennzahl', 'Wert', 'Rang von 300', 'Ziel', 'Ziel erreicht', 'Datensatz'])
    for i, (reg, ds, ks) in enumerate(RK):
        k, lab, hib, tg = ks[0]; keys = list(load(ds)[0].keys()); cn = keys.index(k) + 1; r = S0 + i
        ws.cell(r, 1, reg); ws.cell(r, 2, lab); ws.cell(r, 7, ds)
        rngc = f"'{ds}'!${CL(cn)}$2:${CL(cn)}${NR+1}"
        ws.cell(r, 3, f"=INDEX({rngc},MATCH($B${S0-2},'{ds}'!$A$2:$A${NR+1},0))").number_format = '0.00'
        ws.cell(r, 4, f'=1+COUNTIF({rngc},"{">" if hib else "<"}"&C{r})')
        ws.cell(r, 5, tg if tg is not None else ''); ws.cell(r, 6, '' if tg is None else f'=IF(C{r}{">=" if hib else "<="}E{r},"ja","nein")')
    ws.cell(S0 + len(RK) + 1, 1, 'Rang 1 = bester Wert von 300 Händlern (bei „niedriger ist besser“ der niedrigste). Bei gleichem Wert teilen sich Händler den Rang.')
    widths(ws, {'A': 30, 'B': 40, 'C': 16, 'D': 14, 'E': 14, 'F': 14, 'G': 26, 'O': 30, 'P': 14, 'Q': 22, 'R': 38, 'W': 34})
    return S0
