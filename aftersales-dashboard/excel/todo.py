"""Blatt R_ToDo im Excel-Template: To-dos und Aktivitäten mit Status und Datum (Ausgangsliste aus src/td.js, weitere Zeilen frei)."""
import re, os
from lib import *
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.formatting.rule import FormulaRule
NROWS = 80
def seeds():
    t = open(os.path.join(SRC, 'td.js'), encoding='utf-8').read(); out = []
    for m in re.finditer(r"\{ id: '(T\d+)', t: '(.*?)', bu: '(.*?)', who: '(.*?)', s: '(.*?)', d: '(.*?)'(?:, n: '(.*?)')?(?:, done: '(.*?)')? \}", t): out.append(m.groups())
    return out
def build(wb):
    ws = wb.create_sheet('R_ToDo'); ws.sheet_properties.tabColor = '1F3A5F'
    ws['A1'] = 'To do: offene Aktivitäten und To-dos zum Abarbeiten (Status und Datum)'; ws['A1'].font = TITLE
    ws['A2'] = ('Ausgangsliste = offene Punkte aus Entwicklung und Prüfung des Dashboards (Testdaten, Termine frei gewählt). Art „Aktivität“: Maßnahmen aus dem Register Maßnahmen des Dashboards hier eintragen oder einfügen '
                '(das Dashboard-Register zeigt sie automatisch). Gelbe Spalten sind Eingaben; Status, Art und Datum haben Auswahl bzw. Datumsprüfung. Überfällig = Fälligkeit vor heute und nicht erledigt. Setzen Sie bei Erledigt das Datum „Erledigt am“ selbst (im Dashboard geschieht das automatisch).')
    H0 = 12; R1 = H0 + 1; RL = H0 + NROWS
    rg = lambda c: f'${c}${R1}:${c}${RL}'
    tiles = [('Stand (heute)', '=TODAY()', 'dd.mm.yyyy'), ('Offene To-dos', f'=COUNTIFS({rg("A")},"To-do",{rg("C")},"<>",{rg("F")},"<>Erledigt")', '0'), ('Überfällige To-dos', f'=COUNTIFS({rg("A")},"To-do",{rg("J")},"überfällig")', '0'), ('In Arbeit', f'=COUNTIFS({rg("A")},"To-do",{rg("F")},"In Arbeit")', '0'),
             ('Erledigte To-dos', f'=COUNTIFS({rg("A")},"To-do",{rg("F")},"Erledigt")', '0'), ('Offene Aktivitäten', f'=COUNTIFS({rg("A")},"Aktivität",{rg("C")},"<>",{rg("F")},"<>Erledigt")', '0'), ('Überfällige Aktivitäten', f'=COUNTIFS({rg("A")},"Aktivität",{rg("J")},"überfällig")', '0')]
    for i, (a, f, nf) in enumerate(tiles): ws.cell(4 + i, 1, a).font = BOLD; c = ws.cell(4 + i, 2, f); c.number_format = nf
    ws['A11'] = 'Nächster Termin (offen)'; ws['A11'].font = BOLD; ws['B11'] = f'=IF(COUNT({rg("K")})=0,"–",MIN({rg("K")}))'; ws['B11'].number_format = 'dd.mm.yyyy'
    head(ws, H0, ['Art', 'Nr.', 'Titel', 'Bereich', 'Verantwortlich', 'Status', 'Fällig / Frist', 'Erledigt am', 'Notiz', 'Hinweis', 'Offen: Termin'])
    S = seeds()
    for i in range(NROWS):
        r = R1 + i
        if i < len(S):
            sid, t, bu, who, s, d, n, done = S[i]; vals = ['To-do', sid, t, bu, who, s, d, done or None, n or None]
        else: vals = [None] * 9
        for j, v in enumerate(vals):
            c = ws.cell(r, 1 + j, v); c.fill = INP
        for col in (7, 8):
            c = ws.cell(r, col); v = c.value
            if v:
                import datetime; c.value = datetime.date.fromisoformat(v)
            c.number_format = 'dd.mm.yyyy'
        ws.cell(r, 10, f'=IF(C{r}="","",IF(F{r}="Erledigt",IF(H{r}="","erledigt (Datum fehlt)","erledigt"),IF(AND(G{r}<>"",G{r}<TODAY()),"überfällig","")))')
        ws.cell(r, 11, f'=IF(OR(C{r}="",F{r}="Erledigt",G{r}=""),"",G{r})').number_format = 'dd.mm.yyyy'
    dv = DataValidation(type='list', formula1='"To-do,Aktivität"', allow_blank=True); ws.add_data_validation(dv); dv.add(f'A{R1}:A{RL}')
    dv = DataValidation(type='list', formula1='"Offen,In Arbeit,Wartet,Erledigt"', allow_blank=True); ws.add_data_validation(dv); dv.add(f'F{R1}:F{RL}')
    dv = DataValidation(type='date', operator='greaterThan', formula1='36526', allow_blank=True, showErrorMessage=True, errorTitle='Datum', error='Bitte ein Datum eingeben (TT.MM.JJJJ).'); ws.add_data_validation(dv); dv.add(f'G{R1}:H{RL}')
    ws.conditional_formatting.add(f'A{R1}:J{RL}', FormulaRule(formula=[f'$J{R1}="überfällig"'], fill=PatternFill('solid', bgColor='FFC7CE', fgColor='FFC7CE')))
    ws.conditional_formatting.add(f'A{R1}:J{RL}', FormulaRule(formula=[f'$F{R1}="Erledigt"'], fill=PatternFill('solid', bgColor='E2EFDA', fgColor='E2EFDA')))
    ws.auto_filter.ref = f'A{H0}:K{RL}'; ws.freeze_panes = f'A{R1}'
    widths(ws, {'A': 24, 'B': 12, 'C': 70, 'D': 20, 'E': 24, 'F': 12, 'G': 14, 'H': 14, 'I': 40, 'J': 20, 'K': 14})
