// Register „To do“: offene Aktivitäten (Maßnahmen aus dem Register Maßnahmen) und To-dos zum Abarbeiten in einer Liste, mit Status und Datum.
(function () {
  const H = window.__hod; if (!H) return;
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const today = () => new Date().toISOString().slice(0, 10), fdate = (d) => (d ? d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4) : '–');
  const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const STAT = ['Offen', 'In Arbeit', 'Wartet', 'Erledigt'], LKEY = 'aftersales-todo-v1';
  // Ausgangsliste: offene und kürzlich erledigte Aufgaben aus Entwicklung und Prüfung dieses Dashboards (Testdaten, Termine frei gewählt)
  const SEED = [
    { id: 'T01', t: 'Prüfbericht der veröffentlichten Seite erneuern (Seite öffnen und Bericht abwarten)', bu: 'Qualitätssicherung', who: 'Dashboard-Betreuung', s: 'Offen', d: '2026-12-02' },
    { id: 'T02', t: 'Pipeline (CI) nach den letzten Änderungen prüfen: Browser-Test und Excel-Test grün?', bu: 'Qualitätssicherung', who: 'Dashboard-Betreuung', s: 'Offen', d: '2026-12-03' },
    { id: 'T03', t: 'Echten Klick-Test auf einem Handy mit der veröffentlichten Seite durchführen', bu: 'Qualitätssicherung', who: 'Dashboard-Betreuung', s: 'Offen', d: '2026-12-05' },
    { id: 'T04', t: 'Excel-Template: Zeiträume „Quartal“ und „Jahr bis Monat“ gegen das Dashboard vergleichen', bu: 'Excel-Template', who: 'Dashboard-Betreuung', s: 'Offen', d: '2026-12-08' },
    { id: 'T05', t: 'Datenbankregeln der Seite klären (Stufe „Editor“ für gemeinsames Speichern)', bu: 'Plattform', who: 'Eigentümer der Seite', s: 'Wartet', d: '2026-12-10', n: 'Regeln lassen sich nur durch den Eigentümer ändern.' },
    { id: 'T06', t: 'Excel-Vergleichstest der Register-Kennzahlen in die Pipeline aufnehmen', bu: 'Excel-Template', who: 'Dashboard-Betreuung', s: 'Offen', d: '2026-12-12' },
    { id: 'T07', t: 'Echte Daten anbinden: BigQuery-Verbindung freigeben und Datenkatalog abgleichen', bu: 'Datenanbindung', who: 'Dateneigentümer', s: 'Wartet', d: '2026-12-15', n: 'Freigabe über die Verbindungs-Einstellungen bei claude.ai.' },
    { id: 'T08', t: 'Maßnahmen-Playbook fachlich prüfen (Texte, Rollen, Fristen)', bu: 'Maßnahmen', who: 'Fachbereich Aftersales', s: 'Offen', d: '2026-12-18' },
    { id: 'T09', t: 'Simulationsannahmen fachlich belegen (Datenblatt sim_assumptions)', bu: 'Simulationen', who: 'Fachbereich Aftersales', s: 'Offen', d: '2026-12-22' },
    { id: 'T10', t: 'Excel-Template: Händler-Verlauf und Händler-Risikoklassen ergänzen', bu: 'Excel-Template', who: 'Dashboard-Betreuung', s: 'Offen', d: '2027-01-15' },
    { id: 'T11', t: 'Excel-Template: Analytics-Diagramme (Sankey, Boxplot, Violin) ergänzen', bu: 'Excel-Template', who: 'Dashboard-Betreuung', s: 'Offen', d: '2027-01-31' },
    { id: 'T12', t: 'Excel-Template: Händler-Rankings ergänzen', bu: 'Excel-Template', who: 'Dashboard-Betreuung', s: 'Erledigt', d: '2026-11-30', done: '2026-11-29' },
    { id: 'T13', t: 'Excel-Template: Ziele der Mengen-Kennzahlen nach Region und Merkmal skalieren', bu: 'Excel-Template', who: 'Dashboard-Betreuung', s: 'Erledigt', d: '2026-11-30', done: '2026-11-29' }
  ];
  let db = null, uid = null, acts = null, actsErr = '', state = { over: {}, custom: [] }, localRev = null, saveT = null, saved = 'Noch nicht gespeichert', subbed = false, aSub = false;
  const f = { typ: 'Alle', stat: 'Offene', q: '' };
  const RL = () => window.__roles || null, canEdit = () => !RL() || RL().can.write();
  try { const l = JSON.parse(localStorage.getItem(LKEY) || 'null'); if (l && l.over) state = { over: l.over, custom: l.custom || [] }; } catch (e) { /* ohne lokalen Speicher */ }
  const items = () => SEED.map((x) => Object.assign({ n: '', done: '', custom: false }, x, state.over[x.id] || {})).concat((state.custom || []).map((x) => Object.assign({ n: '', done: '', custom: true }, x, state.over[x.id] || {})));
  const open = (s) => s !== 'Erledigt', late = (s, d) => open(s) && d && d < today();
  function persist() {
    try { localStorage.setItem(LKEY, JSON.stringify(state)); } catch (e) { /* lokal nicht möglich */ }
    clearTimeout(saveT); saved = db ? 'Wird gespeichert …' : 'Nur in diesem Browser gespeichert'; status(); if (!db) return;
    saveT = setTimeout(async () => { localRev = String(Date.now()) + Math.random().toString(36).slice(2, 6); try { await db.doc('todo/state').set({ state, rev: localRev, updated: new Date().toISOString(), by: uid }); saved = 'Gespeichert ' + new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }); } catch (e) { saved = 'Gemeinsam speichern fehlgeschlagen, nur in diesem Browser gespeichert' + (e && e.code ? ' (' + e.code + ')' : ''); } status(); }, 600);
  }
  const status = () => { const s = $('td-saved'); if (s) s.textContent = saved; };
  function setItem(id, k, v) {
    if (!canEdit()) return; const o = Object.assign({}, state.over[id] || {}); o[k] = v;
    if (k === 's') o.done = v === 'Erledigt' ? today() : '';
    if (state.custom.some((c) => c.id === id)) state.custom = state.custom.map((c) => (c.id === id ? Object.assign({}, c, o) : c)); else state.over[id] = o;
    try { if (RL()) RL().log('To-do geändert', id, k + ' = ' + v); } catch (e) { /* Protokoll optional */ }
    persist(); draw();
  }
  function addItem() {
    if (!canEdit()) { msg('Mit der Rolle Betrachter können keine To-dos angelegt werden.', true); return; }
    const t = $('td-new-t').value.trim(); if (!t) { msg('Bitte einen Titel eingeben.', true); return; }
    const n = 1 + Math.max(0, ...state.custom.map((c) => parseInt(c.id.slice(1), 10) || 0), 100);
    state.custom = state.custom.concat([{ id: 'U' + n, t, bu: $('td-new-bu').value.trim() || 'Übergreifend', who: $('td-new-who').value.trim(), s: 'Offen', d: $('td-new-d').value || addDays(14), n: '', done: '' }]);
    $('td-new-t').value = ''; msg('To-do angelegt.'); persist(); draw();
  }
  function delItem(id) { if (!canEdit()) return; state.custom = state.custom.filter((c) => c.id !== id); delete state.over[id]; persist(); draw(); }
  const msg = (t, bad) => { const m = $('td-msg'); if (m) { m.textContent = t || ''; m.className = 'mut small' + (bad ? ' bad' : ''); } };
  const tile = (box, its) => box.replaceChildren(...its.map(([l, v, s, c]) => { const t = el('div', 'kt'); t.append(el('div', 'kl', l), el('div', 'kv', v), el('div', 'ks', s)); if (c) t.classList.add(c); return t; }));
  function rows() {
    const out = [], q = f.q.toLowerCase();
    items().forEach((x) => out.push({ typ: 'To-do', id: x.id, t: x.t, bu: x.bu, who: x.who || '–', s: x.s, d: x.d, done: x.done, n: x.n, custom: x.custom, prio: '' }));
    (acts || []).forEach((a) => out.push({ typ: 'Aktivität', id: a.id, t: a.title, bu: a.bu || '–', who: a.owner || '–', s: a.status || 'Offen', d: a.due || '', done: '', n: a.note || '', prio: a.prio || '' }));
    return out.filter((r) => (f.typ === 'Alle' || r.typ === f.typ) && (f.stat === 'Alle' || (f.stat === 'Offene' ? open(r.s) : f.stat === r.s)) && (!q || (r.t + ' ' + r.bu + ' ' + r.who + ' ' + r.n).toLowerCase().includes(q)))
      .sort((a, b) => (open(a.s) === open(b.s) ? ((a.d || '9999') < (b.d || '9999') ? -1 : (a.d || '9999') > (b.d || '9999') ? 1 : 0) : open(a.s) ? -1 : 1));
  }
  function stats() {
    const T = items(), A = acts || [], oT = T.filter((x) => open(x.s)), oA = A.filter((a) => open(a.status || 'Offen'));
    const lateT = oT.filter((x) => late(x.s, x.d)).length, lateA = oA.filter((a) => late(a.status || 'Offen', a.due)).length, nxt = oT.map((x) => x.d).concat(oA.map((a) => a.due)).filter(Boolean).sort()[0];
    return { toOpen: oT.length, toLate: lateT, toWork: T.filter((x) => x.s === 'In Arbeit').length, toDone: T.length - oT.length, acOpen: oA.length, acLate: lateA, acKnown: acts !== null, next: nxt || '' };
  }
  function draw() {
    if (!$('td-tiles')) return; const st = stats(), P = canEdit();
    tile($('td-tiles'), [['Offene To-dos', String(st.toOpen), st.toWork + ' in Arbeit', ''], ['Überfällige To-dos', String(st.toLate), 'Termin überschritten', st.toLate ? 'bad' : 'good'], ['Offene Aktivitäten', st.acKnown ? String(st.acOpen) : '–', st.acKnown ? 'Maßnahmen, nicht erledigt' : 'Maßnahmen nur mit gemeinsamem Speicher sichtbar', ''], ['Überfällige Aktivitäten', st.acKnown ? String(st.acLate) : '–', 'Frist überschritten', st.acLate ? 'bad' : ''], ['Nächster Termin', fdate(st.next), 'frühestes Datum aller offenen Punkte', '']]);
    $('td-new').hidden = !P; const tb = $('tb-td').tBodies[0]; tb.replaceChildren(); const rs = rows();
    rs.forEach((r) => {
      const tr = el('tr', late(r.s, r.d) ? 'locked' : ''), td = (t, c) => { const e = el('td', c || '', t); tr.append(e); return e; };
      td(r.typ, r.typ === 'To-do' ? '' : 'mut'); td(r.id, 'mut'); const t1 = td(''); t1.append(el('strong', null, r.t)); if (r.n) t1.append(el('br'), el('span', 'mut small', r.n)); td(r.bu); td(r.who);
      const s1 = td('');
      if (r.typ === 'To-do') { const sel = el('select'); STAT.forEach((x) => { const o = el('option', null, x); o.value = x; sel.append(o); }); sel.value = r.s; sel.disabled = !P; sel.setAttribute('aria-label', 'Status ' + r.id); sel.addEventListener('change', () => setItem(r.id, 's', sel.value)); s1.append(sel); } else s1.textContent = r.s + (r.prio ? ' · Priorität ' + r.prio : '');
      const d1 = td('');
      if (r.typ === 'To-do') { const di = el('input'); di.type = 'date'; di.value = r.d; di.disabled = !P; di.setAttribute('aria-label', 'Fällig ' + r.id); di.addEventListener('change', () => setItem(r.id, 'd', di.value)); d1.append(di); } else d1.textContent = fdate(r.d);
      if (late(r.s, r.d)) d1.append(el('div', 'bad small', 'überfällig')); if (!open(r.s)) d1.append(el('div', 'good small', 'erledigt am ' + fdate(r.done)));
      const a1 = td('');
      if (r.typ === 'Aktivität') { const b = el('button', 'bkbtn', 'Öffnen'); b.type = 'button'; b.addEventListener('click', () => H.show('ma')); a1.append(b); } else if (r.custom && P) { const b = el('button', 'bkbtn', 'Löschen'); b.type = 'button'; b.setAttribute('aria-label', 'To-do ' + r.id + ' löschen'); b.addEventListener('click', () => delItem(r.id)); a1.append(b); }
      tb.append(tr);
    });
    $('td-count').textContent = rs.length + ' Einträge' + (acts === null ? ' · Aktivitäten (Maßnahmen) werden nur mit gemeinsamem Speicher angezeigt' + (actsErr ? ' (' + actsErr + ')' : '') : ''); status();
  }
  function trySub() {
    if (!db) return;
    if (!subbed) { subbed = true; try { db.doc('todo/state').onSnapshot((s) => { if (s.exists) { const d = s.data(); if (d && d.rev !== localRev && d.state) { state = { over: d.state.over || {}, custom: d.state.custom || [] }; saved = 'Aktualisiert durch andere Ansicht'; draw(); } } else { saved = 'Noch nicht gemeinsam gespeichert'; status(); } }, () => {}); } catch (e) { /* ohne Abo */ } }
    if (!aSub) { aSub = true; try { db.collection('actions').onSnapshot((snap) => { acts = snap.docs.map((d) => Object.assign({ id: d.id }, d.data())); draw(); }, (e) => { actsErr = e && e.code ? e.code : ''; draw(); }); } catch (e) { /* ohne Abo */ } }
  }
  const on = (id, ev, fn) => { const e = $(id); if (e) e.addEventListener(ev, fn); };
  on('td-typ', 'change', () => { f.typ = $('td-typ').value; draw(); }); on('td-stat', 'change', () => { f.stat = $('td-stat').value; draw(); }); on('td-q', 'input', () => { f.q = $('td-q').value.trim(); draw(); }); on('td-add', 'click', addItem);
  if ($('td-new-d')) $('td-new-d').value = addDays(14);
  if ($('td-stat')) { $('td-stat').replaceChildren(new Option('Offene', 'Offene'), new Option('Alle', 'Alle'), ...STAT.map((s) => new Option(s, s))); $('td-stat').value = f.stat; }
  (async () => { try { const c = window.claude; if (c && c.use) { db = await c.use('db'); try { const u = await c.use('user'); uid = u && u.id ? await u.id() : null; } catch (e) { uid = null; } } } catch (e) { db = null; } if (!db) saved = 'Nur in diesem Browser gespeichert'; trySub(); status(); draw(); })();
  window.__td = { stats, items, SEED, STAT };
  window.__hodDraw.td = () => { trySub(); draw(); };
})();
