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
  // commande lue sur le serveur avant que la liste en direct soit à jour : gardée jusqu'à la prochaine vraie synchro
  let ahead = null;
  const all = () => {
    if(typeof orders === 'undefined') return [];
    if(ahead && !orders.some(o => o.id === ahead.id)) orders.push(ahead);
    return orders;
  };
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
  // icônes dessinées (trait) : une seule famille pour toute la page
  const IC = {phone: '<path d="M5.2 3.8h3.1l1.6 4-2 1.5a12 12 0 0 0 6.8 6.8l1.5-2 4 1.6v3.1a1.8 1.8 0 0 1-2 1.8A16.6 16.6 0 0 1 3.4 5.8a1.8 1.8 0 0 1 1.8-2z"/>', miss: '<path d="M5.2 3.8h3.1l1.6 4-2 1.5a12 12 0 0 0 6.8 6.8l1.5-2 4 1.6v3.1a1.8 1.8 0 0 1-2 1.8A16.6 16.6 0 0 1 3.4 5.8a1.8 1.8 0 0 1 1.8-2z"/><path d="M15.5 3.5l5 5M20.5 3.5l-5 5"/>', clock: '<circle cx="12" cy="12" r="8.6"/><path d="M12 7v5.2l3.4 2"/>', check: '<path d="M4.5 12.6l5 5L19.8 7"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', pin: '<path d="M12 21s7-6.2 7-11.3A7 7 0 0 0 5 9.7C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.8" r="2.4"/>', home: '<path d="M4 11l8-7 8 7v8.5a1 1 0 0 1-1 1h-4.6v-6h-4.8v6H5a1 1 0 0 1-1-1z"/>', desk: '<path d="M5 20.5V5a1.2 1.2 0 0 1 1.2-1.2h7.6A1.2 1.2 0 0 1 15 5v15.5M15 10h3.2a1 1 0 0 1 1 1v9.5M3.5 20.5h17M8.2 8h3.6M8.2 12h3.6M8.2 16h3.6"/>', next: '<path d="M5 12h14M13 6l6 6-6 6"/>', back: '<path d="M19 12H5M11 6l-6 6 6 6"/>', chev: '<path d="M6 9.5l6 6 6-6"/>', chart: '<path d="M4 20h16M7 16.5v-5M12 16.5V6M17 16.5V9.5"/>', search: '<circle cx="11" cy="11" r="6.4"/><path d="M16 16l4.2 4.2"/>', edit: '<path d="M4.5 19.5l.9-4L16 4.9a1.7 1.7 0 0 1 2.4 0l.7.7a1.7 1.7 0 0 1 0 2.4L8.5 18.6z"/>', copy: '<rect x="8.5" y="8.5" width="11" height="11.5" rx="2.4"/><path d="M15.5 5.6A1.8 1.8 0 0 0 13.8 4H6.3a1.8 1.8 0 0 0-1.8 1.8v8a1.8 1.8 0 0 0 1.4 1.7"/>', warn: '<path d="M12 4.2l8.6 15H3.4zM12 10v4.2M12 16.8v.1"/>', spark: '<path d="M12 3.8l2 6.2 6.2 2-6.2 2-2 6.2-2-6.2-6.2-2 6.2-2z"/>', chat: '<path d="M20 11.5a7.7 7.7 0 0 1-11.3 6.8L4.4 19.6l1.3-4.1A7.7 7.7 0 1 1 20 11.5z"/>', bag: '<path d="M5.5 8.5h13l1 11.5h-15zM8.8 8.5V7.2a3.2 3.2 0 0 1 6.4 0v1.3"/>', list: '<path d="M4.5 6.8l1.4 1.4 2.4-2.8M4.5 13.4l1.4 1.4 2.4-2.8M11.5 7h8M11.5 13.6h8M11.5 19.4h8M5 19.4h1.6"/>', drop: '<path d="M12 3.8s6 6.1 6 10.2a6 6 0 0 1-12 0c0-4.1 6-10.2 6-10.2z"/>', undo: '<path d="M8.5 5L4.5 9l4 4M5 9h9a5.5 5.5 0 0 1 0 11h-3"/>'};
  const ic = n => `<svg class="sc-i" viewBox="0 0 24 24" aria-hidden="true">${IC[n]}</svg>`;
  const plain = t => String(t || '').replace(/^[^\p{L}\p{N}]+/u, '');   // sans l'emoji du début
  const ini = o => (first(o).match(/[\p{L}\p{N}]/u) || ['?'])[0].toUpperCase();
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
      const rec = Object.assign({}, o, {cancelledAt: now, cancelledBy: me(), cancelReason: reason, siteSync: 'wait', cf: Object.assign({}, c, {st: 'no', firstAt: c.firstAt || now, next: '', log: (c.log || []).concat(entry('no', reason + (note ? ' — ' + note : ''))).slice(-60)})});
      delete rec.cf.lock;
      writeProducts(tx, map);
      tx.set(db.collection('siteCancelled').doc(id), rec);
      tx.delete(ref(id));
    }));
    if(!ok) return;
    toast('❌ Annulée — stock remis');
    tellSite(all().find(o => o.id === id) || cancelled.find(o => o.id === id));
    nextOne(id);
  }
  /* le site fait pareil : annulée ici → annulée là-bas ; remise ici → remise là-bas (si ça échoue, le relais réessaie) */
  function tellSite(o){ const n = o && o.site && Number(o.site.id); if(n && window.zrCall) window.zrCall('/woo/push', {id: n}).catch(() => {}); }
  // commande du site supprimée depuis « Commandes » (stock déjà remis) = annulée : gardée dans « Annulées », et annulée sur le site
  window.siteDeleted = async o => {
    if(!isSite(o) || (o.zr && (o.zr.stage === 'delivered' || o.zr.stage === 'returned'))) return;
    const now = new Date().toISOString(), c = cf(o), rec = Object.assign({}, o, {cancelledAt: now, cancelledBy: me(), cancelReason: '🗑️ Supprimée', siteSync: 'wait', cf: Object.assign({}, c, {st: 'no', next: '', log: (c.log || []).concat(entry('no', 'Supprimée')).slice(-60)})});
    delete rec.zr; delete rec.cf.lock;
    try{ await db.collection('siteCancelled').doc(o.id).set(rec); tellSite(o); }catch(e){ console.warn('site', e); }
  };
  async function bringBack(id){
    const was = cancelled.find(o => o.id === id);
    const ok = await guard(() => db.runTransaction(async tx => {
      const cr = db.collection('siteCancelled').doc(id), d = await tx.get(cr);
      if(!d.exists) throw stop('Déjà remise à confirmer');
      const live = await tx.get(ref(id)); if(live.exists) throw stop('Cette commande existe déjà');
      const o = d.data(), map = await readProducts(tx, o.items || []);
      (o.items || []).forEach(it => { const p = map[it.productId]; if(!p) return; const x = piece(p, it), n = Number(it.qty) || 0;
        if((Number(x.qty) || 0) < n) throw stop('Plus assez de stock : ' + it.name);
        x.qty = Number(x.qty) - n; });
      ['cancelledAt', 'cancelledBy', 'cancelReason', 'siteSync'].forEach(k => delete o[k]);
      o.toConfirm = true; o.cf = Object.assign({}, cf(o), {st: 'new', next: '', log: (cf(o).log || []).concat(entry('back')).slice(-60)});
      writeProducts(tx, map); tx.set(ref(id), o); tx.delete(cr);
    }));
    if(ok){ toast('↩️ Remise dans « À appeler »'); tellSite(was); }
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
    const h = history(o), b = [], pl = n => n > 1 ? 's' : '';
    if(h.ok) b.push(`<span class="g">${ic('check')}${h.ok} livrée${pl(h.ok)}</span>`);
    if(h.ret) b.push(`<span class="r">${ic('undo')}${h.ret} retour${pl(h.ret)}</span>`);
    if(h.no) b.push(`<span class="r">${ic('x')}${h.no} annulée${pl(h.no)}</span>`);
    if(h.open.length) b.push(`<span class="w">${ic('bag')}${h.open.length} autre${pl(h.open.length)} en cours</span>`);
    return b.length ? b.join('') : `<span>${ic('spark')}Première commande</span>`;
  }

  /* ---------- statistiques ---------- */
  function inPeriod(o, period){
    if(period === 'all') return true;
    const d = new Date(o.createdAt || 0);
    return period === '1' ? isoDay(d) === isoDay(new Date()) : Date.now() - d.getTime() < Number(period) * 864e5;
  }
  function stats(per){
    const inP = o => inPeriod(o, per), live = site().filter(inP), no = cancelled.filter(inP), ok = live.filter(done), wait = live.filter(o => !done(o)), dec = ok.length + no.length;
    const firsts = live.concat(no).filter(o => cf(o).firstAt).map(o => (Date.parse(cf(o).firstAt) - Date.parse(o.createdAt)) / 60000).sort((a, b) => a - b), med = firsts.length ? firsts[Math.floor(firsts.length / 2)] : null;
    const dl = ok.filter(o => o.zr && o.zr.stage === 'delivered').length, rt = ok.filter(o => o.zr && o.zr.stage === 'returned').length;
    const count = (l, f) => Object.entries(l.reduce((m, x) => { const k = f(x); if(k) m[k] = (m[k] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]);
    const team = {}; ok.forEach(o => { const n = cf(o).okBy; if(n) (team[n] = team[n] || {ok: 0, no: 0}).ok++; }); no.forEach(o => { const n = o.cancelledBy; if(n) (team[n] = team[n] || {ok: 0, no: 0}).no++; });
    return {all: live.length + no.length, ok: ok.length, no: no.length, wait: wait.length, rate: dec ? Math.round(ok.length * 100 / dec) : null, med, dl, rt, reasons: count(no, o => o.cancelReason), team: Object.entries(team).sort((a, b) => b[1].ok - a[1].ok)};
  }
  const mins = m => m == null ? '—' : m < 60 ? Math.round(m) + ' min' : m < 2880 ? Math.round(m / 60) + ' h' : Math.round(m / 1440) + ' j';
  function statsHtml(){
    const s = stats(period), f = s.dl + s.rt;
    return `<div class="sc-stats">
      <div class="sc-chips">${[['1', "Aujourd'hui"], ['7', '7 jours'], ['30', '30 jours'], ['all', 'Tout']].map(([k, l]) => `<button class="chip ${period === k ? 'active' : ''}" data-p="${k}">${l}</button>`).join('')}</div>
      <div class="sc-kpis"><div><b>${s.all}</b><small>Reçues</small></div><div><b class="g">${s.ok}</b><small>Confirmées</small></div><div><b class="r">${s.no}</b><small>Annulées</small></div>
        <div><b>${s.rate == null ? '—' : s.rate + '%'}</b><small>Taux de confirmation</small></div><div><b>${mins(s.med)}</b><small>Délai du 1<sup>er</sup> contact</small></div><div><b>${f ? Math.round(s.dl * 100 / f) + '%' : '—'}</b><small>Livrées après confirmation</small></div></div>
      ${s.reasons.length ? `<div class="sc-h">Pourquoi elles annulent</div>${s.reasons.map(([r, n]) => `<div class="sc-bar"><span>${esc(plain(r))}</span><i style="width:${Math.round(n * 100 / s.reasons[0][1])}%"></i><b>${n}</b></div>`).join('')}` : ''}
      ${s.team.length ? `<div class="sc-h">Équipe</div>${s.team.map(([n, t]) => `<div class="sc-team"><b>${esc(n)}</b><span class="g">${t.ok} conf.</span><span class="r">${t.no} ann.</span><span>${Math.round(t.ok * 100 / (t.ok + t.no))}%</span></div>`).join('')}` : ''}
    </div>`;
  }

  /* ---------- page ---------- */
  const TABS = [['todo', 'À appeler', 'phone'], ['nrp', 'Ne répond pas', 'miss'], ['recall', 'Rappels', 'clock'], ['ok', 'Confirmées', 'check'], ['no', 'Annulées', 'x']];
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
    if(l) return `<div class="sc-st lock">${ic('phone')}${esc(l)} est en train de l'appeler</div>`;
    if(s === 'nrp') return `<div class="sc-st nrp">${ic('miss')}${c.n || 1} appel${(c.n || 1) > 1 ? 's' : ''} sans réponse · ${due(o) ? 'à rappeler maintenant' : when(c.next)}</div>`;
    if(s === 'recall') return `<div class="sc-st recall">${ic('clock')}${due(o) ? 'À rappeler maintenant' : 'Rappel ' + when(c.next)}</div>`;
    if(s === 'new') return `<div class="sc-st new"><i></i>Nouvelle · ${ago(o.createdAt)}</div>`;
    return '';
  }
  function card(o){
    const c = o.customer || {}, no = !!o.cancelledAt, h = no ? null : history(o), its = o.items || [], n = pieces(o);
    return `<div class="sc-card ${no ? 'no' : st(o)}" data-open="${esc(o.id)}">
      <div class="sc-chead">${no ? `<div class="sc-st no">${ic('x')}${esc(plain(o.cancelReason) || 'Annulée')} · ${when(o.cancelledAt)}${o.cancelledBy ? ' · ' + esc(o.cancelledBy) : ''}</div>` : stateLine(o)}${!no && done(o) && window.zrBadge ? window.zrBadge(o) : ''}<span class="sc-num">${esc(num(o))}</span></div>
      <div class="sc-who"><div class="sc-av">${esc(ini(o))}</div><div class="sc-id"><div class="sc-top"><b dir="auto">${esc(c.name || 'Cliente')}</b><span>${da(o.total)}</span></div>
        <div class="sc-sub"><span dir="ltr">${esc(c.phone || '')}</span></div><div class="sc-sub">${ic(c.deliveryType === 'stopdesk' ? 'desk' : 'home')}<span>${esc([c.wilaya, c.commune].filter(Boolean).join(', ') || 'Adresse à demander')}</span></div></div></div>
      ${h && h.ret ? `<div class="sc-warn">${ic('warn')}<span>${h.ret} colis déjà retourné${h.ret > 1 ? 's' : ''} avec ce numéro</span></div>` : ''}${h && !done(o) && h.open.length ? `<div class="sc-warn">${ic('warn')}<span>Une autre commande est en cours avec ce numéro</span></div>` : ''}
      <div class="sc-row"><div class="sc-th">${its.slice(0, 4).map(i => `<img src="${esc(i.img || placeholderImg())}" loading="lazy" alt="">`).join('')}<small>${n} pièce${n > 1 ? 's' : ''}${no && o.siteSync ? (o.siteSync === 'ok' ? ' · annulée sur le site' : ' · site : en attente') : ''}</small></div>
      ${no ? `<button class="sc-mini" data-back="${esc(o.id)}">${ic('undo')}Remettre</button>` : done(o) ? '' : `<button class="sc-call" data-call="${esc(o.id)}">${ic('phone')}Appeler</button>`}</div>
    </div>`;
  }
  /* tableau de bord en haut : quoi faire maintenant, combien d'argent attend, taux de confirmation */
  const waiting = () => site().filter(o => !done(o) && !due(o)).sort((a, b) => String(cf(a).next).localeCompare(String(cf(b).next)));
  function hero(){
    const l = queue(), w = waiting(), s7 = stats('7'), pend = l.concat(w), rate = s7.rate, C = 2 * Math.PI * 34, today = o => isoDay(new Date(o || 0)) === isoDay(new Date());
    const got = site().concat(cancelled).filter(o => today(o.createdAt)).length, okd = site().filter(o => done(o) && cf(o).okAt && today(cf(o).okAt)).length, nx = w[0];
    return `<div class="sc-hero">
      <div class="sc-h1"><div><small>À appeler maintenant</small><strong>${l.length}</strong><span>${pend.length ? '<b>' + da(pend.reduce((t, o) => t + (Number(o.total) || 0), 0)) + '</b> à confirmer' : 'Aucune commande en attente'}</span></div>
        <div class="sc-ring"><svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="34"/>${rate ? `<circle class="v" cx="40" cy="40" r="34" stroke-dasharray="${(C * rate / 100).toFixed(1)} ${C.toFixed(1)}"/>` : ''}</svg><div><b>${rate == null ? '—' : rate + '%'}</b><small>confirmées<br>7 jours</small></div></div></div>
      <div class="sc-h3"><div><b>${got}</b><small>Reçues auj.</small></div><div><b>${okd}</b><small>Confirmées auj.</small></div><div><b>${mins(s7.med)}</b><small>1<sup>er</sup> contact</small></div></div>
      ${l.length ? `<button class="sc-next" id="sc-next">${ic('phone')}<span>Commencer les appels</span>${ic('next')}</button>`
        : nx ? `<button class="sc-soon" data-open="${esc(nx.id)}">${ic('clock')}<span><small>Prochain appel ${when(nx.cf.next)}</small><b dir="auto">${esc((nx.customer || {}).name || 'Cliente')}</b></span>${ic('next')}</button>`
        : `<div class="sc-soon">${ic('check')}<span><small>Vous êtes à jour</small><b>Aucun appel en attente</b></span></div>`}
    </div>`;
  }
  const EMPTY = {todo: ['Tout est fait', 'Les nouvelles commandes du site arrivent ici toutes seules.'], nrp: ['Personne ici', 'Les clientes qui ne répondent pas apparaissent ici.'], recall: ['Aucun rappel prévu', 'Les rappels que vous programmez apparaissent ici.'], ok: ['Aucune confirmée', 'Les commandes confirmées du site apparaissent ici.'], no: ['Aucune annulée', 'Les commandes annulées, avec leur motif, apparaissent ici.']};
  function render(){
    const el = document.getElementById('sc-body'); if(!el || !me()) return;
    const l = listOf(tab), shown = l.filter(match), soon = tab === 'todo' ? waiting().filter(match) : [];
    const list = shown.slice(0, 80).map(card).join('') || (soon.length ? '' : `<div class="sc-empty"><div>${ic(q ? 'search' : TABS.find(t => t[0] === tab)[2])}</div><h3>${q ? 'Aucun résultat' : EMPTY[tab][0]}</h3><p>${q ? 'Essayez un autre nom ou numéro.' : EMPTY[tab][1]}</p></div>`);
    el.innerHTML = `${hero()}
      <div class="sc-tabs">${TABS.map(([k, t, i]) => `<button class="${k} ${tab === k ? 'active' : ''}" data-t="${k}">${ic(i)}<b>${listOf(k).length}</b><small>${t}</small></button>`).join('')}</div>
      <button class="sc-stat-btn ${statsOpen ? 'on' : ''}" id="sc-stat">${ic('chart')}<span>Résultats et équipe</span>${ic('chev')}</button>${statsOpen ? statsHtml() : ''}
      <div id="sc-list">${shown.length || !soon.length ? `<div class="sc-lh"><b>${TABS.find(t => t[0] === tab)[1]}</b><span>${shown.length}</span></div>` : ''}${list}
      ${soon.length ? `<div class="sc-lh"><b>À rappeler plus tard</b><span>${soon.length}</span></div>${soon.slice(0, 20).map(card).join('')}` : ''}</div>`;
    const nb = el.querySelector('#sc-next'); if(nb) nb.onclick = () => { const o = queue().find(x => !locked(x)) || queue()[0]; if(o) open(o.id); };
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
    const tel = (p, n) => p ? `<div class="sc-tel"><b dir="ltr">${esc(p)}</b><button class="sc-ic" data-copyp="${n}" aria-label="Copier le numéro">${ic('copy')}</button><button class="sc-call" data-dial="${n}">${ic('phone')}Appeler</button></div>` : '';
    const ck = checks(o), nck = () => ck.filter((t, i) => draft.checks[i]).length, H = (i, t, x) => `<div class="sc-h">${ic(i)}<span>${t}</span>${x || ''}</div>`;
    box.innerHTML = `
      <div class="sc-bar-top"><button id="sc-close" aria-label="Retour">${ic('back')}</button><span>${esc(num(o))} · ${ago(o.createdAt)}</span><button id="sc-edit">${ic('edit')}Modifier</button></div>
      <div class="sc-client ${st(o)}"><div class="sc-who"><div class="sc-av">${esc(ini(o))}</div><div class="sc-id"><h3 dir="auto">${esc(c.name || 'Cliente')}</h3><div class="sc-hist">${histHtml(o)}</div></div></div>
        ${stateLine(o)}${tel(c.phone, 1)}${tel(c.phone2, 2)}</div>
      ${bad.length ? `<div class="sc-warn">${ic('warn')}<span>À corriger avant de confirmer : ${esc(bad.join(', '))}</span></div>` : ''}
      ${(cc.n || 0) >= 3 ? `<div class="sc-warn">${ic('miss')}<span>${cc.n} essais sans réponse : envoyez « Dernier rappel », puis annulez si elle ne répond pas.</span></div>` : ''}
      <div class="sc-box">${H('bag', 'Commande', `<em>${pieces(o)} pièce${pieces(o) > 1 ? 's' : ''}</em>`)}
        ${(o.items || []).map((i, k) => { const p = (typeof products !== 'undefined' ? products : []).find(x => x.id === i.productId), can = p && (p.colors || []).length > 1;
          return `<div class="sc-item"><img src="${esc(i.img || placeholderImg())}" data-zoom="${k}" alt=""><div><b dir="auto">${Number(i.qty) > 1 ? i.qty + ' × ' : ''}${esc(i.name)}</b><small>${da(i.price)}</small></div>${can ? `<button class="sc-mini" data-pick="${k}">${ic('drop')}Couleur</button>` : ''}</div>${draft.pick === k ? colorsHtml(o) : ''}`; }).join('')}
        <div class="sc-addr">${ic(c.deliveryType === 'stopdesk' ? 'desk' : 'pin')}<span dir="auto">${esc([c.wilaya, c.commune, c.address].filter(Boolean).join(' · ') || 'Adresse à demander')}</span></div>
        ${o.note ? `<div class="sc-note" dir="auto">${esc(o.note).replace(/\n/g, '<br>')}</div>` : ''}
        <div class="sc-sum"><span>Livraison ${c.deliveryType === 'stopdesk' ? 'au bureau' : 'à domicile'}</span><b>${ship ? da(ship) : '—'}</b></div>
        <div class="sc-sum big"><span>Total à payer</span><b>${da(o.total)}</b></div></div>
      <div class="sc-box">${H('list', 'À vérifier avec la cliente', `<em id="sc-nck">${nck()}/${ck.length}</em>`)}${ck.map((t, i) => `<label class="sc-ck"><input type="checkbox" data-ck="${i}" ${draft.checks[i] ? 'checked' : ''}><i>${ic('check')}</i><span>${esc(t)}</span></label>`).join('')}</div>
      <div class="sc-box">${H('edit', "Note de l'appel")}<textarea id="sc-note" rows="2" placeholder="Facultatif : ex. veut la livraison jeudi">${esc(draft.note)}</textarea></div>
      <div class="sc-box">${H('chat', 'Messages prêts')}${MSG.map((t, i) => `<div class="sc-msg"><span>${esc(plain(t[0]))}</span><button class="wa" data-wa="${i}">WhatsApp</button><button data-sms="${i}">SMS</button><button data-cp="${i}" aria-label="Copier">${ic('copy')}</button></div>`).join('')}</div>
      ${log.length ? `<div class="sc-box">${H('clock', 'Historique')}<div class="sc-line">${log.map(e => `<div class="sc-log ${esc(e.r)}"><b>${esc(plain(RES[e.r] || e.r))}</b><small>${when(e.at)}${e.by ? ' · ' + esc(e.by) : ''}</small>${e.t ? `<span dir="auto">${esc(plain(e.t))}</span>` : ''}</div>`).join('')}</div></div>` : ''}
      <div class="sc-dock">
        ${mode === 'ok' ? `<div class="sc-sub-box"><label>Envoyer à ZR</label><div class="sc-chips"><button class="chip ${draft.later ? '' : 'active'}" data-now>Maintenant</button><input type="date" id="sc-later" min="${isoDay(new Date(Date.now() + 864e5))}" value="${esc(draft.later)}" aria-label="Date d'envoi"></div><button class="sc-go ok" id="sc-do-ok">${draft.later ? 'Confirmer et envoyer ce jour-là' : 'Confirmer et envoyer à ZR'}</button></div>` : ''}
        ${mode === 'recall' ? `<div class="sc-sub-box"><label>Quand la rappeler ?</label><div class="sc-chips">${quick().map(([t, d]) => `<button class="chip ${draft.at === local(d) ? 'active' : ''}" data-at="${local(d)}">${t}</button>`).join('')}</div><input type="datetime-local" id="sc-at" value="${esc(draft.at)}" aria-label="Jour et heure du rappel"><button class="sc-go recall" id="sc-do-recall">Programmer le rappel</button></div>` : ''}
        ${mode === 'no' ? `<div class="sc-sub-box"><label>Pourquoi elle annule ?</label><div class="sc-chips">${REASONS.map(r => `<button class="chip ${draft.reason === r ? 'active' : ''}" data-r="${esc(r)}">${esc(plain(r))}</button>`).join('')}</div><button class="sc-go no" id="sc-do-no">Annuler et remettre le stock</button></div>` : ''}
        <div class="sc-res">${[['nrp', 'miss', 'Pas de réponse'], ['recall', 'clock', 'Rappeler'], ['no', 'x', 'Annuler'], ['ok', 'check', 'Confirmer']].map(([k, i, t]) => `<button class="${k} ${mode === k ? 'on' : ''}" data-m="${k}">${ic(i)}<span>${t}</span></button>`).join('')}</div></div>`;
    box.scrollTop = y;
    const $ = s => box.querySelector(s), on = (s, f) => box.querySelectorAll(s).forEach(b => b.onclick = () => f(b));
    $('#sc-close').onclick = close; $('#sc-edit').onclick = () => edit(o.id);
    $('#sc-note').oninput = e => { draft.note = e.target.value; };
    on('[data-dial]', b => dial(o, b.dataset.dial === '1' ? c.phone : c.phone2)); on('[data-copyp]', b => copyPhone(b.dataset.copyp === '1' ? c.phone : c.phone2));
    on('[data-zoom]', b => { const i = o.items[b.dataset.zoom]; if(window.openImgViewer) window.openImgViewer(b.src, i.productId, i.colorIndex == null ? null : i.colorIndex, i.name); });
    on('[data-pick]', b => { const k = Number(b.dataset.pick); draft.pick = draft.pick === k ? null : k; sheet(); }); on('[data-color]', b => setColor(o.id, draft.pick, Number(b.dataset.color)));
    box.querySelectorAll('[data-ck]').forEach(b => b.onchange = () => { draft.checks[b.dataset.ck] = b.checked; $('#sc-nck').textContent = nck() + '/' + ck.length; });
    on('[data-m]', b => { if(b.dataset.m === 'nrp') return nrp(o.id); mode = mode === b.dataset.m ? '' : b.dataset.m; sheet(); });
    on('[data-now]', () => { draft.later = ''; sheet(); }); on('[data-at]', b => { draft.at = b.dataset.at; sheet(); }); on('[data-r]', b => { draft.reason = b.dataset.r; sheet(); });
    if($('#sc-later')) $('#sc-later').onchange = e => { draft.later = e.target.value; sheet(); };
    if($('#sc-at')) $('#sc-at').onchange = e => { draft.at = e.target.value; sheet(); };
    if($('#sc-do-ok')) $('#sc-do-ok').onclick = () => confirmOrder(o.id);
    if($('#sc-do-recall')) $('#sc-do-recall').onclick = () => recall(o.id);
    if($('#sc-do-no')) $('#sc-do-no').onclick = () => cancelOrder(o.id);
    on('[data-wa]', b => send(o, b.dataset.wa, 'wa')); on('[data-sms]', b => send(o, b.dataset.sms, 'sms')); on('[data-cp]', b => send(o, b.dataset.cp, 'copy'));
  }

  /* 🔔 toucher la notification « SITE » : cette page s'ouvre sur la bonne commande.
     Elle est lue directement sur le serveur : au réveil du téléphone, la connexion en direct peut mettre
     plus d'une minute à revenir et la liste affichée est encore l'ancienne. */
  let openTimer = null;
  async function pull(id){   // transaction = lecture serveur, sans passer par la connexion en direct ni la copie du téléphone
    const d = await withTimeout(db.runTransaction(tx => tx.get(ref(id))), 12000);
    if(!d.exists) return null;
    const o = d.data(), l = all(), k = l.findIndex(x => x.id === id);
    if(k >= 0) l[k] = o; else { ahead = o; l.push(o); }
    return o;
  }
  window.openSiteOrder = id => {
    clearInterval(openTimer);
    const end = Date.now() + 120000; let went = false, busyPull = false, tries = 0;
    const stopIt = () => clearInterval(openTimer);
    const show = o => {
      stopIt();
      if(!done(o)){ render(); badge(); return open(id); }
      tab = 'ok'; render(); toast('Déjà confirmée' + (cf(o).okBy ? ' par ' + cf(o).okBy : '')); showOrderDetail(id);
    };
    const step = async () => {
      if(Date.now() > end) return stopIt();
      const b = document.querySelector('.tab-btn[data-tab="siteconfirm"]'); if(!b || !me()) return;   // connexion pas encore faite
      if(!went){ went = true; q = ''; const s = document.getElementById('sc-q'); if(s) s.value = ''; tab = 'todo'; close(); b.click(); }
      if(!id) return stopIt();                                   // notification d'exemple : juste la page
      if(!active()) return stopIt();                             // parti ailleurs entre-temps : on ne le ramène pas ici
      const o = all().find(x => x.id === id); if(o) return show(o);
      if(busyPull) return;
      busyPull = true; const mine = openTimer;
      if(!tries++) toast('⏳ Ouverture de la commande…');
      try{
        const got = await pull(id);
        if(mine !== openTimer || !active()) return;
        if(got) return show(got);
        stopIt(); const off = cancelled.some(x => x.id === id);
        if(off){ tab = 'no'; render(); }
        toast(off ? 'Cette commande a été annulée' : 'Cette commande a été annulée ou supprimée', true);
      }catch(e){
        if(mine !== openTimer) return;
        if(tries >= 5){ stopIt(); toast('Pas de connexion — la commande s\'affichera dès le retour d\'Internet', true); }
        else await new Promise(z => setTimeout(z, 1500));
      }finally{ busyPull = false; }
    };
    openTimer = setInterval(step, 400);
  };
  /* retour dans l'app : la connexion en direct peut être morte sans que le téléphone le sache → on la refait
     tout de suite, sinon une nouvelle commande n'apparaît que bien plus tard */
  let hiddenAt = 0, relinking = false;
  async function relink(){
    if(relinking || busy || typeof db === 'undefined' || !db || !me() || !navigator.onLine) return;
    relinking = true;
    try{ await db.disableNetwork(); }catch(e){}
    try{ await db.enableNetwork(); }catch(e){}
    relinking = false;
  }
  document.addEventListener('visibilitychange', () => {
    if(document.hidden){ hiddenAt = Date.now(); return; }
    if(hiddenAt && Date.now() - hiddenAt > 30000) relink();
    hiddenAt = 0; refresh();
  });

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
    s.innerHTML = '<div class="sc-title"><small><i></i>aavetements.com</small><h2>Confirmation</h2></div><div class="sc-find">' + ic('search') + '<input type="search" id="sc-q" placeholder="Nom, téléphone, wilaya, n°" aria-label="Chercher une commande" autocomplete="off"></div><div id="sc-body"></div>';
    main.appendChild(s);
    s.querySelector('#sc-q').oninput = e => { q = e.target.value; render(); };
    const m = document.createElement('div'); m.id = 'siteConfirmModal'; m.innerHTML = '<div class="sc-sheet"></div>'; document.body.appendChild(m);
    b.addEventListener('click', () => {
      if(document.activeElement && document.activeElement.blur) document.activeElement.blur();
      document.querySelectorAll('.tab-btn').forEach(x => x.classList.remove('active')); document.querySelectorAll('.view').forEach(x => x.classList.remove('active'));
      b.classList.add('active'); s.classList.add('active'); try{ closeSidebar(); }catch(e){}
      listen(); render(); try{ loadOrders().then(() => refresh()); loadProducts(); }catch(e){}
    });
    const old = window.zrOnOrders; window.zrOnOrders = function(){ ahead = null; if(old) old.apply(this, arguments); refresh(); };
    setInterval(tick, 20000); setTimeout(tick, 4000);
    const lo = document.getElementById('btn-logout'); if(lo) lo.addEventListener('click', () => { if(cancelUnsub){ cancelUnsub(); cancelUnsub = null; } cancelled = []; close(); badge(); });
  }
  const css = document.createElement('style');
  css.textContent = `
    #view-siteconfirm,#siteConfirmModal{--g:#0b7f47;--g2:#d3f6e2;--b:#0b62c4;--b2:#d9ebff;--o:#985200;--o2:#ffebc2;--v:#5b32c9;--v2:#e8deff;--d:#c02732;--d2:#ffdfe0;--p:#1857b8;--sh:0 1px 2px rgba(58,38,50,.05),0 10px 24px -14px rgba(58,38,50,.28);}
    #view-siteconfirm button,#siteConfirmModal button{font-family:inherit;cursor:pointer;} #view-siteconfirm button:focus-visible,#siteConfirmModal button:focus-visible{outline:3px solid #7fb5e6;outline-offset:2px;}
    .sc-i{width:20px;height:20px;flex-shrink:0;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;}
    #sc-badge{display:none;position:absolute;top:1px;right:0;background:#2f8fe0;color:#fff;font-size:10px;font-weight:800;min-width:16px;height:16px;border-radius:20px;align-items:center;justify-content:center;padding:0 4px;}
    .sc-title{margin:12px 2px 14px;} .sc-title h2{font-size:32px;line-height:1.1;letter-spacing:-.5px;} .sc-title small{display:flex;align-items:center;gap:7px;font-size:13px;font-weight:700;color:var(--g);margin-bottom:3px;} .sc-title i{width:8px;height:8px;border-radius:50%;background:#2fa866;box-shadow:0 0 0 4px rgba(47,168,102,.18);}
    .sc-find{position:relative;margin-bottom:14px;} .sc-find .sc-i{position:absolute;left:15px;top:50%;margin-top:-10px;} #sc-q{width:100%;border:0;border-radius:16px;background:var(--card);box-shadow:var(--sh);color:var(--plum);font:inherit;font-size:15.5px;padding:15px 14px 15px 45px;}
    .sc-hero{background:linear-gradient(135deg,#1f66d1,#1849a0);color:#fff;border-radius:26px;padding:20px 18px 18px;margin-bottom:14px;box-shadow:0 18px 32px -18px rgba(24,73,160,.65);} html[data-theme="dark"] .sc-hero{filter:invert(1) hue-rotate(180deg);}
    .sc-h1{display:flex;justify-content:space-between;align-items:center;gap:12px;} .sc-h1>div:first-child{min-width:0;} .sc-h1 small{display:block;font-size:14px;font-weight:600;color:#fff;} .sc-h1 strong{display:block;font-size:60px;line-height:1.08;font-weight:800;letter-spacing:-2px;} .sc-h1 span{font-size:14px;color:#fff;} .sc-h1 span b{color:#fff;}
    .sc-ring{position:relative;width:112px;height:112px;flex-shrink:0;} .sc-ring svg{width:100%;height:100%;transform:rotate(-90deg);} .sc-ring circle{fill:none;stroke:rgba(255,255,255,.28);stroke-width:7;} .sc-ring .v{stroke:#ffe04d;stroke-linecap:round;} .sc-ring div{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;} .sc-ring b{font-size:23px;line-height:1.1;} .sc-ring small{font-size:10.5px;line-height:1.2;}
    .sc-h3{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:16px 0 12px;} .sc-h3 div{background:#fff;border-radius:15px;padding:10px 4px;text-align:center;} .sc-h3 div:nth-child(1) b{color:var(--b);} .sc-h3 div:nth-child(2) b{color:var(--g);} .sc-h3 div:nth-child(3) b{color:var(--v);} .sc-h3 b{display:block;font-size:19px;} .sc-h3 small{font-size:12px;font-weight:600;color:var(--mauve-dark);white-space:nowrap;letter-spacing:-.2px;} .sc-h3 sup{font-size:8px;}
    .sc-next{width:100%;border:0;border-radius:17px;background:#ffe04d;color:#3a2632;font-weight:800;font-size:16.5px;padding:16px;display:flex;align-items:center;gap:10px;} .sc-next span{flex:1;text-align:left;}
    .sc-soon{width:100%;border:0;border-radius:17px;background:#fff;color:#3a2632;font-size:15px;padding:12px 14px;display:flex;align-items:center;gap:12px;} .sc-soon span{flex:1;min-width:0;text-align:left;} .sc-soon small{display:block;font-size:12.5px;color:var(--mauve-dark);} .sc-soon>.sc-i{color:var(--p);} .sc-soon b{display:block;text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
    .sc-tabs{display:grid;grid-template-columns:repeat(5,1fr);gap:7px;margin-bottom:12px;} .sc-tabs button{border:0;border-radius:17px;background:var(--card);box-shadow:var(--sh);color:var(--plum);padding:11px 2px 9px;display:flex;flex-direction:column;align-items:center;min-width:0;} .sc-tabs b{font-size:18px;line-height:1.25;margin-top:4px;} .sc-tabs small{font-size:10.8px;letter-spacing:-.25px;font-weight:700;line-height:1.15;min-height:26px;display:flex;align-items:center;color:var(--mauve-dark);} .sc-tabs .todo{background:var(--b2);} .sc-tabs .todo .sc-i,.sc-tabs .todo b{color:var(--b);} .sc-tabs .todo.active{background:var(--b);box-shadow:0 10px 18px -10px var(--b);} .sc-tabs .nrp{background:var(--o2);} .sc-tabs .nrp .sc-i,.sc-tabs .nrp b{color:var(--o);} .sc-tabs .nrp.active{background:#c25a00;box-shadow:0 10px 18px -10px #c25a00;} .sc-tabs .recall{background:var(--v2);} .sc-tabs .recall .sc-i,.sc-tabs .recall b{color:var(--v);} .sc-tabs .recall.active{background:var(--v);box-shadow:0 10px 18px -10px var(--v);} .sc-tabs .ok{background:var(--g2);} .sc-tabs .ok .sc-i,.sc-tabs .ok b{color:var(--g);} .sc-tabs .ok.active{background:var(--g);box-shadow:0 10px 18px -10px var(--g);} .sc-tabs .no{background:var(--d2);} .sc-tabs .no .sc-i,.sc-tabs .no b{color:var(--d);} .sc-tabs .no.active{background:var(--d);box-shadow:0 10px 18px -10px var(--d);} .sc-tabs .active small,.sc-tabs .active .sc-i,.sc-tabs .active b{color:#fff;}
    .sc-stat-btn{width:100%;border:0;background:var(--card);box-shadow:var(--sh);color:var(--plum);border-radius:16px;padding:14px;font-size:15px;font-weight:700;margin-bottom:12px;display:flex;align-items:center;gap:10px;} .sc-stat-btn>.sc-i:first-child,.sc-find .sc-i,.sc-box .sc-h .sc-i{color:var(--p);} .sc-stats .chip.active,.sc-dock .chip.active{background:var(--p);border-color:var(--p);color:#fff;} .sc-stat-btn span{flex:1;text-align:left;} .sc-stat-btn.on .sc-i:last-child{transform:rotate(180deg);}
    .sc-chips{display:flex;flex-wrap:wrap;gap:7px;margin-bottom:11px;align-items:center;} .sc-chips .chip{font-size:13.5px;font-weight:700;padding:10px 14px;border-radius:12px;border:1px solid var(--line);}
    .sc-stats>.sc-chips{flex-wrap:nowrap;} .sc-stats>.sc-chips .chip{flex:1;padding:10px 4px;font-size:13px;white-space:nowrap;}
    .sc-stats{background:var(--card);box-shadow:var(--sh);border-radius:20px;padding:14px;margin-bottom:12px;} .sc-kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;} .sc-kpis div:nth-child(1){background:var(--b2);} .sc-kpis div:nth-child(2){background:var(--g2);} .sc-kpis div:nth-child(3){background:var(--d2);} .sc-kpis div:nth-child(4){background:var(--v2);} .sc-kpis div:nth-child(5){background:var(--o2);} .sc-kpis div:nth-child(6){background:#d8f3f5;} .sc-kpis div{border-radius:14px;padding:11px 10px;} .sc-kpis b{display:block;font-size:21px;color:var(--plum);} .sc-kpis small{font-size:12px;line-height:1.25;display:block;color:var(--mauve-dark);} .sc-stats .g,.sc-kpis .g{color:var(--g);} .sc-stats .r,.sc-kpis .r{color:var(--d);}
    .sc-h{display:flex;align-items:center;gap:9px;font-weight:800;color:var(--plum);font-size:15.5px;margin:0 0 10px;} .sc-h span{flex:1;} .sc-h em{font-style:normal;font-size:13px;color:var(--mauve-dark);background:var(--cream);border-radius:9px;padding:4px 9px;} .sc-h .sc-i{color:var(--mauve-dark);} .sc-stats .sc-h{margin-top:16px;}
    .sc-bar{display:grid;grid-template-columns:140px 1fr 24px;gap:8px;align-items:center;font-size:13px;margin-bottom:7px;} .sc-bar i{height:8px;border-radius:6px;background:var(--p);} .sc-bar b{text-align:right;} .sc-team{display:flex;gap:12px;font-size:14px;padding:9px 0;border-top:1px solid var(--line);} .sc-team b{flex:1;}
    .sc-lh{display:flex;align-items:center;gap:8px;margin:18px 2px 10px;font-size:16.5px;} .sc-lh span{font-size:13px;font-weight:800;background:var(--b2);color:var(--p);border-radius:9px;padding:2px 9px;}
    .sc-card{background:var(--card);box-shadow:var(--sh);border-radius:22px;padding:14px;margin-bottom:12px;cursor:pointer;} .sc-chead{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:12px;} .sc-num{margin-left:auto;font-size:13px;font-weight:700;color:var(--mauve-dark);}
    .sc-st{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:700;border-radius:10px;padding:6px 10px;background:var(--b2);color:var(--b);} .sc-st .sc-i{width:15px;height:15px;} .sc-st i{width:7px;height:7px;border-radius:50%;background:currentColor;} .sc-st.nrp{background:var(--o2);color:var(--o);} .sc-st.recall{background:var(--v2);color:var(--v);} .sc-st.no{background:var(--d2);color:var(--d);} .sc-st.lock{background:var(--g2);color:#14532d;}
    .sc-who{display:flex;align-items:flex-start;gap:12px;} .sc-client .sc-av,.sc-card .sc-av{color:#fff;} .new .sc-av{background:var(--b);} .sc-card.nrp .sc-av,.sc-client.nrp .sc-av{background:#ffb020;color:#4a2a00;} .sc-av{width:48px;height:48px;border-radius:16px;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:20px;font-weight:800;background:var(--b2);color:var(--b);} .nrp .sc-av{background:var(--o);} .recall .sc-av{background:var(--v);} .ok .sc-av{background:var(--g);} .no .sc-av{background:var(--d);}
    .sc-id{flex:1;min-width:0;} .sc-top{display:flex;justify-content:space-between;gap:10px;font-size:16.5px;color:var(--plum);} .sc-top b{min-width:0;text-align:left;overflow-wrap:anywhere;} .sc-top span{font-weight:800;white-space:nowrap;} .sc-sub{display:flex;align-items:center;gap:6px;font-size:14px;margin-top:3px;color:var(--mauve-dark);line-height:1.4;} .sc-sub .sc-i{width:16px;height:16px;}
    .sc-warn{display:flex;align-items:flex-start;gap:9px;background:var(--o2);color:#6b4200;border-radius:14px;padding:10px 12px;font-size:13.5px;font-weight:700;line-height:1.4;margin-top:11px;} .sc-warn .sc-i{width:18px;height:18px;}
    .sc-row{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:13px;} .sc-th{display:flex;align-items:center;flex:1;min-width:0;} .sc-th img{width:38px;height:46px;border-radius:11px;object-fit:cover;border:2px solid var(--card);margin-right:-11px;} .sc-th small{margin-left:20px;font-size:13px;color:var(--mauve-dark);white-space:nowrap;}
    .sc-call{border:0;border-radius:14px;background:var(--g);color:#fff;font-weight:800;font-size:15px;padding:13px 16px;white-space:nowrap;display:inline-flex;align-items:center;gap:8px;} .sc-call .sc-i{width:18px;height:18px;} .sc-mini,.sc-ic{border:0;background:var(--cream);color:var(--plum);border-radius:12px;font-weight:700;font-size:13.5px;padding:12px;white-space:nowrap;display:inline-flex;align-items:center;gap:6px;} .sc-mini .sc-i{width:17px;height:17px;}
    .sc-empty{text-align:center;padding:26px 24px 40px;color:var(--mauve-dark);} .sc-empty div{width:68px;height:68px;margin:0 auto 14px;border-radius:24px;background:var(--card);box-shadow:var(--sh);display:flex;align-items:center;justify-content:center;color:var(--g);} .sc-empty .sc-i{width:30px;height:30px;} .sc-empty h3{color:var(--plum);font-size:21px;margin-bottom:6px;} .sc-empty p{margin:0;font-size:14.5px;line-height:1.5;}
    #siteConfirmModal{position:fixed;inset:0;background:var(--cream);z-index:70;display:none;justify-content:center;} #siteConfirmModal.show{display:flex;} #siteConfirmModal.busy{pointer-events:none;} #siteConfirmModal.busy .sc-sheet{opacity:.55;} html[data-theme="dark"] #siteConfirmModal{filter:invert(1) hue-rotate(180deg);}
    .sc-sheet{width:100%;max-width:560px;overflow-y:auto;padding:0 14px;color:var(--plum);} .sc-sheet h3{font-size:23px;line-height:1.2;text-align:left;margin:0 0 7px;overflow-wrap:anywhere;}
    .sc-bar-top{position:sticky;top:0;z-index:3;background:var(--cream);display:flex;align-items:center;justify-content:space-between;gap:8px;padding:calc(10px + env(safe-area-inset-top)) 0 10px;font-size:14px;font-weight:700;} .sc-bar-top button{border:0;background:var(--card);box-shadow:var(--sh);color:var(--plum);border-radius:14px;font-weight:700;font-size:14.5px;padding:12px;display:inline-flex;align-items:center;gap:7px;}
    .sc-client,.sc-box{background:var(--card);box-shadow:var(--sh);border-radius:22px;padding:16px 14px;margin-top:12px;} .sc-client{margin-top:4px;} .sc-client .sc-av{width:56px;height:56px;border-radius:19px;font-size:24px;} .sc-client>.sc-st{margin-top:13px;}
    .sc-hist{display:flex;flex-wrap:wrap;gap:5px 12px;font-size:13.5px;font-weight:700;color:var(--mauve-dark);} .sc-hist span{display:inline-flex;align-items:center;gap:5px;} .sc-hist .sc-i{width:15px;height:15px;} .sc-hist .g{color:var(--g);} .sc-hist .r{color:var(--d);} .sc-hist .w{color:var(--o);}
    .sc-tel{display:flex;align-items:center;gap:8px;margin-top:13px;} .sc-tel b{flex:1;font-size:19px;letter-spacing:.3px;white-space:nowrap;}
    .sc-item{display:flex;align-items:center;gap:12px;padding:8px 0;} .sc-item img{width:54px;height:66px;border-radius:14px;object-fit:cover;} .sc-item div{flex:1;min-width:0;font-size:15px;} .sc-item b{display:block;text-align:left;} .sc-item small{display:block;font-size:13.5px;color:var(--mauve-dark);margin-top:2px;}
    .sc-colors{display:flex;gap:9px;overflow-x:auto;padding:4px 0 12px;} .sc-colors button{border:2px solid var(--line);background:none;border-radius:17px;padding:4px;color:var(--plum);flex-shrink:0;} .sc-colors button.cur{border-color:var(--g);} .sc-colors img{width:76px;height:94px;object-fit:cover;border-radius:12px;display:block;} .sc-colors small{font-size:12px;font-weight:700;}
    .sc-addr{display:flex;gap:9px;font-size:14.5px;margin-top:8px;line-height:1.45;} .sc-addr .sc-i{color:var(--mauve-dark);} .sc-addr span{text-align:left;} .sc-note{font-size:14px;background:var(--cream);border-radius:14px;padding:11px 12px;margin-top:11px;line-height:1.5;text-align:left;} .sc-sum{display:flex;justify-content:space-between;font-size:14.5px;padding-top:12px;margin-top:13px;border-top:1px solid var(--line);} .sc-sum.big{font-size:20px;font-weight:800;border:0;margin:0;padding-top:6px;}
    .sc-ck{display:flex;align-items:center;gap:12px;font-size:15px;padding:10px 0;margin:0;font-weight:500;color:var(--plum);text-transform:none;letter-spacing:0;line-height:1.35;cursor:pointer;} .sc-ck input{position:absolute;opacity:0;width:1px;height:1px;} .sc-ck i{width:26px;height:26px;border-radius:9px;border:2px solid var(--line);flex-shrink:0;display:flex;align-items:center;justify-content:center;color:transparent;} .sc-ck .sc-i{width:16px;height:16px;stroke-width:3;} .sc-ck input:checked+i{background:var(--g);border-color:var(--g);color:#fff;} .sc-ck input:checked~span{color:var(--mauve-dark);} .sc-ck input:focus-visible+i{outline:3px solid #7fb5e6;}
    #sc-note,#sc-at,#sc-later{border:1.5px solid var(--line);border-radius:14px;background:var(--card);color:var(--plum);font:inherit;font-size:15px;padding:12px;resize:vertical;} #sc-note{width:100%;display:block;}
    .sc-msg{display:flex;align-items:center;gap:7px;padding:8px 0;font-size:14px;line-height:1.3;} .sc-msg span{flex:1;} .sc-msg button{border:0;background:var(--cream);color:var(--plum);border-radius:12px;padding:12px 11px;font-size:13.5px;font-weight:700;display:inline-flex;} .sc-msg .sc-i{width:17px;height:17px;} .sc-msg .wa{background:var(--g2);color:#14532d;}
    .sc-line{border-left:2px solid var(--line);margin-left:6px;} .sc-log{position:relative;font-size:14px;padding:0 0 14px 18px;} .sc-log:last-child{padding-bottom:0;} .sc-log:before{content:'';position:absolute;left:-7px;top:4px;width:12px;height:12px;border-radius:50%;background:var(--b);border:2px solid var(--card);} .sc-log.nrp:before{background:#d39a35;} .sc-log.recall:before{background:#6f58c4;} .sc-log.ok:before,.sc-log.msg:before{background:var(--g);} .sc-log.no:before{background:var(--d);} .sc-log small{display:block;font-size:13px;color:var(--mauve-dark);} .sc-log span{display:block;margin-top:3px;text-align:left;}
    .sc-dock{position:sticky;bottom:0;z-index:3;background:var(--card);margin:16px -14px 0;padding:12px 12px calc(12px + env(safe-area-inset-bottom));border-radius:24px 24px 0 0;box-shadow:0 -12px 30px -12px rgba(58,38,50,.32);} .sc-res{display:grid;grid-template-columns:1fr 1fr 1fr 1.25fr;gap:8px;} .sc-res button{border:0;border-radius:16px;font-weight:700;font-size:12.5px;line-height:1.15;padding:11px 3px;min-height:64px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;} .sc-res .nrp{background:var(--o2);color:var(--o);} .sc-res .recall{background:var(--v2);color:var(--v);} .sc-res .no{background:var(--d2);color:var(--d);} .sc-res .ok{background:var(--g);color:#fff;font-size:14px;font-weight:800;} .sc-res .on{box-shadow:inset 0 0 0 2.5px currentColor;}
    .sc-sub-box{max-height:52vh;overflow-y:auto;padding:3px 2px 13px;} .sc-sub-box label{display:block;font-size:15px;font-weight:800;margin-bottom:9px;color:var(--plum);text-transform:none;letter-spacing:0;} .sc-sub-box #sc-later{flex:1;min-width:140px;width:auto;} #sc-at{width:100%;margin-bottom:11px;} .sc-go{width:100%;border:0;border-radius:16px;color:#fff;font-weight:800;font-size:16px;padding:16px;} .sc-go.ok{background:var(--g);} .sc-go.recall{background:#5b45ad;} .sc-go.no{background:#a4483f;}`;
  document.head.appendChild(css);
  install(); document.addEventListener('DOMContentLoaded', install);
})();
