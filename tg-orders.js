/* =====================================================================
   📥 Commandes du groupe Telegram → liste « À confirmer »
   Le relais range chaque message du groupe dans tgMsgs. Ici on les regroupe par cliente,
   puis « Ouvrir » remplit la commande (articles + infos). RIEN n'est enregistré, retiré du
   stock ou envoyé à ZR avant « Enregistrer la commande ».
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
    const close = () => { if(g && g.msgs.length) out.push(g); g = null; };
    msgs.slice().sort((a, b) => a.chat === b.chat ? a.mid - b.mid : (a.at < b.at ? -1 : 1)).forEach(m => {
      if(isSep(m)){ close(); if(live(m)) out.push({sep: true, msgs: [m]}); return; }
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

  function render(){
    const box = document.getElementById('tg-box'); if(!box) return;
    const l = drafts().reverse(); box.style.display = l.length ? '' : 'none';
    badge(l.length);
    box.innerHTML = '<div class="tg-h">📥 À confirmer <b>' + l.length + '</b></div>' + l.map((g, i) => {
      let r = {}; try{ r = window.smartParseOrder ? window.smartParseOrder(textOf(g)) : {}; }catch(e){}
      const ok = g.phones.length && g.photos.length,  when = new Date(g.msgs[0].at);
      return `<div class="tg-card ${ok ? '' : 'part'}"><div class="tg-ph">${g.photos.slice(0, 4).map(m => `<img data-m="${esc(m.id)}" alt="">`).join('')}${g.photos.length > 4 ? '<span>+' + (g.photos.length - 4) + '</span>' : ''}</div>
        <div class="tg-n">${esc(r.name || (g.phones.length ? 'Cliente' : 'Commande en photo'))} ${r.phone ? '<bdi>' + esc(r.phone) + '</bdi>' : ''}</div>
        <div class="tg-s">${esc([r.commune, r.wilaya].filter(Boolean).join(', '))}${r.wilaya ? ' · ' + (r.deliveryType === 'stopdesk' ? 'Stop Desk' : 'Domicile') + ' · ' : ''}${when.toLocaleTimeString('fr', {hour: '2-digit', minute: '2-digit'})}${g.msgs[0].from ? ' · ' + esc(g.msgs[0].from) : ''}</div>
        ${ok ? '' : `<div class="tg-w">⚠️ ${!g.phones.length ? 'Infos à lire sur la capture (à l\'ouverture)' : 'Pas de photo'}</div>`}
        <div class="tg-b"><button type="button" class="tg-go" data-a="open" data-i="${i}">Ouvrir et confirmer</button>${i < l.length - 1 ? `<button type="button" data-a="join" data-i="${i}" title="Même cliente que la commande précédente">🔗 Fusionner</button>` : ''}<button type="button" data-a="del" data-i="${i}" aria-label="Ignorer">🗑️</button></div></div>`;
    }).join('');
    box.querySelectorAll('img[data-m]').forEach(im => { const m = msgs.find(x => x.id === im.dataset.m); photo(m, true).then(b => { im.src = URL.createObjectURL(b); im.onload = () => URL.revokeObjectURL(im.src); }).catch(() => { im.alt = '📷'; }); });
    box.querySelectorAll('button[data-a]').forEach(b => b.onclick = () => { const g = l[+b.dataset.i]; ({open, join, del})[b.dataset.a](g); });
  }
  function badge(n){
    let b = document.getElementById('tg-badge'); const d = document.getElementById('dash-btn-order'); if(!d) return;
    if(!b){ b = document.createElement('button'); b.type = 'button'; b.id = 'tg-badge'; b.onclick = goOrders; d.insertAdjacentElement('beforebegin', b); }
    b.style.display = n ? '' : 'none'; b.textContent = '📥 ' + n + ' commande' + (n > 1 ? 's' : '') + ' à confirmer';
  }
  function goOrders(){ const t = document.querySelector('[data-tab="commandes"]'); if(t) t.click(); setTimeout(() => { const b = document.getElementById('tg-box'); if(b) b.scrollIntoView({behavior: 'smooth'}); }, 250); }
  const mark = (g, data) => { const b = db.batch(); g.msgs.forEach(m => b.update(db.collection('tgMsgs').doc(m.id), data)); return b.commit(); };
  const who = () => (currentUser && currentUser.name) || '';

  async function join(g){ try{ await db.collection('tgMsgs').doc(g.msgs[0].id).update({join: true}); }catch(e){ toast('Échec : vérifiez la connexion', true); } }
  async function del(g){
    if(!await confirmDialog({title: 'Ignorer cette commande ?', text: 'Elle disparaît de la liste « À confirmer ». Les messages restent dans Telegram.', ok: 'Oui, ignorer', cancel: 'Non, garder'})) return;
    try{ await mark(g, {status: 'ignored', doneBy: who(), doneAt: Date.now()}); }catch(e){ toast('Échec : vérifiez la connexion', true); }
  }
  async function open(g){
    if(opening) return; opening = true;
    try{
      document.getElementById('btn-new-order').click();
      for(let i = 0; i < 100 && document.getElementById('orderBuilder').style.display !== 'block'; i++) await new Promise(r => setTimeout(r, 100));
      if(window.orderPhotos) window.orderPhotos.reset();
      active = g; window.scrollTo(0, 0);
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
      }catch(e){ const s = String(e.message || ''); toast(s.startsWith('TAKEN') ? 'Déjà confirmée' + (s.slice(5) ? ' par ' + s.slice(5) : '') + ' : rien n\'a été enregistré' : 'Connexion impossible : rien n\'a été enregistré, réessayez', true); return; }
      const had = new Set(orders.map(o => o.id)), t0 = new Date(Date.now() - 2000).toISOString();
      let o = null;
      try{ return await orig.apply(this, arguments); }
      finally{
        o = orders.find(x => !had.has(x.id) && x.createdBy === who() && x.createdAt >= t0);
        try{
          if(o){ await mark(g, {status: 'done', orderId: o.id, doneBy: who(), doneAt: Date.now()}); if(active === g) active = null; }
          else await ref.update({status: 'new'});
        }catch(e){ if(o) toast('Commande enregistrée, mais elle reste dans « À confirmer » : ignorez-la avec 🗑️', true); }
      }
    };
    w._tg = true; window.saveNewOrder = w;
    const home = window.showOrdersHome; window.showOrdersHome = function(){ active = null; const r = home.apply(this, arguments); render(); return r; };
  }

  function listen(){
    if(unsub || typeof db === 'undefined' || !db || !currentUser || !firebase.auth().currentUser) return;
    // à confirmer (sans limite de date) + tout ce qui est récent : une commande déjà traitée sépare ses voisines
    const col = db.collection('tgMsgs'), parts = [new Map(), new Map()], offs = [];
    const day = n => new Date(Date.now() - n * 86400e3).toISOString();
    const got = i => s => { parts[i] = new Map(s.docs.map(d => [d.id, d.data()])); msgs = [...new Map([...parts[1], ...parts[0]]).values()]; if(parts[1].size) msgs = msgs.map(m => parts[1].get(m.id) || m); render(); };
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
    show(h); m.querySelector('#tg-re').onclick = settings;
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
    st.textContent = `#tg-box{margin:14px 0;} .tg-h{font-size:17px;font-weight:800;margin-bottom:8px;} .tg-h b{background:#a83d8d;color:#fff;border-radius:20px;padding:1px 9px;font-size:14px;}
      .tg-card{background:var(--card,#fff);border:1.5px solid rgba(168,61,141,.45);border-radius:16px;padding:12px;margin-bottom:10px;} .tg-card.part{border-color:rgba(128,128,128,.4);}
      .tg-ph{display:flex;gap:6px;align-items:center;} .tg-ph img{width:58px;height:76px;object-fit:cover;border-radius:9px;background:rgba(128,128,128,.18);} .tg-ph span{font-weight:800;}
      .tg-n{font-size:16px;font-weight:800;margin-top:8px;} .tg-s{font-size:13.5px;opacity:.8;} .tg-w{font-size:13.5px;font-weight:700;margin-top:4px;}
      .tg-b{display:flex;gap:8px;margin-top:10px;} .tg-b button{border:0;border-radius:12px;padding:11px;font:inherit;font-size:13.5px;font-weight:800;background:rgba(128,128,128,.16);color:inherit;} .tg-b .tg-go{flex:1;background:#1f9d55;color:#fff;font-size:15px;}
      #tg-badge{width:100%;border:0;border-radius:16px;padding:14px;margin:0 0 10px;font:inherit;font-size:16px;font-weight:800;background:#a83d8d;color:#fff;grid-column:1/-1;}
      #tgModal{position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.45);display:none;align-items:flex-end;justify-content:center;} #tgModal.show{display:flex;}
      .tg-m{background:var(--card,#fff);color:var(--plum,#222);width:100%;max-width:520px;max-height:88vh;overflow:auto;border-radius:20px 20px 0 0;padding:18px 16px 22px;box-sizing:border-box;} .tg-m h3{margin:0 0 8px;} .tg-m p{margin:8px 0;font-size:15px;} .tg-m button{width:100%;margin-top:10px;} .tg-line{border:1.5px dashed #a83d8d;border-radius:12px;padding:13px;background:none;color:inherit;font:700 17px monospace;}`;
    document.head.appendChild(st);
    hookSave(); listen(); setInterval(listen, 4000);
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install); else install();
  window.tgOrders = {group, open, _set: l => { msgs = l; render(); }, _photo: (id, b) => urls.set(id, Promise.resolve(b)), _active: () => active};
})();
