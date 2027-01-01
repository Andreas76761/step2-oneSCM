"""Blatt R_Haendler: Händler-Verlauf (zwölf Monate mit Diagrammen), Stammdaten und Platzierung in allen Registern (gesamt und in der Region)."""
from lib import *
from rank import RK, NR
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.chart import LineChart, Reference
FIELDS = [('revenue_k', 'Umsatz (k€)', 'C', '#,##0.0'), ('orders', 'Aufträge', 'D', '#,##0'), ('margin_pct', 'Marge (%)', 'E', '0.0'), ('days_to_pay', 'Zahlungsdauer (Tage)', 'F', '0.0'), ('overdue_pct', 'Überfällige Forderungen (%)', 'G', '0.0'), ('last_order_days', 'Tage seit letzter Bestellung', 'H', '0')]
def build(wb):
    ws = wb.create_sheet('R_Haendler'); ws.sheet_properties.tabColor = '1F3A5F'
    ws['A1'] = 'Händler-Verlauf: ein Händler im Überblick (Formeln)'; ws['A1'].font = TITLE
    ws['A2'] = 'Händler-Kennung wählen (gelbe Zelle): Stammdaten, Verlauf der letzten zwölf Monate mit Diagrammen und Platzierung in allen Registern mit Händler-Ranking (Rang 1 = bester Wert; in der Region und insgesamt). Händlerdaten sind erfundene Testdaten.'
    ws['A4'] = 'Händler-Kennung'; ws['A4'].font = BOLD; ws['B4'] = 'H-001'; ws['B4'].fill = INP
    dv = DataValidation(type='list', formula1=f'=dealers!$A$2:$A${NR+1}'); ws.add_data_validation(dv); dv.add('B4')
    m = f'MATCH($B$4,dealers!$A$2:$A${NR+1},0)'
    for i, (lab, col) in enumerate([('Name', 'B'), ('Region', 'C'), ('Land', 'D'), ('Ort', 'E'), ('Händler seit', 'F'), ('Zahlungsziel (Tage)', 'G'), ('Segment', 'H')]):
        ws.cell(5 + i, 1, lab).font = BOLD; ws.cell(5 + i, 2, f'=INDEX(dealers!${col}$2:${col}${NR+1},{m})')
    # Verlauf
    H0 = 14; head(ws, H0, ['Monat'] + [f[1] for f in FIELDS])
    for k in range(12):
        r = H0 + 1 + k; ws.cell(r, 1, f'=INDEX(Listen!$A$2:$A$13,{k+1})')
        for j, (key, lab, col, nf) in enumerate(FIELDS):
            ws.cell(r, 2 + j, f'=SUMIFS(dealer_monthly!${col}$2:${col}$3601,dealer_monthly!$A$2:$A$3601,$B$4,dealer_monthly!$B$2:$B$3601,$A{r})').number_format = nf
    E = H0 + 12
    ws.cell(E + 1, 1, 'Mittel / Summe').font = BOLD
    for j, (key, lab, col, nf) in enumerate(FIELDS):
        c = CL(2 + j); f = f'=SUM({c}{H0+1}:{c}{E})' if key in ('revenue_k', 'orders') else f'=AVERAGE({c}{H0+1}:{c}{E})'; ws.cell(E + 1, 2 + j, f).number_format = nf
    ws.cell(E + 2, 1, 'Veränderung letzter gegen erster Monat (%)').font = BOLD
    for j in range(len(FIELDS)):
        c = CL(2 + j); ws.cell(E + 2, 2 + j, f'=IF({c}{H0+1}=0,"–",{c}{E}/{c}{H0+1}*100-100)').number_format = '+0.0;-0.0;0.0'
    # Diagramme
    for n, (j, anchor) in enumerate([(0, 'J4'), (1, 'R4'), (2, 'J22'), (3, 'R22')]):
        ch = LineChart(); ch.title = FIELDS[j][1] + ' je Monat'; ch.height = 8; ch.width = 14; ch.legend = None
        ch.add_data(Reference(ws, min_col=2 + j, min_row=H0, max_row=E), titles_from_data=True); ch.set_categories(Reference(ws, min_col=1, min_row=H0 + 1, max_row=E)); ws.add_chart(ch, anchor)
    # Platzierung
    P0 = E + 6; ws.cell(P0 - 2, 1, 'Platzierung in den Registern').font = Font(bold=True, size=12)
    ws.cell(P0 - 1, 1, 'Rang 1 = bester Wert; bei „niedriger ist besser“ der niedrigste. Rot markiert: schlechteres Drittel.')
    head(ws, P0, ['Register', 'Kennzahl', 'Wert', 'Rang gesamt', 'von', 'Rang Region', 'von', 'Datensatz'])
    for i, (reg, ds, ks) in enumerate(RK):
        k, lab, hib, tg = ks[0]; keys = list(load(ds)[0].keys()); cn = keys.index(k) + 1; r = P0 + 1 + i
        vr = f"'{ds}'!${CL(cn)}$2:${CL(cn)}${NR+1}"; rr = f"'{ds}'!$C$2:$C${NR+1}"; op = '">"' if hib else '"<"'
        ws.cell(r, 1, reg); ws.cell(r, 2, lab); ws.cell(r, 8, ds)
        ws.cell(r, 3, f"=INDEX({vr},MATCH($B$4,'{ds}'!$A$2:$A${NR+1},0))").number_format = '0.00'
        ws.cell(r, 4, f'=1+COUNTIF({vr},{op}&C{r})'); ws.cell(r, 5, f'=COUNT({vr})')
        ws.cell(r, 6, f'=1+COUNTIFS({rr},$B$6,{vr},{op}&C{r})'); ws.cell(r, 7, f'=COUNTIF({rr},$B$6)')
    L = P0 + len(RK)
    from openpyxl.formatting.rule import FormulaRule
    from openpyxl.styles import PatternFill
    red = PatternFill('solid', bgColor='FFC7CE', fgColor='FFC7CE')
    ws.conditional_formatting.add(f'D{P0+1}:D{L}', FormulaRule(formula=[f'D{P0+1}>E{P0+1}*2/3'], fill=red)); ws.conditional_formatting.add(f'F{P0+1}:F{L}', FormulaRule(formula=[f'F{P0+1}>G{P0+1}*2/3'], fill=red))
    widths(ws, {'A': 40, 'B': 34, 'C': 18, 'D': 14, 'E': 14, 'F': 14, 'G': 14, 'H': 16})
    return P0
