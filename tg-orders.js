/* =====================================================================
   📥 Commandes du groupe Telegram → liste « À confirmer »
   Le relais range chaque message du groupe dans tgMsgs. Ici on les regroupe par cliente,
   chaque commande est préparée en arrière-plan (articles, infos, total) et rangée dans tgDrafts
   pour tous les téléphones. RIEN n'est enregistré, retiré du stock ou envoyé à ZR avant « Confirmer ».
   Une commande se termine : à une ligne d'emojis (ou ---), à un 2e numéro de téléphone,
   à une nouvelle photo quand la commande a déjà photos + numéro, ou après 6 h.
   ===================================================================== */
(function(){
  const API = 'https://atelier-zr.mohammedsassiadda.workers.dev';
  const PHONE = /(?:\+?213|0)[\s.\-]*[5-7](?:[\s.\-]*\d){8}/g;
  const phones = t => [...new Set((String(t || '').match(PHONE) || []).map(x => x.replace(/\D/g, '').slice(-9)))];
  const isSep = m => { if(m.photo) return false; const t = String(m.text || '').trim(); if(!t || /[\p{L}\p{N}]/u.test(t.replace(/[\u20E3\uFE0F]/g, ''))) return false; return /^[-_=*.~•—\s]{3,}$/.test(t) || (t.match(/\p{Extended_Pictographic}/gu) || []).length >= 1; };
  const live = m => m.status === 'new' || (m.status === 'saving' && Date.now() - (m.savingAt || 0) > 120000);

  function group(msgs){
    const out = []; let g = null;
    const close = end => { if(g && g.msgs.length){ g.closed = !!end; out.push(g); } g = null; };
    msgs.slice().sort((a, b) => a.chat === b.chat ? a.mid - b.mid : (a.at < b.at ? -1 : 1)).forEach(m => {
      if(isSep(m)){ close(true); if(live(m)) out.push({sep: true, msgs: [m]}); return; }
      if(!live(m)){ close(); return; }                       // déjà traité : coupe entre deux commandes
      const ph = phones(m.text), prev = g && g.msgs[g.msgs.length - 1];
      if(g && !m.join && ((Date.parse(m.at) - Date.parse(prev.at) > 6 * 3600e3)
        || (ph.length && g.phones.length && ph.some(p => !g.phones.includes(p)))
        || (m.photo && g.photos.length && g.phones.length && !prev.photo))) close();
      if(!g && m.join && out.length){ // « Fusionner » demandé : on rouvre la commande du dessus
        let i = out.length - 1; while(i >= 0 && out[i].sep) i--; if(i >= 0) g = out.splice(i, 1)[0];
      }
      if(!g) g = {msgs: [], photos: [], phones: [], texts: []};
      g.msgs.push(m); if(m.photo) g.photos.push(m); if(String(m.text || '').trim()) g.texts.push(m.text.trim());
      ph.forEach(p => { if(!g.phones.includes(p)) g.phones.push(p); });
    });
    close(); return out;
  }

  let msgs = [], unsub = null, active = null, opening = false;
  const urls = new Map();
  const esc = s => escapeHtml(String(s || ''));
  async function photo(m, small){
    const k = m.id + (small ? 's' : ''); if(urls.has(k)) return urls.get(k);
    const p = (async () => {
      const auth = await firebase.auth().currentUser.getIdToken();
      const r = await fetch(API + '/tg/file', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({id: m.id, small: !!small, auth})});
      if(!r.ok) throw new Error('photo ' + r.status); return r.blob();
    })();
    urls.set(k, p); p.catch(() => urls.delete(k)); return p;
  }
  const drafts = () => group(msgs).filter(g => !g.sep);
  const textOf = g => g.texts.filter(t => phones(t).length).concat(g.texts.filter(t => !phones(t).length)).join('\n');

  /* ---------- préparation d'avance ---------- */
  const V = 1;                                              // change si la lecture s'améliore : tout est relu
  let base = null;                                          // ce que le formulaire montrait juste après le remplissage (pour repérer les corrections)
  let drafts_ = new Map(), preparing = null, failed = new Map(), saving = false, taken = false;
  const gid = g => g.msgs[0].id;
  const gsig = g => V + '|' + window.orderPhotos.sig(g.msgs.map(m => m.id + (m.text || '')).join('|'));
  const closed = g => { const last = g.msgs[g.msgs.length - 1]; return !!g.closed || Date.now() - Date.parse(last.at) > 15000; };   // encore en train d'arriver ?
  const imgOf = key => { const {productId, colorIndex} = parseCartKey(key), p = products.find(x => x.id === productId); if(!p) return ''; return colorIndex === null ? p.img : (p.colors && p.colors[colorIndex] && p.colors[colorIndex].img) || ''; };
  // la fiche préparée est encore bonne ? (mêmes messages, et les articles n'ont pas changé de place dans le stock)
  const draftOf = g => { const d = drafts_.get(gid(g)); if(!d || d.sig !== gsig(g)) return null; if(products.length && d.rows.some(r => r.cands.some(c => { const im = imgOf(c.key); return !im || window.orderPhotos.sig(im) !== c.g; }))) return null; return d; };
  const clean = o => JSON.parse(JSON.stringify(o));
  async function prepareNext(){
    if(preparing || saving || document.hidden || !currentUser || !window.orderPhotos || !window.parseOrderFull || !products.length || !algeriaDataLoaded || !(window.zrReady && window.zrReady())) return;
    const g = drafts().reverse().find(g => closed(g) && !draftOf(g) && (failed.get(gid(g)) || 0) < Date.now());
    if(!g) return;
    preparing = gid(g); render();
    try{
      const files = await Promise.all(g.photos.map(m => photo(m)));      // une photo manque → on réessaie, jamais de commande incomplète
      const a = files.length ? await window.orderPhotos.analyze(files) : {rows: [], text: '', shot: '', hidden: false};
      if(a.ocrFail && !g.phones.length) throw new Error('lecture du texte');
      const text = g.phones.length ? textOf(g) : [a.text, textOf(g)].filter(Boolean).join('\n');
      const info = text.trim() ? await window.parseOrderFull(text) : {doubt: []};
      const d = clean({id: gid(g), sig: gsig(g), at: new Date().toISOString(), rows: a.rows, info, text, ocr: !g.phones.length && !!a.text, shot: g.phones.length ? '' : a.shot, hidden: a.hidden,
        note: g.phones.length ? g.texts.filter(t => !phones(t).length).join(' · ').slice(0, 300) : textOf(g).slice(0, 300)});
      const ref = db.collection('tgDrafts').doc(d.id);
      // un autre téléphone l'a peut-être déjà préparée (et complétée) : on garde la sienne
      const stale = drafts_.has(d.id) && !draftOf(g);
      const kept = await db.runTransaction(async t => { const x = await t.get(ref), o = x.exists ? x.data() : null; if(o && o.sig === d.sig && !stale) return o; t.set(ref, d); return d; });
      drafts_.set(d.id, kept); failed.delete(d.id); g.photos.forEach(m => urls.delete(m.id));
    }catch(e){ console.warn('préparation', e); failed.set(gid(g), Date.now() + 60000); }
    preparing = null; render(); setTimeout(prepareNext, 50);
  }

  // ce qui manque (bloque) et ce qu'il faut regarder (n'empêche pas)
  function review(g, d){
    const miss = [], warn = [], f = d.info, items = new Map();
    d.rows.forEach(r => { if(r.key) items.set(r.key, (items.get(r.key) || 0) + 1); });
    const open = d.rows.filter(r => !r.key && !r.skip && r.s !== 'bar').length;
    if(open) miss.push(open + ' modèle' + (open > 1 ? 's' : '') + ' à choisir');
    if(!items.size && !open) miss.push('aucun article');
    let sum = 0;
    items.forEach((q, k) => { const i = cartLineInfo(k), {productId, colorIndex} = parseCartKey(k), st = getAvailableStock(productId, colorIndex); if(!i){ miss.push('article supprimé du stock'); return; } sum += i.price * q; if(st < q) miss.push(i.name + (st > 0 ? ' : ' + st + ' en stock' : ' : rupture')); });
    const bd = bundleDiscount([...items].map(([k, q]) => { const i = cartLineInfo(k); return i ? {productId: parseCartKey(k).productId, price: i.price, qty: q} : null; })); sum -= bd.total || 0;
    const ph = window.phoneCheck ? window.phoneCheck(f.phone || f.phoneBad || '') : {ok: !!f.phone, level: 'ok'};
    if(!ph.ok) miss.push(f.phoneBad ? 'téléphone faux' : 'téléphone'); else if(ph.level === 'warn') warn.push(ph.msg);
    if(!f.name) miss.push('nom'); if(!f.wilaya) miss.push('wilaya');
    else if(f.delivery === 'stopdesk' ? !f.office : !f.commune) miss.push(f.delivery === 'stopdesk' ? 'bureau' : 'commune');
    const total = Number(d.total || f.total) || 0;
    if(!total) miss.push('total à encaisser'); else if(total < sum) warn.push('Total plus petit que les articles (' + sum + ' DA)');
    (f.doubt || []).forEach(x => warn.push('Vérifiez : ' + x));
    if(d.hidden) warn.push('Si une photo porte « +2, +3… », il manque des modèles');
    const dup = f.phone ? orders.filter(o => o.customer && o.customer.phone === f.phone && Date.now() - Date.parse(o.createdAt) < 15 * 86400e3).sort((a, b) => a.createdAt < b.createdAt ? 1 : -1)[0] : null;
    if(dup) warn.unshift('Déjà une commande avec ce numéro le ' + new Date(dup.createdAt).toLocaleDateString('fr', {day: '2-digit', month: '2-digit'}) + ' (' + Math.round(dup.total || 0) + ' DA)');
    return {miss, warn, items, sum, total, dup};
  }

  let lastHtml = '';
  function memLine(d, i){
    const l = d.rows.filter(r => r.m && r.key).map(r => ({id: r.m, t: 'Photo → ' + (cartLineInfo(r.key) || {name: '?'}).name})).concat(d.info.mem || []);
    return l.map(x => `<div class="tg-mem"><span dir="ltr">🧠 Appris : ${esc(x.t)}</span><button type="button" data-forget="${i}|${esc(x.id)}">Oublier</button></div>`).join('');
  }
  function render(){
    const box = document.getElementById('tg-box'); if(!box) return;
    const l = drafts().reverse(); box.style.display = l.length ? '' : 'none';
    let ready = 0;
    const html = l.map((g, i) => {
      const d = products.length ? draftOf(g) : null, from = new Date(g.msgs[0].at).toLocaleTimeString('fr', {hour: '2-digit', minute: '2-digit'}) + (g.msgs[0].from ? ' · ' + esc(g.msgs[0].from) : '');
      const tools = `${i < l.length - 1 ? `<button type="button" data-a="join" data-i="${i}">🔗 Fusionner</button>` : ''}<button type="button" data-a="del" data-i="${i}" aria-label="Ignorer">🗑️</button>`;
      if(!d){
        const bad = failed.has(gid(g)) && preparing !== gid(g);
        return `<div class="tg-card part"><div class="tg-n">${bad ? '⚠️ Préparation impossible' : '⏳ Préparation…'}</div><div class="tg-s">${g.photos.length} photo${g.photos.length > 1 ? 's' : ''} · ${from}</div>${bad ? '<div class="tg-w">Nouvel essai dans une minute</div>' : ''}<div class="tg-b"><button type="button" class="tg-go alt" data-a="open" data-i="${i}">Ouvrir à la main</button>${tools}</div></div>`;
      }
      const v = review(g, d), f = d.info, ok = !v.miss.length; if(ok) ready++;
      const items = [...v.items].map(([k, q]) => { const x = cartLineInfo(k) || {name: '?', price: 0, img: ''}; return `<div class="tg-it"><img src="${esc(x.img)}" alt=""><b>${esc(x.name)}</b>${q > 1 ? '<i>×' + q + '</i>' : ''}<small>${Number(x.price).toFixed(0)} DA</small></div>`; }).join('');
      const ask = d.rows.map((r, n) => (r.key && r.s === 'sure') || r.skip ? '' : `<div class="tg-ask"><img class="q" src="${esc(r.t)}" alt=""><div><div class="tg-w">${r.s === 'bar' ? '🚫 Barré : non compté' : r.key ? '✅ Choisi' : r.s === 'none' ? '❌ Introuvable : « Modifier » pour l\'ajouter' : '👉 Choisissez le bon modèle'}</div><div class="tg-cs">` +
        r.cands.map(c => { const x = cartLineInfo(c.key) || {name: ''}, p = parseCartKey(c.key), st = getAvailableStock(p.productId, p.colorIndex); return `<button type="button" class="${r.key === c.key ? 'on' : ''}" ${st <= 0 && r.key !== c.key ? 'disabled' : ''} data-pick="${i}|${n}|${esc(c.key)}"><img src="${esc(imgOf(c.key))}" alt=""><small>${st > 0 ? esc(x.name) : 'Rupture'}</small></button>`; }).join('') +
        (r.key || r.s === 'bar' ? '' : `<button type="button" class="tg-skip" data-pick="${i}|${n}|">✕ Ne pas compter</button>`) + '</div></div></div>').join('');
      return `<div class="tg-card ${ok ? 'ready' : 'part'}"><div class="tg-n">${esc(f.name || 'Nom ?')}</div><div class="tg-tel"><bdi>${esc(f.phone || f.phoneBad || 'Téléphone ?')}</bdi></div>
        <div class="tg-s">${f.delivery === 'stopdesk' ? '🏢 Bureau ' + esc(f.office || '?') : '🏠 ' + esc(f.commune || 'Commune ?')} · ${esc(f.wilaya || 'Wilaya ?')}</div>${f.delivery !== 'stopdesk' && f.address ? `<div class="tg-s"><bdi>${esc(f.address)}</bdi></div>` : ''}${d.note ? `<div class="tg-s">📝 <bdi>${esc(d.note)}</bdi></div>` : ''}
        ${d.shot ? `<details class="tg-shot"><summary>📸 Lu sur la capture : comparer</summary><img src="${esc(d.shot)}" alt=""></details>` : ''}
        <div class="tg-its">${items}</div>${ask}
        ${memLine(d, i)}
        <label class="tg-tot">Total à encaisser <input type="number" inputmode="numeric" data-total="${i}" value="${v.total || ''}" placeholder="${v.sum} + livraison"> DA</label>
        ${v.miss.length ? `<div class="tg-w miss">Il manque : ${esc(v.miss.join(', '))}</div>` : ''}${v.warn.map(w => `<div class="tg-w">⚠️ ${esc(w)}</div>`).join('')}
        <button type="button" class="tg-go" data-a="confirm" data-i="${i}" ${ok ? '' : 'disabled'}>✅ Confirmer et envoyer à ZR</button>
        <div class="tg-b"><button type="button" data-a="edit" data-i="${i}">✏️ Modifier</button>${tools}</div><div class="tg-from">${from}</div></div>`;
    }).join('');
    badge(l.length, ready);
    const full = '<div class="tg-h">📥 À confirmer <b>' + l.length + '</b>' + (window.tgLearn ? '<button type="button" class="tg-brain">🧠 Mémoire</button>' : '') + '</div>' + html;
    if(full === lastHtml) return;                              // rien de neuf : on ne casse pas une saisie en cours
    if(document.activeElement && document.activeElement.dataset && document.activeElement.dataset.total !== undefined && box.contains(document.activeElement)) return;
    lastHtml = full; box.innerHTML = full;
    box.querySelectorAll('button[data-a]').forEach(b => b.onclick = () => ({open, join, del, confirm: confirmOne, edit})[b.dataset.a](l[+b.dataset.i]));
    box.querySelectorAll('button[data-pick]').forEach(b => b.onclick = () => { const [i, n, key] = b.dataset.pick.split('|'), d = draftOf(l[+i]); if(!d) return; const r = d.rows[+n]; if(!key) r.skip = true; else r.key = r.key === key ? '' : key; r.u = true; keep(d); });
    box.querySelectorAll('button[data-forget]').forEach(b => b.onclick = () => { const [i, id] = b.dataset.forget.split('|'); b.disabled = true; forgetOne(l[+i], id); });
    { const b = box.querySelector('.tg-brain'); if(b) b.onclick = () => window.tgLearn.panel(); }
    box.querySelectorAll('input[data-total]').forEach(x => { x.onchange = () => { const d = draftOf(l[+x.dataset.total]); if(!d) return; d.total = Number(x.value) || 0; x.blur(); keep(d); }; x.onblur = () => setTimeout(render, 50); });
  }
  function keep(d){ render(); db.collection('tgDrafts').doc(d.id).set(clean(d)).catch(() => toast('Choix non enregistré : vérifiez la connexion', true)); }

  /* ---------- fiche préparée → formulaire (instantané, sans nouvelle analyse) ---------- */
  const wait = ms => new Promise(r => setTimeout(r, ms));
  async function fill(g, d){
    document.getElementById('btn-new-order').click();
    for(let i = 0; i < 150 && document.getElementById('orderBuilder').style.display !== 'block'; i++) await wait(60);
    window.orderPhotos.reset(); active = g;
    const f = d.info, v = review(g, d), set = (id, x) => { const e = document.getElementById(id); if(e) e.value = x || ''; };
    v.items.forEach((q, k) => { cart[k] = q; });
    applyImportedOrder({name: f.name, phone: f.phone || f.phoneBad, address: f.address, deliveryType: f.delivery || 'domicile', wilaya: f.wilaya, commune: f.commune, officeOption: f.office, total: v.total || null});
    set('o-phone2', f.phone2); set('o-note', d.note); set('text-import', d.text);
    renderCart();
    if(f.delivery === 'stopdesk'){ // liste officielle des bureaux ZR : on attend qu'elle remplace la liste locale
      const o = document.getElementById('o-wilaya').selectedOptions[0], code = o && o.dataset.code;
      for(let i = 0; i < 80 && code && !zrHubsCache[code]; i++) await wait(100);
      await wait(120);
    }
    base = {id: gid(g), d: clean(d), office: f.delivery === 'stopdesk' ? document.getElementById('o-commune').value : ''};
    return v;
  }
  async function edit(g){ const d = draftOf(g); if(!d || opening) return; opening = true; try{ const left = d.rows.filter(r => !r.key && !r.skip && r.s !== 'bar').length; await fill(g, d); window.scrollTo(0, 0); if(left) toast(left + ' modèle(s) à ajouter depuis les catégories', true); }finally{ opening = false; } }
  async function confirmOne(g){
    const d = draftOf(g); if(!d || saving || opening) return;
    const v = review(g, d); if(v.miss.length) return;
    if(v.dup && !await confirmDialog({title: 'Déjà commandé avec ce numéro', text: 'Une commande existe déjà (' + Math.round(v.dup.total || 0) + ' DA). Envoyer quand même celle-ci à ZR ?', ok: 'Oui, envoyer', cancel: 'Non'})) return;
    saving = true;
    const ov = document.createElement('div'); ov.className = 'tg-ov'; ov.textContent = '⏳ Enregistrement…'; document.body.appendChild(ov);
    const had = new Set(orders.map(o => o.id));
    try{
      await fill(g, d);
      const c = document.getElementById('o-commune'), same = document.getElementById('o-wilaya').value === d.info.wilaya && c.value && Object.keys(cart).length === v.items.size;
      if(!same) toast('Vérifiez la commune ou le bureau, puis enregistrez', true);
      else{
        taken = false; document.getElementById('btn-save-order').click();
        await wait(100); while(savingOrder) await wait(100);
        if(taken){ cart = {}; document.getElementById('text-import').value = ''; window.showOrdersHome(); }   // déjà confirmée par l'autre admin (message affiché)
        else if(!orders.some(o => !had.has(o.id) && o.createdBy === who())) toast('Pas encore enregistrée : corrigez puis enregistrez', true);
        else setTimeout(goOrders, 300);
      }
    }catch(e){ console.error(e); toast('Échec : réessayez', true); }
    finally{ ov.remove(); saving = false; render(); }
  }

  function badge(n, ready){
    let b = document.getElementById('tg-badge'); const d = document.getElementById('dash-btn-order'); if(!d) return;
    if(!b){ b = document.createElement('button'); b.type = 'button'; b.id = 'tg-badge'; b.onclick = goOrders; d.insertAdjacentElement('beforebegin', b); }
    b.style.display = n ? '' : 'none'; b.textContent = ready ? '📥 ' + ready + ' commande' + (ready > 1 ? 's' : '') + ' prête' + (ready > 1 ? 's' : '') + ' à confirmer' + (n > ready ? ' (+' + (n - ready) + ')' : '') : '📥 ' + n + ' commande' + (n > 1 ? 's' : '') + ' à compléter';
  }
  function goOrders(){ const t = document.querySelector('[data-tab="commandes"]'); if(t) t.click(); setTimeout(() => { const b = document.getElementById('tg-box'); if(b) b.scrollIntoView({behavior: 'smooth'}); }, 250); }
  const mark = (g, data) => { const b = db.batch(); g.msgs.forEach(m => b.update(db.collection('tgMsgs').doc(m.id), data)); return b.commit(); };
  const who = () => (currentUser && currentUser.name) || '';
  // 🕐 heure d'arrivée dans Telegram (1er message), gardée dans la commande : la liste est rangée dessus, pas sur l'heure de confirmation
  window.tgOrderStamp = () => active && active.msgs[0] && active.msgs[0].at ? {tgAt: active.msgs[0].at, tgMid: Number(active.msgs[0].mid) || 0} : {};

  async function join(g){ try{ await db.collection('tgMsgs').doc(g.msgs[0].id).update({join: true}); }catch(e){ toast('Échec : vérifiez la connexion', true); } }
  async function del(g){
    if(!await confirmDialog({title: 'Ignorer cette commande ?', text: 'Elle disparaît de la liste « À confirmer ». Les messages restent dans Telegram.', ok: 'Oui, ignorer', cancel: 'Non, garder'})) return;
    try{ await mark(g, {status: 'ignored', doneBy: who(), doneAt: Date.now()}); db.collection('tgDrafts').doc(gid(g)).delete().catch(() => {}); }catch(e){ toast('Échec : vérifiez la connexion', true); }
  }
  async function open(g){
    if(opening) return; opening = true;
    try{
      document.getElementById('btn-new-order').click();
      for(let i = 0; i < 100 && document.getElementById('orderBuilder').style.display !== 'block'; i++) await new Promise(r => setTimeout(r, 100));
      if(window.orderPhotos) window.orderPhotos.reset();
      active = g; base = null; window.scrollTo(0, 0);
      const st = document.getElementById('op-status'); if(st) st.textContent = '⏳ Téléchargement des photos…';
      const ta = document.getElementById('text-import');
      if(g.phones.length){ ta.value = textOf(g); document.getElementById('text-import-btn').click(); }
      // petit message à part (« L », « noir »…) : gardé aussi dans la note de la commande
      const extra = g.texts.filter(t => !phones(t).length).join(' · '), n = document.getElementById('o-note'); if(n && extra) n.value = extra.slice(0, 300);
      const got = await Promise.all(g.photos.map(m => photo(m).catch(() => null))), files = got.filter(Boolean);
      if(active !== g) return;
      if(files.length && window.orderPhotos) await window.orderPhotos.run(files);
      if(active !== g) return;
      if(!g.phones.length && g.texts.length && !ta.value.trim()) ta.value = textOf(g);
      if(files.length < got.length) toast((got.length - files.length) + ' photo(s) non téléchargée(s) : vérifiez dans Telegram', true);
    }catch(e){ console.error(e); toast('Ouverture impossible : réessayez', true); }
    finally{ opening = false; }
  }

  // confirmation : une seule personne peut enregistrer une commande du groupe
  function hookSave(){
    const orig = window.saveNewOrder; if(typeof orig !== 'function' || orig._tg) return;
    const w = async function(){
      const g = active; if(!g) return orig.apply(this, arguments);
      const ref = db.collection('tgMsgs').doc(g.msgs[0].id);
      try{
        await db.runTransaction(async t => { const d = (await t.get(ref)).data() || {}; if(!live(d)) throw new Error('TAKEN' + (d.doneBy || '')); t.update(ref, {status: 'saving', savingAt: Date.now(), doneBy: who()}); });
      }catch(e){ const s = String(e.message || ''); taken = s.startsWith('TAKEN'); toast(s.startsWith('TAKEN') ? 'Déjà confirmée' + (s.slice(5) ? ' par ' + s.slice(5) : '') + ' : rien n\'a été enregistré' : 'Connexion impossible : rien n\'a été enregistré, réessayez', true); return; }
      const seen = window.tgLearn ? {b: base && base.id === gid(g) ? base : null, now: window.orderPhotos ? window.orderPhotos.lines() : []} : null;
      const had = new Set(orders.map(o => o.id)), t0 = new Date(Date.now() - 2000).toISOString();
      let o = null;
      try{ return await orig.apply(this, arguments); }
      finally{
        o = orders.find(x => !had.has(x.id) && x.createdBy === who() && x.createdAt >= t0);
        try{
          if(o){ await mark(g, {status: 'done', orderId: o.id, doneBy: who(), doneAt: Date.now()}); if(active === g) active = null; db.collection('tgDrafts').doc(gid(g)).delete().catch(() => {}); }
          else await ref.update({status: 'new'});
          if(o && seen) learn(seen, o).catch(e => console.warn('mémoire', e));
        }catch(e){ if(o) toast('Commande enregistrée, mais elle reste dans « À confirmer » : ignorez-la avec 🗑️', true); }
      }
    };
    w._tg = true; window.saveNewOrder = w;
    const home = window.showOrdersHome; window.showOrdersHome = function(){ active = null; const r = home.apply(this, arguments); render(); return r; };
  }

  /* 🧠 commande enregistrée : ce qui a été corrigé est retenu, puis les commandes qui attendent sont relues avec */
  async function learn(seen, o){
    const c = o.customer || {}, d = seen.b && seen.b.d; let n = 0;
    for(const [r, key] of window.tgLearn.photoFixes((d ? d.rows : []).concat(seen.now), o.items || [])) if(await window.tgLearn.learnPhoto(r.t, key).catch(() => false)) n++;
    if(d && d.info && d.text){   // (commande ouverte sans fiche : order-parse.js apprend du texte lui-même)
      n += window.tgLearn.learnText(d.text, {wilaya: d.info.wilaya, commune: d.info.commune, office: d.info.office ? seen.b.office : ''}, {name: c.name, wilaya: c.wilaya, commune: c.commune, delivery: c.deliveryType}, d.info.mem);
      if(c.deliveryType !== 'main') window.parseTools.learnName(d.info.name, c.name);
    }
    if(n){ toast('🧠 Correction retenue'); await relearn(); }
  }
  async function relearn(){
    for(const g of drafts()){
      const d = draftOf(g); if(!d) continue; let ch = false;
      for(const r of d.rows){
        if(r.s === 'bar' || r.skip || r.u || (r.s !== 'sure' && r.key)) continue;
        try{ const f = await window.orderPhotos._fp(r.t), h = window.tgLearn.photo(f.px, f.ar);
          if(h && h.sure && h.cand.key !== r.key && (r.s !== 'sure' || r.m || h.sim >= .97)){ r.s = 'sure'; r.key = h.cand.key; r.m = h.id; r.cands = [{key: h.cand.key, g: window.orderPhotos.sig(h.cand.img)}]; ch = true; } }catch(e){}
      }
      const had = new Set((d.info.mem || []).map(x => x.id)), now = d.text ? window.tgLearn.place(d.text).used : [];
      if(now.some(x => !had.has(x.id))) try{ d.info = await window.parseOrderFull(d.text); ch = true; }catch(e){}
      if(ch && draftOf(g) === d) keep(d);
    }
  }
  async function forgetOne(g, id){   // « Oublier » sur une fiche : le souvenir est retiré et la commande relue
    await window.tgLearn.forget(id); drafts_.delete(gid(g)); db.collection('tgDrafts').doc(gid(g)).delete().catch(() => {}); toast('Oublié : la commande est relue'); render(); prepareNext();
  }

  function listen(){
    if(unsub || typeof db === 'undefined' || !db || !currentUser || !firebase.auth().currentUser) return;
    // à confirmer (sans limite de date) + tout ce qui est récent : une commande déjà traitée sépare ses voisines
    const col = db.collection('tgMsgs'), parts = [new Map(), new Map()], offs = [];
    const day = n => new Date(Date.now() - n * 86400e3).toISOString();
    const got = i => s => { parts[i] = new Map(s.docs.map(d => [d.id, d.data()])); msgs = [...new Map([...parts[1], ...parts[0]]).values()]; if(parts[1].size) msgs = msgs.map(m => parts[1].get(m.id) || m); render(); };
    offs.push(db.collection('tgDrafts').limit(300).onSnapshot(s => { drafts_ = new Map(s.docs.map(d => [d.id, d.data()])); render(); }, () => {}));
    const err = () => { offs.forEach(f => f()); unsub = null; };
    unsub = () => offs.forEach(f => f());
    offs.push(col.where('status', 'in', ['new', 'saving']).limit(600).onSnapshot(got(0), err));
    offs.push(col.where('at', '>=', day(3)).limit(800).onSnapshot(got(1), err));
    // ménage : messages traités ou non de plus de 60 jours (données des clientes)
    if(currentUser.role === 'admin') setTimeout(() => col.where('at', '<', day(60)).limit(200).get().then(s => { if(s.empty) return; const b = db.batch(); s.docs.forEach(d => b.delete(d.ref)); return b.commit(); }).catch(() => {}), 20000);
  }

  /* ---------- réglage (admin) ---------- */
  async function settings(){
    let m = document.getElementById('tgModal');
    if(!m){ m = document.createElement('div'); m.id = 'tgModal'; document.body.appendChild(m); m.onclick = e => { if(e.target === m) m.classList.remove('show'); }; }
    const show = h => { m.innerHTML = '<div class="tg-m"><h3>📥 Commandes Telegram</h3>' + h + '<button type="button" class="btn-secondary" id="tg-x">Fermer</button></div>'; m.querySelector('#tg-x').onclick = () => m.classList.remove('show'); };
    m.classList.add('show'); show('<p>⏳ Vérification…</p>');
    let s; try{ s = await (await fetch(API + '/tg/status', {cache: 'no-store'})).json(); }catch(e){ show('<p>❌ Relais injoignable : vérifiez la connexion.</p>'); return; }
    const row = (ok, t) => `<p>${ok ? '✅' : '⬜'} ${t}</p>`;
    let h = row(s.token, 'Jeton du bot dans Cloudflare <small>(secret TELEGRAM_BOT_TOKEN)</small>') + row(s.hook, s.bot ? 'Bot connecté : @' + esc(s.bot) : 'Bot connecté')
      + row(s.linked, s.linked ? 'Groupe lié : ' + esc(s.title) : 'Groupe lié') + row(s.admin, 'Bot administrateur du groupe');
    if(s.error) h += '<p>❌ ' + esc(s.error) + '</p>';
    if(s.hook) h += '<button type="button" class="btn-primary" id="tg-code">' + (s.linked ? 'Lier un autre groupe' : 'Lier le groupe') + '</button><div id="tg-codebox"></div>';
    h += '<button type="button" class="btn-secondary" id="tg-re">Vérifier à nouveau</button>';
    if(window.tgLearn) h += '<button type="button" class="btn-secondary" id="tg-mem">🧠 Mémoire des corrections (' + window.tgLearn.count() + ')</button>';
    show(h); m.querySelector('#tg-re').onclick = settings; { const b = m.querySelector('#tg-mem'); if(b) b.onclick = () => { m.classList.remove('show'); window.tgLearn.panel(); }; }
    const c = m.querySelector('#tg-code'); if(c) c.onclick = async () => {
      const code = [...crypto.getRandomValues(new Uint8Array(4))].map(b => b.toString(16).padStart(2, '0')).join('');
      try{ await db.collection('meta').doc('tg').set({code, codeAt: Date.now()}, {merge: true}); }catch(e){ toast('Échec : vérifiez la connexion', true); return; }
      const line = '/lier ' + code;
      m.querySelector('#tg-codebox').innerHTML = '<p>Envoyez ce message dans le groupe (valable 30 min) :</p><button type="button" class="tg-line">' + line + ' 📋</button>';
      m.querySelector('.tg-line').onclick = async () => { try{ await navigator.clipboard.writeText(line); toast('Copié'); }catch(e){ toast('Recopiez le message à la main', true); } };
    };
  }
  function install(){
    const nb = document.getElementById('btn-new-order'); if(!nb) return;
    const b = document.createElement('div'); b.id = 'tg-box'; b.style.display = 'none'; nb.insertAdjacentElement('afterend', b);
    const act = document.querySelector('#view-accueil .dash-actions');
    if(act){ const a = document.createElement('button'); a.className = 'dash-action admin-only'; a.id = 'dash-btn-tg'; a.style.gridColumn = '1 / -1'; a.textContent = '📥 Commandes Telegram'; a.onclick = settings; act.appendChild(a); }
    const st = document.createElement('style');
    st.textContent = `#tg-box{margin:14px 0;} .tg-brain{float:right;border:0;border-radius:11px;padding:8px 11px;font:inherit;font-size:13px;font-weight:700;background:rgba(128,128,128,.16);color:inherit;} .tg-mem{display:flex;align-items:center;gap:8px;font-size:13px;margin-top:7px;background:rgba(168,61,141,.1);border-radius:11px;padding:7px 9px;} .tg-mem span{flex:1;min-width:0;overflow-wrap:anywhere;} .tg-mem button{border:0;background:none;color:inherit;font:inherit;font-weight:700;text-decoration:underline;padding:6px;}
      .tg-h{font-size:17px;font-weight:800;margin-bottom:8px;} .tg-h b{background:#a83d8d;color:#fff;border-radius:20px;padding:1px 9px;font-size:14px;}
      .tg-card{background:var(--card,#fff);border:1.5px solid rgba(168,61,141,.45);border-radius:16px;padding:12px;margin-bottom:10px;} .tg-card.part{border-color:rgba(128,128,128,.4);}
      .tg-card.ready{border:2px solid #1f9d55;} .tg-tel{font-size:20px;font-weight:800;letter-spacing:.5px;margin:2px 0;}
      .tg-its{display:flex;gap:8px;overflow-x:auto;padding:10px 0 4px;} .tg-it{flex:0 0 92px;position:relative;font-size:12px;} .tg-it img{width:92px;height:118px;object-fit:cover;border-radius:10px;display:block;} .tg-it b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:3px;} .tg-it i{position:absolute;top:5px;right:5px;background:#a83d8d;color:#fff;border-radius:12px;padding:1px 8px;font-style:normal;font-weight:800;}
      .tg-ask{display:flex;gap:9px;border-top:1px solid rgba(128,128,128,.25);padding:9px 0;} .tg-ask .q{width:58px;height:78px;object-fit:cover;border-radius:8px;flex:none;} .tg-cs{display:flex;gap:7px;flex-wrap:wrap;margin-top:5px;} .tg-cs button{width:70px;border:2px solid transparent;border-radius:9px;padding:2px;background:rgba(128,128,128,.13);color:inherit;font:inherit;} .tg-cs button.on{border-color:#1f9d55;} .tg-cs button:disabled{opacity:.45;} .tg-cs img{width:100%;height:66px;object-fit:cover;border-radius:6px;display:block;} .tg-cs small{display:block;font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;} .tg-cs .tg-skip{width:auto;padding:8px;font-size:12px;font-weight:700;}
      .tg-tot{display:flex;align-items:center;gap:7px;font-size:14.5px;font-weight:800;margin:8px 0;} .tg-tot input{flex:1;min-width:0;border:1.5px solid rgba(128,128,128,.4);border-radius:10px;padding:9px;font:inherit;font-size:17px;font-weight:800;background:transparent;color:inherit;}
      .tg-w.miss{color:#c0392b;} html[data-theme="dark"] .tg-w.miss{color:#ff7b6b;} .tg-shot{font-size:13.5px;margin-top:5px;} .tg-shot img{width:100%;border-radius:8px;margin-top:5px;} .tg-from{font-size:12px;opacity:.65;margin-top:7px;}
      .tg-go{width:100%;border:0;border-radius:13px;padding:14px;margin-top:9px;background:#1f9d55;color:#fff;font:inherit;font-size:16px;font-weight:800;} .tg-go:disabled{opacity:.4;} .tg-b .tg-go{margin:0;} .tg-b .tg-go.alt{background:#6b5a66 !important;}
      .tg-ov{position:fixed;inset:0;z-index:9000;background:rgba(30,15,25,.72);color:#fff;display:flex;align-items:center;justify-content:center;font-size:19px;font-weight:800;}
      .tg-n{font-size:16px;font-weight:800;margin-top:8px;} .tg-s{font-size:13.5px;opacity:.8;} .tg-w{font-size:13.5px;font-weight:700;margin-top:4px;}
      .tg-b{display:flex;gap:8px;margin-top:10px;} .tg-b button{border:0;border-radius:12px;padding:11px;font:inherit;font-size:13.5px;font-weight:800;background:rgba(128,128,128,.16);color:inherit;} .tg-b .tg-go{flex:1;background:#1f9d55;color:#fff;font-size:15px;}
      #tg-badge{width:100%;border:0;border-radius:16px;padding:14px;margin:0 0 10px;font:inherit;font-size:16px;font-weight:800;background:#a83d8d;color:#fff;grid-column:1/-1;}
      #tgModal{position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.45);display:none;align-items:flex-end;justify-content:center;} #tgModal.show{display:flex;}
      .tg-m{background:var(--card,#fff);color:var(--plum,#222);width:100%;max-width:520px;max-height:88vh;overflow:auto;border-radius:20px 20px 0 0;padding:18px 16px 22px;box-sizing:border-box;} .tg-m h3{margin:0 0 8px;} .tg-m p{margin:8px 0;font-size:15px;} .tg-m button{width:100%;margin-top:10px;} .tg-line{border:1.5px dashed #a83d8d;border-radius:12px;padding:13px;background:none;color:inherit;font:700 17px monospace;}`;
    document.head.appendChild(st);
    hookSave(); listen(); setInterval(() => { listen(); prepareNext(); }, 4000);
    document.addEventListener('visibilitychange', () => { if(!document.hidden) prepareNext(); });
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install); else install();
  window.tgOrders = {group, open, _prep: prepareNext, _drafts: () => drafts_, _review: () => drafts().map(g => { const d = draftOf(g); return d ? review(g, d).miss : null; }), _set: l => { msgs = l; render(); }, _photo: (id, b) => urls.set(id, Promise.resolve(b)), _active: () => active};
})();
