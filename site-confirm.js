/* =====================================================================
   🎧 « Confirmation site » : seulement les commandes passées sur le site web
   - file d'appel : nouvelles d'abord, puis « Ne répond pas » et rappels arrivés à l'heure
   - fiche d'appel : client, historique, articles (couleur modifiable), liste à vérifier, messages prêts
   - résultat : ✅ confirmée (→ ZR) · 📵 ne répond pas · ⏰ rappeler · ❌ annulée (motif, stock remis)
   - chaque appel est gardé (qui, quand, résultat) ; taux de confirmation, motifs, équipe
   Rien ne part chez ZR sans « Confirmer ». Confirmer / annuler / changer une couleur = une seule
   transaction Firestore : deux personnes en même temps ne peuvent pas bouger le stock deux fois.
   Commandes annulées : gardées dans la collection « siteCancelled » (motif + retour possible).
   ===================================================================== */
(function(){
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const all = () => (typeof orders !== 'undefined' ? orders : []);
  const me = () => (typeof currentUser !== 'undefined' && currentUser && currentUser.name) || '';
  const da = n => Math.round(Number(n) || 0).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ') + ' DA';
  const clean = p => window.phoneClean ? window.phoneClean(p) : String(p || '').replace(/\D/g, '');
  const cf = o => o.cf || {};
  const isSite = o => o && o.source === 'site';
  const done = o => o.toConfirm === false || !!o.zr;
  const st = o => done(o) ? 'ok' : (cf(o).st === 'nrp' || cf(o).st === 'recall') ? cf(o).st : 'new';
  const due = o => { const s = st(o); return s === 'new' || (s !== 'ok' && Date.parse(cf(o).next || 0) <= Date.now()); };
  const num = o => (o.site && o.site.name) || '';
  const pad = n => String(n).padStart(2, '0');
  const isoDay = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  function when(iso){
    const d = new Date(iso); if(isNaN(d)) return '';
    const n = new Date(), t = d.toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'}), tm = new Date(n.getTime() + 864e5), y = new Date(n.getTime() - 864e5);
    return (isoDay(d) === isoDay(n) ? "aujourd'hui" : isoDay(d) === isoDay(tm) ? 'demain' : isoDay(d) === isoDay(y) ? 'hier' : d.toLocaleDateString('fr-FR', {day: 'numeric', month: 'short'})) + ' à ' + t;
  }
  function ago(iso){
    const m = Math.max(0, Math.round((Date.now() - Date.parse(iso || 0)) / 60000));
    return m < 1 ? "à l'instant" : m < 60 ? 'il y a ' + m + ' min' : m < 1440 ? 'il y a ' + Math.round(m / 60) + ' h' : 'il y a ' + Math.round(m / 1440) + ' j';
  }
  // prochain essai après « Ne répond pas » : 2 h plus tard, jamais la nuit
  function nextTry(){
    const d = new Date(Date.now() + 2 * 36e5);
    if(d.getHours() >= 20 || isoDay(d) !== isoDay(new Date())){ if(isoDay(d) === isoDay(new Date())) d.setDate(d.getDate() + 1); d.setHours(10, 0, 0, 0); }
    else if(d.getHours() < 9) d.setHours(10, 0, 0, 0);
    return d;
  }
  const REASONS = ["💭 A changé d'avis", '💸 Trop cher', '🚚 Livraison trop chère', '📵 Ne répond plus', '☎️ Faux numéro', '👯 Commande en double', '📦 Article épuisé', '📏 Taille / couleur pas dispo', '🛒 A acheté ailleurs', '🙃 Pas sérieuse', '✏️ Autre'];
  const RES = {call: '📞 Appel', nrp: '📵 Ne répond pas', recall: '⏰ À rappeler', ok: '✅ Confirmée', no: '❌ Annulée', msg: '💬 Message', color: '🎨 Couleur changée', back: '↩️ Remise à confirmer'};
  let tab = 'todo', q = '', period = '7', statsOpen = false, openId = null, mode = '', busy = false, cancelled = [], cancelUnsub = null;
  let draft = {note: '', checks: {}, at: '', later: '', pick: null, reason: ''};

  /* ---------- données ---------- */
  const site = () => all().filter(isSite);
  const queue = () => site().filter(o => !done(o) && due(o)).sort((a, b) => {
    const r = o => st(o) === 'recall' ? 0 : st(o) === 'new' ? 1 : 2;       // rappel promis > nouvelle > ne répond pas
    return r(a) - r(b) || String(cf(a).next || a.createdAt).localeCompare(String(cf(b).next || b.createdAt));
  });
  function listen(){
    if(cancelUnsub || typeof db === 'undefined' || !me()) return;
    cancelUnsub = db.collection('siteCancelled').orderBy('cancelledAt', 'desc').limit(400).onSnapshot(s => { cancelled = s.docs.map(d => d.data()); refresh(); }, () => { cancelUnsub = null; });
  }
  const entry = (r, t) => Object.assign({at: new Date().toISOString(), by: me(), r}, t ? {t} : {});
  const ref = id => db.collection('orders').doc(id);
  const fail = e => toast((e && e.sc) || 'Échec — vérifiez Internet et réessayez', true);
  const stop = m => { const e = new Error(m); e.sc = m; return e; };
  async function guard(fn){
    if(busy) return false;
    busy = true; paintBusy();
    try{ await withTimeout(fn(), 25000); return true; }
    catch(e){ console.error(e); fail(e); return false; }
    finally{ busy = false; paintBusy(); }
  }
  function paintBusy(){ const m = document.getElementById('siteConfirmModal'); if(m) m.classList.toggle('busy', busy); }
  // lit la commande à jour et refuse si quelqu'un d'autre l'a déjà traitée
  async function fresh(tx, id){
    const d = await tx.get(ref(id));
    if(!d.exists) throw stop('Cette commande a déjà été annulée ou supprimée');
    const o = d.data();
    if(done(o)) throw stop('Déjà confirmée' + (cf(o).okBy ? ' par ' + cf(o).okBy : ''));
    return o;
  }
  /* enregistre un résultat d'appel sans toucher au reste */
  async function record(id, r, patch, note){
    await db.runTransaction(async tx => {
      const o = await fresh(tx, id), c = cf(o);
      const n = Object.assign({}, c, patch, {log: (c.log || []).concat(entry(r, note)).slice(-60)});
      if(!n.firstAt && r !== 'color') n.firstAt = new Date().toISOString();
      if(r === 'nrp') n.n = (Number(c.n) || 0) + 1;
      if(r !== 'call') delete n.lock;
      tx.update(ref(id), {cf: n});
    });
  }

  /* ---------- stock (dans la transaction) ---------- */
  function piece(p, it){
    const cs = p.colors || [];
    if(it.code){ const k = cs.findIndex(c => String(c.code) === String(it.code)); if(k >= 0) return cs[k]; if(String(p.code) === String(it.code)) return p; }
    return it.colorIndex != null && cs[it.colorIndex] ? cs[it.colorIndex] : p;
  }
  async function readProducts(tx, items){
    const map = {};
    for(const id of [...new Set(items.map(i => i.productId).filter(Boolean))]){
      const d = await tx.get(db.collection('products').doc(id)); if(d.exists) map[id] = d.data();
    }
    return map;
  }
  function writeProducts(tx, map){
    Object.values(map).forEach(p => { try{ if(typeof stampOutAt === 'function') stampOutAt(p); }catch(e){} tx.set(db.collection('products').doc(p.id), p); });
  }

  /* ---------- actions ---------- */
  function problems(o){
    const c = o.customer || {}, l = [];
    const ph = window.phoneCheck ? window.phoneCheck(c.phone) : {ok: !!c.phone};
    if(!ph.ok) l.push('le numéro de téléphone');
    if(c.deliveryType !== 'main'){ if(!c.wilaya) l.push('la wilaya'); if(!c.commune) l.push(c.deliveryType === 'stopdesk' ? 'le bureau' : 'la commune'); }
    if(!(o.items || []).length || (o.items || []).some(i => !i.productId)) l.push('un article introuvable dans le stock');
    return l;
  }
  async function confirmOrder(id){
    const o = all().find(x => x.id === id); if(!o) return;
    const bad = problems(o);
    if(bad.length){ toast('À corriger avec « Modifier » : ' + bad.join(', '), true); return; }
    const left = checks(o).filter((c, i) => !draft.checks[i]);
    if(left.length && !(await confirmDialog({title: 'Tout est vérifié ?', text: 'Pas encore coché : ' + left.join(' · '), ok: 'Oui, confirmer', cancel: 'Retour'}))) return;
    let saved = null;
    const ok = await guard(async () => {
      await db.runTransaction(async tx => {
        const f = await fresh(tx, id), c = cf(f), now = new Date().toISOString();
        f.toConfirm = false;
        f.deferred = !!draft.later; f.deferredDate = draft.later || '';
        if(f.customer.deliveryType !== 'main'){
          f._force = true; if(window.zrPrepareOrder) window.zrPrepareOrder(f); delete f._force;
          if(!f.zr) throw stop('ZR Express non configuré — rien n\'a été confirmé');
        }
        f.cf = Object.assign({}, c, {st: 'ok', okAt: now, okBy: me(), firstAt: c.firstAt || now, next: '', log: (c.log || []).concat(entry('ok', draft.note.trim())).slice(-60)});
        delete f.cf.lock;
        tx.set(ref(id), f); saved = f;
      });
    });
    if(!ok) return;
    Object.assign(o, saved);
    if(window.zrAfterSave) window.zrAfterSave(saved);
    try{ if(typeof upsertCustomer === 'function') upsertCustomer(saved); }catch(e){}
    toast(draft.later ? '✅ Confirmée — envoi à ZR le ' + new Date(draft.later + 'T00:00:00').toLocaleDateString('fr-FR') : '✅ Confirmée — envoi à ZR');
    nextOne(id);
  }
  async function cancelOrder(id){
    if(!draft.reason){ toast('Choisissez un motif', true); return; }
    if(draft.reason === '✏️ Autre' && !draft.note.trim()){ toast('Écrivez le motif dans la note', true); return; }
    const reason = draft.reason, note = draft.note.trim();
    const ok = await guard(() => db.runTransaction(async tx => {
      const o = await fresh(tx, id), map = await readProducts(tx, o.items || []), c = cf(o), now = new Date().toISOString();
      (o.items || []).forEach(it => { const p = map[it.productId]; if(!p) return; const x = piece(p, it); x.qty = (Number(x.qty) || 0) + (Number(it.qty) || 0); });
      const rec = Object.assign({}, o, {cancelledAt: now, cancelledBy: me(), cancelReason: reason, cf: Object.assign({}, c, {st: 'no', firstAt: c.firstAt || now, next: '', log: (c.log || []).concat(entry('no', reason + (note ? ' — ' + note : ''))).slice(-60)})});
      delete rec.cf.lock;
      writeProducts(tx, map);
      tx.set(db.collection('siteCancelled').doc(id), rec);
      tx.delete(ref(id));
    }));
    if(!ok) return;
    toast('❌ Annulée — stock remis');
    nextOne(id);
  }
  async function bringBack(id){
    const ok = await guard(() => db.runTransaction(async tx => {
      const cr = db.collection('siteCancelled').doc(id), d = await tx.get(cr);
      if(!d.exists) throw stop('Déjà remise à confirmer');
      const live = await tx.get(ref(id)); if(live.exists) throw stop('Cette commande existe déjà');
      const o = d.data(), map = await readProducts(tx, o.items || []);
      (o.items || []).forEach(it => { const p = map[it.productId]; if(!p) return; const x = piece(p, it), n = Number(it.qty) || 0;
        if((Number(x.qty) || 0) < n) throw stop('Plus assez de stock : ' + it.name);
        x.qty = Number(x.qty) - n; });
      ['cancelledAt', 'cancelledBy', 'cancelReason'].forEach(k => delete o[k]);
      o.toConfirm = true; o.cf = Object.assign({}, cf(o), {st: 'new', next: '', log: (cf(o).log || []).concat(entry('back')).slice(-60)});
      writeProducts(tx, map); tx.set(ref(id), o); tx.delete(cr);
    }));
    if(ok) toast('↩️ Remise dans « À appeler »');
  }
  async function setColor(id, i, k){
    const ok = await guard(() => db.runTransaction(async tx => {
      const o = await fresh(tx, id), it = o.items[i], d = it && it.productId ? await tx.get(db.collection('products').doc(it.productId)) : null;
      if(!d || !d.exists) throw stop('Article introuvable dans le stock');
      const p = d.data(), c = (p.colors || [])[k], q = Number(it.qty) || 1, old = piece(p, it);
      if(!c) throw stop('Couleur introuvable');
      if(old === c) return;
      if((Number(c.qty) || 0) < q) throw stop('Cette couleur vient d\'être épuisée');
      old.qty = (Number(old.qty) || 0) + q; c.qty = Number(c.qty) - q;
      const sfx = (String(it.name).match(/ — [^—]*$/) || [''])[0], hasCost = c.cost !== undefined && c.cost !== null && c.cost !== '';
      o.items[i] = Object.assign({}, it, {colorIndex: k, code: String(c.code || ''), img: c.img || p.img || '', cost: Number(hasCost ? c.cost : p.cost) || 0, name: p.name + '#' + (k + 1) + sfx});
      const cost = o.items.reduce((t, x) => t + (Number(x.cost) || 0) * (Number(x.qty) || 0), 0), now = cf(o);
      writeProducts(tx, {[p.id]: p});
      tx.update(ref(id), {items: o.items, costTotal: cost, profit: (Number(o.total) || 0) - cost, cf: Object.assign({}, now, {log: (now.log || []).concat(entry('color', o.items[i].name)).slice(-60)})});
    }));
    if(ok){ draft.pick = null; toast('🎨 Couleur changée — prix inchangé'); refresh(true); }
  }
  async function nrp(id){ const n = nextTry(); if(await guard(() => record(id, 'nrp', {st: 'nrp', next: n.toISOString()}, draft.note.trim()))){ toast('📵 Noté — à rappeler ' + when(n)); nextOne(id); } }
  async function recall(id){
    const d = new Date(draft.at); if(!draft.at || isNaN(d)){ toast('Choisissez le jour et l\'heure', true); return; }
    if(d.getTime() < Date.now() - 60000){ toast('Cette heure est déjà passée', true); return; }
    if(await guard(() => record(id, 'recall', {st: 'recall', next: d.toISOString()}, draft.note.trim()))){ toast('⏰ Rappel ' + when(d)); nextOne(id); }
  }
  function dial(o, phone){
    db.collection('orders').doc(o.id).update({'cf.lock': {by: me(), at: new Date().toISOString()}}).catch(() => {});
    if(typeof callPhone === 'function') callPhone(phone); else location.href = 'tel:' + phone;
  }
  const locked = o => { const l = cf(o).lock; return l && l.by !== me() && Date.now() - Date.parse(l.at) < 5 * 60000 ? l.by : ''; };

  /* modifier (client, commune, articles, total) : fenêtre habituelle, puis retour ici */
  function edit(id){
    close();
    const t = document.querySelector('.tab-btn[data-tab="commandes"]'); if(t) t.click();
    openEditOrderModal(id);
    const w = setInterval(() => {
      if(typeof editingOrderId !== 'undefined' && editingOrderId) return;
      clearInterval(w);
      const v = document.getElementById('view-commandes'); if(!v || !v.classList.contains('active')) return;   // parti sur une autre page
      const b = document.querySelector('.tab-btn[data-tab="siteconfirm"]'); if(b) b.click();
      if(all().some(o => o.id === id && !done(o))) open(id);
    }, 350);
  }

  /* ---------- 💬 messages (arabe) ---------- */
  const first = o => String((o.customer || {}).name || '').trim().split(/\s+/)[0] || '';
  const pieces = o => (o.items || []).reduce((t, i) => t + (Number(i.qty) || 0), 0);
  const size = o => ((String(o.note || '').match(/Taille : ([^\n]+)/) || [])[1] || '').trim();
  const dz = n => Math.round(Number(n) || 0) + ' دج';
  const hello = o => `السلام عليكم ${first(o)} 🌸\nمعاك A&A Vêtements (صفحة كلش 100 ألف).\n`;
  function recap(o){
    const c = o.customer || {}, ship = Number(o.site && o.site.shipping) || 0, desk = c.deliveryType === 'stopdesk';
    return `🛍️ ${pieces(o)} ${pieces(o) > 2 && pieces(o) < 11 ? 'قطع' : 'قطعة'}: ${dz(o.total - ship)}\n${size(o) ? '📏 المقاس: ' + size(o) + '\n' : ''}🚚 التوصيل ${desk ? 'للمكتب' : 'للدار'}: ${[c.wilaya, c.commune].filter(Boolean).join(' - ')}${ship ? ' بـ ' + dz(ship) : ''}\n💵 المجموع: ${dz(o.total)}، تخلصي كي يوصلك`;
  }
  const MSG = [
    ['📵 Elle n\'a pas répondu', o => hello(o) + `راكي درتي طلبية في الموقع، وعيطنالك باش نأكدوها وما رديتيش.\nإذا مازالك حابتها، جاوبينا بـ "نعم" ولا قوليلنا وقتاش نعيطولك.\nشكرا 💗`],
    ['📝 Confirmer par message', o => hello(o) + `تقدري تأكدي طلبيتك هنا بلا مكالمة:\n\n${recap(o)}\n\nإذا كلش صحيح جاوبينا بـ "نعم" ونبعثوهالك.`],
    ['⏳ Dernier rappel', o => hello(o) + `حاولنا نتصلو بيك على طلبيتك (${dz(o.total)}) وما قدرناش نوصلولك.\nما نقدروش نبعثوها بلا تأكيدك. إذا مازالك حاباتها جاوبينا اليوم بـ "نعم"، وإذا بدلتي رايك قوليلنا برك، ماكان حتى مشكل.\nشكرا 💗`],
    ['✅ Commande confirmée', o => hello(o) + `طلبيتك تأكدت ✅\n\n${recap(o)}\n\nخلي تيليفونك محلول باش الليفرور يوصلك. شكرا على ثقتك 💗`]
  ];
  async function send(o, i, how){
    const t = MSG[i][1](o), ph = (o.customer || {}).phone || '';
    if(how === 'copy'){ try{ await navigator.clipboard.writeText(t); toast('📋 Message copié'); }catch(e){ prompt('Copiez le message :', t); } }
    else if(how === 'sms') location.href = 'sms:' + ph.replace(/\s+/g, '') + '?body=' + encodeURIComponent(t);
    else window.open('https://wa.me/' + normalizePhoneForWhatsapp(ph) + '?text=' + encodeURIComponent(t), '_blank');
    if(!done(o)) record(o.id, 'msg', {}, MSG[i][0]).catch(() => {});
  }

  /* ---------- historique de la cliente ---------- */
  function history(o){
    const keys = [o.customer.phone, o.customer.phone2].map(clean).filter(Boolean), same = x => x.id !== o.id && x.customer && [x.customer.phone, x.customer.phone2].map(clean).some(p => p && keys.includes(p));
    const l = all().filter(same), h = {ok: 0, ret: 0, open: [], no: cancelled.filter(same).length};
    l.forEach(x => { const s = (x.zr && x.zr.stage) || ''; if(s === 'delivered' || (x.customer.deliveryType === 'main' && (x.handDone || !x.deferred))) h.ok++; else if(s === 'returned') h.ret++; else h.open.push(x); });
    return h;
  }
  function histHtml(o){
    const h = history(o), b = [];
    if(h.ok) b.push(`<span class="g">✅ ${h.ok} livrée${h.ok > 1 ? 's' : ''}</span>`);
    if(h.ret) b.push(`<span class="r">↩️ ${h.ret} retour${h.ret > 1 ? 's' : ''}</span>`);
    if(h.no) b.push(`<span class="r">❌ ${h.no} annulée${h.no > 1 ? 's' : ''}</span>`);
    if(h.open.length) b.push(`<span class="w">📦 ${h.open.length} autre${h.open.length > 1 ? 's' : ''} en cours</span>`);
    return b.length ? b.join('') : '<span>🆕 Première commande</span>';
  }

  /* ---------- statistiques ---------- */
  function inPeriod(o){
    if(period === 'all') return true;
    const d = new Date(o.createdAt || 0);
    return period === '1' ? isoDay(d) === isoDay(new Date()) : Date.now() - d.getTime() < Number(period) * 864e5;
  }
  function stats(){
    const live = site().filter(inPeriod), no = cancelled.filter(inPeriod), ok = live.filter(done), wait = live.filter(o => !done(o)), dec = ok.length + no.length;
    const firsts = live.concat(no).filter(o => cf(o).firstAt).map(o => (Date.parse(cf(o).firstAt) - Date.parse(o.createdAt)) / 60000).sort((a, b) => a - b), med = firsts.length ? firsts[Math.floor(firsts.length / 2)] : null;
    const dl = ok.filter(o => o.zr && o.zr.stage === 'delivered').length, rt = ok.filter(o => o.zr && o.zr.stage === 'returned').length;
    const count = (l, f) => Object.entries(l.reduce((m, x) => { const k = f(x); if(k) m[k] = (m[k] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]);
    const team = {}; ok.forEach(o => { const n = cf(o).okBy; if(n) (team[n] = team[n] || {ok: 0, no: 0}).ok++; }); no.forEach(o => { const n = o.cancelledBy; if(n) (team[n] = team[n] || {ok: 0, no: 0}).no++; });
    return {all: live.length + no.length, ok: ok.length, no: no.length, wait: wait.length, rate: dec ? Math.round(ok.length * 100 / dec) : null, med, dl, rt, reasons: count(no, o => o.cancelReason), team: Object.entries(team).sort((a, b) => b[1].ok - a[1].ok)};
  }
  const mins = m => m == null ? '—' : m < 60 ? Math.round(m) + ' min' : m < 2880 ? Math.round(m / 60) + ' h' : Math.round(m / 1440) + ' j';
  function statsHtml(){
    const s = stats(), f = s.dl + s.rt;
    return `<div class="sc-stats">
      <div class="sc-chips">${[['1', "Aujourd'hui"], ['7', '7 jours'], ['30', '30 jours'], ['all', 'Tout']].map(([k, l]) => `<button class="chip ${period === k ? 'active' : ''}" data-p="${k}">${l}</button>`).join('')}</div>
      <div class="sc-kpis"><div><b>${s.all}</b><small>Reçues</small></div><div><b class="g">${s.ok}</b><small>Confirmées</small></div><div><b class="r">${s.no}</b><small>Annulées</small></div>
        <div><b>${s.rate == null ? '—' : s.rate + '%'}</b><small>Taux de confirmation</small></div><div><b>${mins(s.med)}</b><small>Délai du 1<sup>er</sup> contact</small></div><div><b>${f ? Math.round(s.dl * 100 / f) + '%' : '—'}</b><small>Livrées après confirmation</small></div></div>
      ${s.reasons.length ? `<div class="sc-h">Pourquoi elles annulent</div>${s.reasons.map(([r, n]) => `<div class="sc-bar"><span>${esc(r)}</span><i style="width:${Math.round(n * 100 / s.reasons[0][1])}%"></i><b>${n}</b></div>`).join('')}` : ''}
      ${s.team.length ? `<div class="sc-h">Équipe</div>${s.team.map(([n, t]) => `<div class="sc-team"><b>${esc(n)}</b><span class="g">✅ ${t.ok}</span><span class="r">❌ ${t.no}</span><span>${Math.round(t.ok * 100 / (t.ok + t.no))}%</span></div>`).join('')}` : ''}
    </div>`;
  }

  /* ---------- page ---------- */
  const TABS = [['todo', 'À appeler'], ['nrp', 'Ne répond pas'], ['recall', 'Rappels'], ['ok', 'Confirmées'], ['no', 'Annulées']];
  function listOf(k){
    if(k === 'todo') return queue();
    if(k === 'no') return cancelled;
    const l = site().filter(o => st(o) === k);
    return k === 'ok' ? l.sort((a, b) => String(cf(b).okAt || b.createdAt).localeCompare(String(cf(a).okAt || a.createdAt))) : l.sort((a, b) => String(cf(a).next).localeCompare(String(cf(b).next)));
  }
  function match(o){
    const s = q.trim().toLowerCase(); if(!s) return true;
    const c = o.customer || {}, digits = s.replace(/\D/g, '');
    return (c.name || '').toLowerCase().includes(s) || num(o).toLowerCase().includes(s) || (c.wilaya || '').toLowerCase().includes(s) || (digits.length > 2 && (clean(c.phone).includes(digits) || clean(c.phone2).includes(digits)));
  }
  function stateLine(o){
    const c = cf(o), s = st(o), l = locked(o);
    if(l) return `<div class="sc-st lock">📞 ${esc(l)} est en train de l'appeler</div>`;
    if(s === 'nrp') return `<div class="sc-st nrp">📵 Ne répond pas ${c.n || 1} · à rappeler ${when(c.next)}</div>`;
    if(s === 'recall') return `<div class="sc-st recall">⏰ ${due(o) ? 'À rappeler maintenant' : 'Rappel'} · ${when(c.next)}</div>`;
    if(s === 'new') return `<div class="sc-st new">🆕 Nouvelle · ${ago(o.createdAt)}</div>`;
    return '';
  }
  function card(o){
    const c = o.customer || {}, no = tab === 'no', h = no ? null : history(o);
    return `<div class="sc-card ${no ? 'no' : st(o)}" data-open="${esc(o.id)}">
      ${no ? `<div class="sc-st no">${esc(o.cancelReason || 'Annulée')} · ${when(o.cancelledAt)}${o.cancelledBy ? ' · ' + esc(o.cancelledBy) : ''}</div>` : stateLine(o)}
      ${!no && done(o) && window.zrBadge ? window.zrBadge(o) : ''}
      <div class="sc-top"><b>${esc(c.name || 'Cliente')}</b><span>${da(o.total)}</span></div>
      <div class="sc-sub">${esc(num(o))} · ${esc(c.phone || '')} · ${esc([c.wilaya, c.commune].filter(Boolean).join(' / '))} · ${c.deliveryType === 'stopdesk' ? '🏢 Bureau' : '🏠 Domicile'}</div>
      ${h && h.ret ? `<div class="sc-warn">⚠️ ${h.ret} colis déjà retourné${h.ret > 1 ? 's' : ''} avec ce numéro</div>` : ''}${h && !done(o) && h.open.length ? '<div class="sc-warn">👯 Une autre commande est en cours avec ce numéro</div>' : ''}
      <div class="sc-row"><div class="sc-th">${(o.items || []).slice(0, 6).map(i => `<img src="${esc(i.img || placeholderImg())}" loading="lazy" alt="">`).join('')}</div>
      ${no ? `<button class="sc-mini" data-back="${esc(o.id)}">↩️ Remettre</button>` : done(o) ? '' : `<button class="sc-call" data-call="${esc(o.id)}">📞 Appeler</button>`}</div>
    </div>`;
  }
  const EMPTY = {todo: ['Tout est fait 👏', 'Les nouvelles commandes du site arrivent ici toutes seules.'], nrp: ['Personne ici', 'Les clientes qui ne répondent pas apparaissent ici.'], recall: ['Aucun rappel prévu', 'Les rappels que vous programmez apparaissent ici.'], ok: ['Aucune confirmée', 'Les commandes confirmées du site apparaissent ici.'], no: ['Aucune annulée', 'Les commandes annulées, avec leur motif, apparaissent ici.']};
  function render(){
    const el = document.getElementById('sc-body'); if(!el || !me()) return;
    const l = listOf(tab), shown = l.filter(match), n = queue().length;
    const list = shown.slice(0, 80).map(card).join('') || `<div class="empty"><h3>${q ? 'Aucun résultat' : EMPTY[tab][0]}</h3><p>${q ? 'Essayez un autre nom ou numéro.' : EMPTY[tab][1]}</p></div>`;
    el.innerHTML = `
      <button class="sc-next" id="sc-next" ${n ? '' : 'disabled'}>${n ? `▶️ Commencer les appels <b>${n}</b>` : '✅ Aucun appel en attente'}</button>
      <div class="sc-chips">${TABS.map(([k, t]) => `<button class="chip ${tab === k ? 'active' : ''}" data-t="${k}">${t} <b>${listOf(k).length}</b></button>`).join('')}</div>
      <button class="sc-stat-btn" id="sc-stat">📊 Résultats ${statsOpen ? '▲' : '▼'}</button>${statsOpen ? statsHtml() : ''}
      <div id="sc-list">${list}</div>`;
    el.querySelector('#sc-next').onclick = () => { const o = queue().find(x => !locked(x)) || queue()[0]; if(o) open(o.id); };
    el.querySelector('#sc-stat').onclick = () => { statsOpen = !statsOpen; render(); };
    el.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { tab = b.dataset.t; render(); });
    el.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { period = b.dataset.p; render(); });
    el.querySelectorAll('[data-open]').forEach(b => b.onclick = () => { const id = b.dataset.open, o = all().find(x => x.id === id); if(!o) return; done(o) ? showOrderDetail(id) : open(id); });
    el.querySelectorAll('[data-call]').forEach(b => b.onclick = e => { e.stopPropagation(); const o = all().find(x => x.id === b.dataset.call); if(o){ open(o.id); dial(o, o.customer.phone); } });
    el.querySelectorAll('[data-back]').forEach(b => b.onclick = async e => { e.stopPropagation(); if(await confirmDialog({title: 'Remettre cette commande à confirmer ?', text: 'Les articles seront retirés du stock à nouveau.', ok: 'Oui, remettre', cancel: 'Non'})) bringBack(b.dataset.back); });
  }

  /* ---------- fiche d'appel ---------- */
  function checks(o){
    const c = o.customer || {}, desk = c.deliveryType === 'stopdesk';
    return ['Nom et numéro', 'Articles et couleurs', 'Taille' + (size(o) ? ' : ' + size(o) : ''), desk ? 'Bureau : ' + (c.commune || '?') : 'Adresse : ' + ([c.commune, c.address].filter(Boolean).join(', ') || '?'), 'Total à payer : ' + da(o.total), 'Elle sera disponible à la livraison'];
  }
  function open(id){
    const o = all().find(x => x.id === id); if(!o) return;
    openId = id; mode = ''; draft = {note: '', checks: {}, at: '', later: '', pick: null, reason: ''};
    sheet(); const m = document.getElementById('siteConfirmModal'); m.classList.add('show'); m.querySelector('.sc-sheet').scrollTop = 0;
  }
  function close(){ openId = null; const m = document.getElementById('siteConfirmModal'); if(m) m.classList.remove('show'); }
  function nextOne(id){
    render(); badge();
    const o = queue().find(x => x.id !== id && !locked(x));
    if(o && document.getElementById('siteConfirmModal').classList.contains('show')) open(o.id); else close();
  }
  function colorsHtml(o){
    const i = draft.pick, it = o.items[i], p = (typeof products !== 'undefined' ? products : []).find(x => x.id === (it || {}).productId);
    if(!p || !(p.colors || []).length) return '';
    return `<div class="sc-colors">${p.colors.map((c, k) => { const cur = it.code ? String(c.code) === String(it.code) : it.colorIndex === k, n = Number(c.qty) || 0;
      return cur || n >= (Number(it.qty) || 1) ? `<button class="${cur ? 'cur' : ''}" data-color="${k}" ${cur ? 'disabled' : ''}><img src="${esc(c.img || placeholderImg())}" alt=""><small>${cur ? 'Choisie' : n + ' en stock'}</small></button>` : ''; }).join('')}</div>`;
  }
  const local = d => isoDay(d) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  function quick(){
    const n = new Date(), a = (d, h) => { const x = new Date(n); x.setDate(x.getDate() + d); x.setHours(h, 0, 0, 0); return x; };
    return [['Dans 1 h', new Date(n.getTime() + 36e5)], ['Ce soir 18h', a(0, 18)], ['Demain 10h', a(1, 10)], ['Demain 17h', a(1, 17)]].filter(x => x[1] > n);
  }
  function sheet(){
    const m = document.getElementById('siteConfirmModal'), o = all().find(x => x.id === openId); if(!m) return;
    if(!o || done(o)){ if(m.classList.contains('show')) close(); return; }
    const c = o.customer || {}, cc = cf(o), l = locked(o), ship = Number(o.site && o.site.shipping) || 0, bad = problems(o), log = (cc.log || []).slice().reverse(), box = m.querySelector('.sc-sheet'), y = box.scrollTop;
    const tel = (p, n) => p ? `<div class="sc-tel"><b dir="ltr">${esc(p)}</b><button class="sc-call" data-dial="${n}">📞 Appeler</button><button class="sc-ic" data-copyp="${n}" aria-label="Copier le numéro">⧉</button></div>` : '';
    box.innerHTML = `
      <div class="sc-bar-top"><button id="sc-close">← Retour</button><span>${esc(num(o))} · ${ago(o.createdAt)}</span><button id="sc-edit">✏️ Modifier</button></div>
      ${stateLine(o)}
      <h3>${esc(c.name || 'Cliente')}</h3>
      <div class="sc-hist">${histHtml(o)}</div>
      ${tel(c.phone, 1)}${tel(c.phone2, 2)}
      ${bad.length ? `<div class="sc-warn">⚠️ À corriger avant de confirmer : ${esc(bad.join(', '))}</div>` : ''}
      <div class="sc-box"><div class="sc-h">Commande</div>
        ${(o.items || []).map((i, k) => { const p = (typeof products !== 'undefined' ? products : []).find(x => x.id === i.productId), can = p && (p.colors || []).length > 1;
          return `<div class="sc-item"><img src="${esc(i.img || placeholderImg())}" data-zoom="${k}" alt=""><div><b dir="auto">${Number(i.qty) > 1 ? i.qty + ' × ' : ''}${esc(i.name)}</b><small>${da(i.price)}</small></div>${can ? `<button class="sc-mini" data-pick="${k}">🎨 Couleur</button>` : ''}</div>${draft.pick === k ? colorsHtml(o) : ''}`; }).join('')}
        <div class="sc-sum"><span>Livraison ${c.deliveryType === 'stopdesk' ? 'au bureau' : 'à domicile'}</span><b>${ship ? da(ship) : '—'}</b></div>
        <div class="sc-sum big"><span>Total</span><b>${da(o.total)}</b></div>
        <div class="sc-addr">${c.deliveryType === 'stopdesk' ? '🏢' : '🏠'} ${esc([c.wilaya, c.commune, c.address].filter(Boolean).join(' · '))}</div>
        ${o.note ? `<div class="sc-note">${esc(o.note).replace(/\n/g, '<br>')}</div>` : ''}</div>
      <div class="sc-box"><div class="sc-h">À vérifier avec la cliente</div>${checks(o).map((t, i) => `<label class="sc-ck"><input type="checkbox" data-ck="${i}" ${draft.checks[i] ? 'checked' : ''}><span>${esc(t)}</span></label>`).join('')}</div>
      <div class="sc-box"><div class="sc-h">Résultat de l'appel</div>
        <textarea id="sc-note" rows="2" placeholder="Note (facultatif) : ex. veut la livraison jeudi">${esc(draft.note)}</textarea>
        <div class="sc-res"><button class="ok ${mode === 'ok' ? 'on' : ''}" data-m="ok">✅ Confirmée</button><button class="nrp" data-m="nrp">📵 Ne répond pas</button><button class="recall ${mode === 'recall' ? 'on' : ''}" data-m="recall">⏰ Rappeler</button><button class="no ${mode === 'no' ? 'on' : ''}" data-m="no">❌ Annulée</button></div>
        ${mode === 'ok' ? `<div class="sc-sub-box"><label>Envoyer à ZR</label><div class="sc-chips"><button class="chip ${draft.later ? '' : 'active'}" data-now>Maintenant</button><input type="date" id="sc-later" min="${isoDay(new Date(Date.now() + 864e5))}" value="${esc(draft.later)}" aria-label="Date d'envoi"></div><button class="sc-go ok" id="sc-do-ok">${draft.later ? 'Confirmer et envoyer ce jour-là' : 'Confirmer et envoyer à ZR'}</button></div>` : ''}
        ${mode === 'recall' ? `<div class="sc-sub-box"><div class="sc-chips">${quick().map(([t, d]) => `<button class="chip ${draft.at === local(d) ? 'active' : ''}" data-at="${local(d)}">${t}</button>`).join('')}</div><input type="datetime-local" id="sc-at" value="${esc(draft.at)}" aria-label="Jour et heure du rappel"><button class="sc-go recall" id="sc-do-recall">Programmer le rappel</button></div>` : ''}
        ${mode === 'no' ? `<div class="sc-sub-box"><div class="sc-chips">${REASONS.map(r => `<button class="chip ${draft.reason === r ? 'active' : ''}" data-r="${esc(r)}">${esc(r)}</button>`).join('')}</div><button class="sc-go no" id="sc-do-no">Annuler et remettre le stock</button></div>` : ''}
        ${(cc.n || 0) >= 3 ? `<div class="sc-warn">📵 ${cc.n} essais sans réponse : envoyez « Dernier rappel », puis annulez si elle ne répond pas.</div>` : ''}</div>
      <div class="sc-box"><div class="sc-h">Messages prêts</div>${MSG.map((t, i) => `<div class="sc-msg"><span>${esc(t[0])}</span><button class="wa" data-wa="${i}">WhatsApp</button><button data-sms="${i}">SMS</button><button data-cp="${i}" aria-label="Copier">⧉</button></div>`).join('')}</div>
      ${log.length ? `<div class="sc-box"><div class="sc-h">Historique</div>${log.map(e => `<div class="sc-log"><b>${esc(RES[e.r] || e.r)}</b><small>${when(e.at)}${e.by ? ' · ' + esc(e.by) : ''}</small>${e.t ? `<span>${esc(e.t)}</span>` : ''}</div>`).join('')}</div>` : ''}`;
    box.scrollTop = y;
    const $ = s => box.querySelector(s), on = (s, f) => box.querySelectorAll(s).forEach(b => b.onclick = () => f(b));
    $('#sc-close').onclick = close; $('#sc-edit').onclick = () => edit(o.id);
    $('#sc-note').oninput = e => { draft.note = e.target.value; };
    on('[data-dial]', b => dial(o, b.dataset.dial === '1' ? c.phone : c.phone2)); on('[data-copyp]', b => copyPhone(b.dataset.copyp === '1' ? c.phone : c.phone2));
    on('[data-zoom]', b => { const i = o.items[b.dataset.zoom]; if(window.openImgViewer) window.openImgViewer(b.src, i.productId, i.colorIndex == null ? null : i.colorIndex, i.name); });
    on('[data-pick]', b => { const k = Number(b.dataset.pick); draft.pick = draft.pick === k ? null : k; sheet(); }); on('[data-color]', b => setColor(o.id, draft.pick, Number(b.dataset.color)));
    box.querySelectorAll('[data-ck]').forEach(b => b.onchange = () => { draft.checks[b.dataset.ck] = b.checked; });
    on('[data-m]', b => { if(b.dataset.m === 'nrp') return nrp(o.id); mode = mode === b.dataset.m ? '' : b.dataset.m; sheet(); });
    on('[data-now]', () => { draft.later = ''; sheet(); }); on('[data-at]', b => { draft.at = b.dataset.at; sheet(); }); on('[data-r]', b => { draft.reason = b.dataset.r; sheet(); });
    if($('#sc-later')) $('#sc-later').onchange = e => { draft.later = e.target.value; sheet(); };
    if($('#sc-at')) $('#sc-at').onchange = e => { draft.at = e.target.value; sheet(); };
    if($('#sc-do-ok')) $('#sc-do-ok').onclick = () => confirmOrder(o.id);
    if($('#sc-do-recall')) $('#sc-do-recall').onclick = () => recall(o.id);
    if($('#sc-do-no')) $('#sc-do-no').onclick = () => cancelOrder(o.id);
    on('[data-wa]', b => send(o, b.dataset.wa, 'wa')); on('[data-sms]', b => send(o, b.dataset.sms, 'sms')); on('[data-cp]', b => send(o, b.dataset.cp, 'copy'));
  }

  /* 🔔 toucher la notification « SITE » : cette page s'ouvre sur la bonne commande (attend la connexion et les données) */
  window.openSiteOrder = id => {
    let n = 0;
    const t = setInterval(() => {
      if(++n > 80) return clearInterval(t);
      const b = document.querySelector('.tab-btn[data-tab="siteconfirm"]'); if(!b || !me() || !all().length) return;
      const o = all().find(x => x.id === id);
      if(!active()) b.click();
      if(o || n > 30){ clearInterval(t); if(o && !done(o)) open(id); }
    }, 400);
  };

  /* ---------- mise à jour automatique + rappels ---------- */
  function badge(){
    const b = document.getElementById('sc-badge'); if(!b) return;
    const n = me() ? queue().length : 0; b.textContent = n > 99 ? '99+' : n; b.style.display = n ? 'flex' : 'none';
  }
  const active = () => { const v = document.getElementById('view-siteconfirm'); return !!v && v.classList.contains('active'); };
  function refresh(force){
    badge(); if(!active() || document.hidden) return;
    render();
    const a = document.activeElement;
    if(openId && (force || !(a && a.closest && a.closest('#siteConfirmModal') && /TEXTAREA|INPUT/.test(a.tagName) && a.type !== 'checkbox'))) sheet();
  }
  const warned = new Set();
  function tick(){
    if(!me()) return;
    listen();
    site().filter(o => st(o) === 'recall' && due(o) && Date.now() - Date.parse(cf(o).next) < 10 * 60000).forEach(o => {
      const k = o.id + cf(o).next; if(warned.has(k)) return; warned.add(k);
      toast('⏰ À rappeler maintenant : ' + ((o.customer || {}).name || num(o))); try{ alertNotif(); }catch(e){}
    });
    badge(); if(active() && !openId && !document.hidden && !(document.activeElement && document.activeElement.id === 'sc-q')) render();
  }

  function install(){
    if(document.getElementById('view-siteconfirm')) return;
    const nav = document.querySelector('.sidebar-nav'), main = document.querySelector('.main-content'); if(!nav || !main) return;
    const b = document.createElement('button');
    b.className = 'tab-btn'; b.dataset.tab = 'siteconfirm'; b.title = 'Confirmation site'; b.style.position = 'relative';
    b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="#7cc4ff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="2.8" y="13.5" width="4" height="6" rx="1.6"/><rect x="17.2" y="13.5" width="4" height="6" rx="1.6"/><path d="M19.2 19.5c0 1.5-1.6 2.3-4.2 2.3"/></svg><span id="sc-badge"></span>';
    nav.appendChild(b);
    const s = document.createElement('section'); s.className = 'view'; s.id = 'view-siteconfirm';
    s.innerHTML = '<div class="sc-title">Confirmation des commandes du site</div><input type="search" id="sc-q" placeholder="Nom, téléphone, wilaya, n° de commande" autocomplete="off"><div id="sc-body"></div>';
    main.appendChild(s);
    s.querySelector('#sc-q').oninput = e => { q = e.target.value; render(); };
    const m = document.createElement('div'); m.id = 'siteConfirmModal'; m.innerHTML = '<div class="sc-sheet"></div>'; document.body.appendChild(m);
    b.addEventListener('click', () => {
      if(document.activeElement && document.activeElement.blur) document.activeElement.blur();
      document.querySelectorAll('.tab-btn').forEach(x => x.classList.remove('active')); document.querySelectorAll('.view').forEach(x => x.classList.remove('active'));
      b.classList.add('active'); s.classList.add('active'); try{ closeSidebar(); }catch(e){}
      listen(); render(); try{ loadOrders().then(() => refresh()); loadProducts(); }catch(e){}
    });
    const old = window.zrOnOrders; window.zrOnOrders = function(){ if(old) old.apply(this, arguments); refresh(); };
    setInterval(tick, 20000); setTimeout(tick, 4000);
    const lo = document.getElementById('btn-logout'); if(lo) lo.addEventListener('click', () => { if(cancelUnsub){ cancelUnsub(); cancelUnsub = null; } cancelled = []; close(); badge(); });
  }
  const css = document.createElement('style');
  css.textContent = `
    #sc-q,#sc-note,#sc-at,#sc-later{border:1.5px solid var(--line);border-radius:12px;background:var(--card);color:var(--plum);font:inherit;font-size:15px;padding:11px 12px;box-sizing:border-box;resize:vertical;}
    #sc-badge{display:none;position:absolute;top:1px;right:0;background:#2f8fe0;color:#fff;font-size:10px;font-weight:800;min-width:16px;height:16px;border-radius:20px;align-items:center;justify-content:center;padding:0 4px;}
    .sc-title{font-weight:800;font-size:18px;color:var(--plum);margin:4px 0 10px;} #sc-q{width:100%;margin-bottom:10px;}
    .sc-next{width:100%;border:none;border-radius:16px;background:#1f7a4a;color:#fff;font:inherit;font-weight:800;font-size:16px;padding:15px;margin-bottom:12px;cursor:pointer;} .sc-next b{background:#fff;color:#1f7a4a;border-radius:20px;padding:2px 10px;margin-left:6px;} .sc-next:disabled{background:var(--line);color:var(--mauve-dark);}
    .sc-chips{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;align-items:center;} .sc-chips .chip b{opacity:.75;margin-left:3px;}
    .sc-stat-btn{width:100%;border:1.5px solid var(--line);background:var(--card);color:var(--plum);border-radius:12px;padding:10px;font:inherit;font-weight:700;margin-bottom:10px;}
    .sc-stats{background:var(--card);border:1.5px solid var(--line);border-radius:14px;padding:12px;margin-bottom:12px;}
    .sc-kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;} .sc-kpis div{text-align:center;background:var(--cream);border-radius:12px;padding:9px 4px;} .sc-kpis b{display:block;font-size:19px;color:var(--plum);} .sc-kpis small{font-size:11px;line-height:1.25;display:block;color:var(--mauve-dark);} .sc-stats .g,.sc-hist .g{color:#15803d;} .sc-stats .r,.sc-hist .r{color:#b91c1c;} .sc-hist .w{color:#9a5b00;}
    .sc-h{font-weight:800;color:var(--plum);font-size:14px;margin:0 0 8px;} .sc-stats .sc-h{margin-top:12px;}
    .sc-bar{display:grid;grid-template-columns:150px 1fr 24px;gap:8px;align-items:center;font-size:12.5px;margin-bottom:5px;} .sc-bar i{height:9px;border-radius:6px;background:var(--mauve);} .sc-bar b{text-align:right;}
    .sc-team{display:flex;gap:12px;font-size:13.5px;padding:6px 0;border-top:1px solid var(--line);} .sc-team b{flex:1;}
    .sc-card{background:var(--card);border:1.5px solid var(--line);border-radius:16px;padding:12px;margin-bottom:10px;cursor:pointer;} .sc-card.new{border-color:#7fb5e6;} .sc-card.recall{border-color:#9c8ad8;} .sc-card.nrp{border-color:#e2b25c;}
    .sc-st{display:inline-block;font-size:12px;font-weight:800;border-radius:999px;padding:4px 10px;margin-bottom:7px;} .sc-st.new{background:#e2f0fd;color:#134f86;} .sc-st.nrp{background:#fff0d2;color:#7a4b00;} .sc-st.recall{background:#ebe6fb;color:#46318f;} .sc-st.no{background:#f8dedb;color:#8b2d25;} .sc-st.lock{background:#dcf3e6;color:#14532d;}
    .sc-top{display:flex;justify-content:space-between;gap:8px;font-size:16px;color:var(--plum);} .sc-top span{font-weight:800;white-space:nowrap;} .sc-sub{font-size:13px;margin-top:3px;color:var(--mauve-dark);line-height:1.45;}
    .sc-warn{background:#fff0d2;color:#6b4200;border-radius:10px;padding:7px 10px;font-size:13px;font-weight:700;margin-top:8px;}
    .sc-row{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:9px;} .sc-th{display:flex;flex:1;min-width:0;overflow:hidden;} .sc-th img{width:40px;height:40px;border-radius:50%;object-fit:cover;border:2px solid var(--card);margin-right:-8px;}
    .sc-call{border:none;border-radius:12px;background:#1f7a4a;color:#fff;font:inherit;font-weight:800;font-size:14px;padding:11px 15px;white-space:nowrap;cursor:pointer;} .sc-mini,.sc-ic{border:1.5px solid var(--line);background:var(--cream);color:var(--plum);border-radius:10px;font:inherit;font-weight:700;font-size:13px;padding:9px 11px;white-space:nowrap;cursor:pointer;}
    #siteConfirmModal{position:fixed;inset:0;background:var(--cream);z-index:70;display:none;justify-content:center;} #siteConfirmModal.show{display:flex;} #siteConfirmModal.busy{pointer-events:none;} #siteConfirmModal.busy .sc-sheet{opacity:.55;}
    html[data-theme="dark"] #siteConfirmModal{filter:invert(1) hue-rotate(180deg);}
    .sc-sheet{width:100%;max-width:560px;overflow-y:auto;padding:0 14px calc(40px + env(safe-area-inset-bottom));box-sizing:border-box;color:var(--plum);} .sc-sheet h3{font-size:22px;margin:2px 0 6px;}
    .sc-bar-top{position:sticky;top:0;z-index:2;background:var(--cream);display:flex;align-items:center;justify-content:space-between;gap:8px;padding:calc(10px + env(safe-area-inset-top)) 0 10px;font-size:13px;font-weight:700;} .sc-bar-top button{border:1.5px solid var(--line);background:var(--card);color:var(--plum);border-radius:12px;font:inherit;font-weight:800;font-size:14px;padding:10px 12px;}
    .sc-hist{display:flex;flex-wrap:wrap;gap:6px 12px;font-size:13px;font-weight:700;margin-bottom:8px;} .sc-tel{display:flex;align-items:center;gap:8px;margin-bottom:8px;} .sc-tel b{flex:1;font-size:19px;letter-spacing:.4px;}
    .sc-box{background:var(--card);border:1.5px solid var(--line);border-radius:16px;padding:12px;margin-top:12px;} .sc-item{display:flex;align-items:center;gap:10px;padding:6px 0;} .sc-item img{width:54px;height:54px;border-radius:12px;object-fit:cover;} .sc-item div{flex:1;min-width:0;font-size:14px;} .sc-item b{display:block;text-align:left;} .sc-item small{display:block;color:var(--mauve-dark);}
    .sc-colors{display:flex;gap:8px;overflow-x:auto;padding:4px 0 10px;} .sc-colors button{border:2px solid var(--line);background:none;border-radius:14px;padding:4px;color:var(--plum);font:inherit;flex-shrink:0;} .sc-colors button.cur{border-color:#1f7a4a;} .sc-colors img{width:74px;height:92px;object-fit:cover;border-radius:10px;display:block;} .sc-colors small{font-size:11px;font-weight:700;}
    .sc-sum{display:flex;justify-content:space-between;font-size:14px;padding-top:7px;margin-top:5px;border-top:1px solid var(--line);} .sc-sum.big{font-size:18px;font-weight:800;border:none;margin:0;} .sc-addr{font-size:14px;margin-top:8px;line-height:1.45;} .sc-note{font-size:13px;background:var(--cream);border-radius:10px;padding:8px 10px;margin-top:8px;line-height:1.5;}
    .sc-ck{display:flex;align-items:center;gap:10px;font-size:15px;padding:9px 0;margin:0;border-top:1px solid var(--line);font-weight:500;color:var(--plum);text-transform:none;letter-spacing:0;} .sc-ck:first-of-type{border:none;} .sc-ck input{width:22px;height:22px;flex-shrink:0;accent-color:#1f7a4a;margin:0;padding:0;}
    #sc-note{width:100%;margin-bottom:8px;} .sc-res{display:grid;grid-template-columns:1fr 1fr;gap:8px;} .sc-res button{border:2px solid;border-radius:14px;font:inherit;font-weight:800;font-size:14.5px;padding:14px 6px;background:var(--card);cursor:pointer;} .sc-res .ok{color:#14643a;border-color:#58ae7f;} .sc-res .nrp{color:#7a4b00;border-color:#e2b25c;} .sc-res .recall{color:#46318f;border-color:#a797de;} .sc-res .no{color:#8b2d25;border-color:#dd9a93;} .sc-res .ok.on{background:#dcf3e6;} .sc-res .recall.on{background:#ebe6fb;} .sc-res .no.on{background:#f8dedb;}
    .sc-sub-box{margin-top:12px;} .sc-sub-box label{font-size:13px;font-weight:700;} .sc-sub-box input{width:auto;flex:1;min-width:140px;} #sc-at{width:100%;margin-bottom:10px;} .sc-go{width:100%;border:none;border-radius:14px;color:#fff;font:inherit;font-weight:800;font-size:16px;padding:15px;cursor:pointer;} .sc-go.ok{background:#1f7a4a;} .sc-go.recall{background:#5b45ad;} .sc-go.no{background:#a4483f;}
    .sc-msg{display:flex;align-items:center;gap:6px;padding:7px 0;border-top:1px solid var(--line);font-size:13.5px;} .sc-msg:first-of-type{border:none;} .sc-msg span{flex:1;} .sc-msg button{border:1.5px solid var(--line);background:var(--cream);color:var(--plum);border-radius:10px;padding:9px 10px;font:inherit;font-size:13px;font-weight:700;} .sc-msg .wa{background:#1a7f45;border-color:#1a7f45;color:#fff;}
    .sc-log{font-size:13px;padding:7px 0;border-top:1px solid var(--line);} .sc-log:first-of-type{border:none;} .sc-log small{margin-left:8px;color:var(--mauve-dark);} .sc-log span{display:block;margin-top:2px;}`;
  document.head.appendChild(css);
  install(); document.addEventListener('DOMContentLoaded', install);
})();
