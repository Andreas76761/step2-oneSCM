import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *; import reg, sims, extra, mc, rank, todo, haendler
from openpyxl import Workbook
OUT=sys.argv[1] if len(sys.argv)>1 else 'Aftersales_Parts_Excel_Template_v3.xlsx'
wb=Workbook(); wb.remove(wb.active)
spec=spec_from_calcs()
ORDER=['mo','pm','pr','lg','tr','wa','cu','co','mt','mk','iv','tv','er','qg','lx','el']
nm,nreg,nmem=reg.lists(wb)
info=[]
for bu in ORDER:
    ws,last=reg.register(wb,bu,spec[bu],nm,nreg,nmem); info.append((bu,last))
sims.s1(wb); sims.s3(wb); sims.s9(wb); extra.s2(wb); extra.s9mc(wb); extra.dt(wb); extra.scn(wb); mc.s4(wb); mc.s6(wb); mc.s7(wb); mc.s8(wb); mc.s5(wb); rank.build(wb); todo.build(wb); haendler.build(wb)
reg.overview(wb,info)
# Datenblätter (Import-Format: Blattname = Datensatzname, Zeile 1 = Spalten)
CH=[('Market Operation',['mo_monthly','mo_py','mo_dealer','mo_country']),('Productmanagement',['pm_monthly','pm_py','pm_category']),('Pricing',['pr_monthly','pr_py','pr_dealer','pr_category','wf_monthly']),('Logistik',['lg_monthly','lg_py','lg_dealer','lg_carrier']),('Training',['tr_monthly','tr_py','tr_dealer','tr_course','hv_training']),('Warranty',['wa_monthly','wa_py','wa_dealer','wa_cause']),('Customer',['cu_monthly','cu_py','cu_dealer','cu_segment','sc_monthly']),('Competitor',['co_monthly','co_py','co_competitor']),('Marketing',['mt_monthly','mt_py','mt_dealer','mt_channel','lead_funnel']),('Markt',['mk_monthly','mk_py','mk_group']),('Bestand',['iv_monthly','iv_py','iv_group','iv_abc']),('Händler',['dealers','dealer_monthly']),('Europa-Netz',['branches','branch_monthly']),('Workshop',['ws_segments','ws_groups','ws_hours','ws_cap']),('Vehicle Parc',['vp_parc','vp_group','vp_ext','vp_mileage','uio_country']),('Jahresplanung und Forecast',['fc_plan','se_monthly']),('Treiberbaum',['dt5']),('Marge',['pg_margin']),('Maßnahmen',['programme','prog_effect','ma_playbook']),('Ideenspeicher',['ideen']),('Glossar',['glossary']),('Datenanbindung',['data_catalog','data_contract']),('Teileverfügbarkeit',['tv_monthly','tv_py','tv_dealer','tv_part','tv_supplier']),('Ertrag und Händler',['er_monthly','er_py','er_dealer']),('Qualität und Garantie',['qg_monthly','qg_py','qg_dealer','qg_issue','qg_recall','qg_series']),('Luxus und Kundenerlebnis',['lx_monthly','lx_py','lx_dealer','lx_segment','lx_classic']),('Elektro, Nachhaltigkeit, Digital',['el_monthly','el_py','el_dealer','el_segment']),('Simulationen (Annahmen)',['sim_params','sim_assumptions','sim_hubs','sim_programs','sim_regions','sim_sku','sim_coupling'])]
nrows=0; nds=0
for ch,dss in CH:
    for ds in dss:
        rows=load(ds); keys=list(rows[0].keys()); ws=wb.create_sheet(ds) if ds not in wb.sheetnames else wb[ds]
        ws.append(keys)
        for r in rows: ws.append([r.get(k) if not isinstance(r.get(k),(dict,list)) else json.dumps(r.get(k),ensure_ascii=False) for k in keys])
        for c in ws[1]: c.font=HF; c.fill=HFILL
        ws.freeze_panes='A2'
        for j,k in enumerate(keys,1):
            w=max(len(str(k)),*(len(str(r.get(k,''))) for r in rows[:100])); ws.column_dimensions[CL(j)].width=min(40,max(9,w+2))
        ws.sheet_properties.tabColor='999999'; nrows+=len(rows); nds+=1
for n in wb.sheetnames:
    if n.startswith('R_'): wb[n].sheet_properties.tabColor='1F3A5F'
    if n.startswith('Sim_'): wb[n].sheet_properties.tabColor='C0504D'
ws=wb.create_sheet('Hinweise',1)
txt=['Aftersales Parts – Excel-Template Version 3.0 (erfundene Testdaten)','',
'AUFBAU','  Uebersicht: Status aller Register (grün/gelb/rot) auf einen Blick.',
'  R_MO … R_EL (blau): 16 Register mit Kennzahlen, Ziel, Zielerfüllung, Status und Verlaufsdiagramm. Region, Monat, Zeitraum (Monat, Quartal, Jahr bis Monat) und bei den Kapiteln mit Dimension auch Dimension und Merkmal wählen (gelbe Zellen).',
'  Sim_Stresstest, Sim_Preis_Zoll, Sim_Gesamt, Sim_Elektro (rot): vier Simulationen als Formeln, deckungsgleich mit den Dashboard-Simulationen 1, 3, 9 und 2. Sim_Zufall: P10, P50, P90 der Gesamtrechnung mit 500 festen Zufallsläufen (Dashboard: 2.500, daher leichte Abweichung).',
'  R_Haendler (blau): Händler-Verlauf – Stammdaten, zwölf Monate (Umsatz, Aufträge, Marge, Zahlungsdauer, Forderungen) mit Diagrammen und Platzierung in allen 12 Registern (gesamt und in der Region).',
'  R_ToDo (blau): offene Aktivitäten und To-dos mit Status und Datum (Ausgangsliste aus dem Dashboard-Register To do, weitere Zeilen frei; Überfällig-Hinweis und Zähler).',
'  R_Ranking (blau): Händler-Ranking je Register (12 Register, Kennzahl und Region wählbar, erste 15 und letzte 5) und Händler-Steckbrief (Rang eines Händlers in allen 12 Registern); Rechenblatt Rechn_Ranking.',
'  Sim_Netz (rot): Simulation 5 (Lager und Niederlassungen) als Formeln, deckungsgleich mit dem Dashboard; Lager im Szenario ein- und ausschalten. Sim_Bestand, Sim_Garantie, Sim_Werkstatt, Sim_Programme (rot): die Zufallsmodelle der Dashboard-Simulationen 4, 6, 7 und 8 mit festen Zufallszahlen. Rechenblätter Rechn_Netz, Rechn_Bestand und Rechn_W1 bis W4 enthalten die Tagesrechnungen (nicht ändern). Werte weichen von den Dashboard-Läufen leicht ab, weil die Zufallszahlen andere sind; Sim_Bestand rechnet ein gröberes Raster der Sicherheitsfaktoren (0 bis 2 in Schritten von 0,25).',
'  R_DT: Treiberbaum mit Zerlegung der Umsatzänderung (Beiträge summieren sich exakt). Szenarien: Vorlage für den CSV-Export der gespeicherten Szenarien aus dem Dashboard.',
'  Datenblätter (grau): ein Blatt je Datensatz, Blattname = Datensatzname, Zeile 1 = Spaltennamen. Dieses Format liest die Import-Funktion des Dashboards (nicht umbenennen).',
'  Listen: Auswahllisten für die Register.','',
'RECHENREGELN','  Mittelwert-Kennzahlen (Quoten, Preise) werden über den Zeitraum gemittelt, Summen-Kennzahlen (Umsatz, Aufträge, k€) summiert; das Ziel summierter Kennzahlen wird mit der Anzahl Monate multipliziert.',
'  Zielerfüllung: höher = besser → Ist/Ziel, niedriger = besser → Ziel/Ist. Status: grün ≥ 100 %, gelb 95–100 %, rot < 95 %. Die Ziele (gelbe Spalte K) sind Annahmen und frei änderbar.',
'  Die Register ersetzen nicht die Dashboard-Auswertung (z. B. Vergleich mit dem Vorjahr, Frühwarnung); sie rechnen die Kernlogik nach.','',
'NEUERUNG','  Absorptionsquote (er_monthly.absorption_pct) ohne Deckelung bei 99,6 %: Werte bis 100,9 %, das Ziel von 100 % ist erreichbar.','',
f'ENTHALTEN: {nds} Datensätze mit {nrows} Datenzeilen (alle Datensätze des Dashboards außer Fotos und Geodaten).',
'NICHT ENTHALTEN: Analytics-Diagramme (Sankey, Boxplot, Violin), die Treiberbaum-Grafik und die Händler-Risikoklassen – diese gibt es nur im Dashboard. Zufallsrechnungen sind mit festen Zufallszahlen eingebaut (anderes Ergebnis als im Dashboard-Lauf, gleiche Größenordnung).']
for i,t in enumerate(txt,1): ws.cell(i,1,t)
ws['A1'].font=TITLE; ws.column_dimensions['A'].width=170
for r in (3,9,13,16): ws.cell(r,1).font=BOLD
wb.save(OUT); print(len(wb.sheetnames),nds,nrows)
