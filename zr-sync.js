/* =====================================================================
   Atelier Stock ⇄ ZR Express
   - Chaque nouvelle commande est envoyée automatiquement à ZR Express
     (via le Worker Cloudflare « atelier-zr », qui garde les identifiants).
   - Commande reportée : envoyée le jour prévu (par le Worker).
   - Numéro de suivi + état du colis affichés sur la commande.
   L'adresse du Worker est enregistrée dans Firestore (meta/zr) par l'admin :
   tous les téléphones l'utilisent, sans aucun identifiant ZR dedans.
   Dépend de : db, orders, currentUser, toast, wilayasList (index.html)
   ===================================================================== */
(function(){
  let relay = '';            // adresse du Worker
  let loaded = false;

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const isAdmin = () => typeof currentUser !== 'undefined' && currentUser && currentUser.role === 'admin';
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

  async function loadCfg(){
    try{
      const d = await db.collection('meta').doc('zr').get();
      relay = (d.exists && d.data().url || '').replace(/\/+$/, '');
    }catch(e){}
    if(window.ordersShown && window.zrLabelsButton) window.zrLabelsButton(window.ordersShown);
    loaded = true;
  }

  async function call(path, body){
    if(!relay) throw new Error('ZR Express non configuré');
    const r = await fetch(relay + path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body || {})});
    let j = {}; try{ j = await r.json(); }catch(e){}
    if(!r.ok && !j.zr) throw new Error(j.error || ('Erreur ' + r.status));
    return j;
  }

  /* ---------- Avant l'enregistrement d'une commande (nouvelle ou modifiée) ---------- */
  function prepare(o){
    if((!relay && !window.zrLink) || !o || !o.customer) return;
    if(o.customer.deliveryType === 'main') return;             // 🤝 remise en main propre : jamais envoyée à ZR
    // 📎 colis déjà créé à la main chez ZR : on le rattache, aucun nouveau colis
    const k = window.zrLink;
    if(k && k.parcelId && !(o.zr && o.zr.parcelId)){
      const now = new Date().toISOString(), w = (typeof wilayasList !== 'undefined' ? wilayasList : []).find(x => norm(x.name) === norm(o.customer.wilaya));
      if(w) o.customer.wilayaCode = w.code;
      o.zr = {status: 'sent', active: true, parcelId: k.parcelId, tracking: k.tracking || '', state: k.state || 'Commande reçue', stage: k.stage || 'created', situation: '',
        sentAt: k.at && !isNaN(Date.parse(k.at)) ? new Date(k.at).toISOString() : now, updatedAt: now, lastCheck: 0, error: '', attempts: 0, linked: true};
      return;
    }
    const z = o.zr || null;
    const w0 = (typeof wilayasList !== 'undefined' ? wilayasList : []).find(x => norm(x.name) === norm(o.customer.wilaya));
    if(w0) o.customer.wilayaCode = w0.code;
    if(z && z.parcelId) return;                                // déjà chez ZR : remplacé via zrUpdateParcel après l'enregistrement
    // anciennes commandes (avant le branchement ZR) : jamais envoyées automatiquement
    if(!z && !o._force && Date.now() - Date.parse(o.createdAt || 0) > 10*60*1000) return;
    const w = (typeof wilayasList !== 'undefined' ? wilayasList : []).find(x => norm(x.name) === norm(o.customer.wilaya));
    if(w) o.customer.wilayaCode = w.code;
    o.zrDesc = 'ملابس نسائية';   // texte affiché sur le bordereau (pas le détail des articles)
    o.zr = Object.assign({}, z || {}, {
      status: 'queued', active: true, error: '',
      sendAfter: o.deferred && o.deferredDate ? o.deferredDate : '',
      updatedAt: new Date().toISOString()
    });
    if(!z) o.zr.attempts = 0;
  }

  /* ---------- Après l'enregistrement : envoi immédiat si pas reportée ---------- */
  function today(){ const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); }
  function afterSave(o){
    if(relay && o && o.zr && o.zr.linked && !o.zr.lastCheck){ toast('📎 Liée au colis ' + (o.zr.tracking || 'ZR')); call('/track', {id: o.id}).catch(() => {}); return; }
    if(!relay || !o || !o.zr || o.zr.parcelId || o.zr.status !== 'queued') return;
    if(o.zr.sendAfter && o.zr.sendAfter > today()) return;    // reportée : le Worker l'enverra le jour prévu
    call('/send', {id: o.id}).then(j => {
      if(j.ok && j.zr && j.zr.tracking) toast('🚚 Envoyée à ZR Express — ' + j.zr.tracking);
      else if(j.zr && j.zr.status === 'error') toast('ZR Express : ' + (j.zr.error || 'erreur'), true);
    }).catch(()=>{ /* le Worker réessaiera tout seul dans quelques minutes */ });
  }

  /* ---------- Affichage ---------- */
  const STAGE = {
    created:          ['📦', 'Chez ZR', '#5b6b8c', '#e8edf7'],
    in_transit:       ['🚚', 'En route', '#8a5a1f', '#fbe9d3'],
    at_hub:           ['🏢', 'Au bureau', '#8a5a1f', '#fbe9d3'],
    out_for_delivery: ['🛵', 'En livraison', '#1f6b8a', '#d9f0f7'],
    delivered:        ['✅', 'Livrée', '#1f7a4a', '#dcf3e6'],
    returned:         ['↩️', 'Retour', '#a4483f', '#f8dedb']
  };
  // Situations de livraison ZR : même couleur que dans ZR Express
  function sitStyle(t){
    const k = norm(t);
    if(/ne repond pas 3|annule/.test(k)) return ['📵', '#fff', '#c0392b'];
    if(/ne repond pas/.test(k)) return ['📵', '#7a4b00', '#ffe7a8'];
    if(/commune erronee/.test(k)) return ['📍', '#7a4b00', '#ffe7a8'];
    if(/report|rendez vous/.test(k)) return ['📅', '#065f46', '#d1fae5'];
    if(/changement stop ?desk/.test(k)) return ['🏢', '#1f6b3a', '#dcf3e6'];
    if(/sms/.test(k)) return ['✉️', '#1a5fa0', '#dcebfa'];
    if(/appel/.test(k)) return ['📞', '#1a5fa0', '#dcebfa'];
    return ['ℹ️', '#444', '#eee'];
  }
  function sitBadge(o){
    const t = o && o.zr && o.zr.situation;
    if(!t || /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(t) || o.zr.stage === 'delivered' || o.zr.stage === 'returned') return '';
    const s = sitStyle(t);
    const rd = o.zr.reportDate && /report/i.test(t) ? ' → ' + new Date(o.zr.reportDate + 'T00:00:00').toLocaleDateString('fr-FR', {day: 'numeric', month: 'short'}) : '';
    const why = o.zr.situationNote && !/report/i.test(t) ? ' · ' + esc(String(o.zr.situationNote).replace(/\.$/, '')) : '';
    return `<div class="zr-badge" style="color:${s[1]};background:${s[2]}">${s[0]} ${esc(t)}${rd}${why}</div>`;
  }

  function info(o){
    const z = o && o.zr;
    if(!z) return null;
    if(z.status === 'error') return ['⚠️', 'Erreur ZR', '#fff', '#a4483f', z.error];
    if(!z.parcelId){
      if(z.sendAfter && z.sendAfter > today()) return ['🕓', 'ZR : envoi le ' + new Date(z.sendAfter + 'T00:00:00').toLocaleDateString('fr-FR'), '#8a5a1f', '#fbe9d3'];
      return ['⏳', 'Envoi à ZR…', '#5b6b8c', '#eef0f5'];
    }
    const s = STAGE[z.stage] || STAGE.created;
    // le texte affiché est celui du système ZR Express (ex. « Sortie en livraison ») ; l'icône/couleur vient de l'étape
    return [s[0], z.state || s[1], s[2], s[3]];
  }
  function badge(o){
    if(o && o.source === 'shopify' && !o.zr) return '<div class="zr-badges"><div class="zr-badge" style="color:#5b2a86;background:#efe3fb">🛍️ Site Shopify — à confirmer</div></div>';
    if(o && o.source === 'site' && !o.zr) return '<div class="zr-badges"><div class="zr-badge" style="color:#5b2a86;background:#efe3fb">🌐 Site web ' + esc((o.site && o.site.name) || '') + ' — à confirmer</div></div>';
    if(o && o.customer && o.customer.deliveryType === 'main' && !(o.zr && o.zr.parcelId)){
      const planned = o.deferred && o.deferredDate && !o.handDone;
      return planned
        ? '<div class="zr-badges"><div class="zr-badge" style="color:#1d4f86;background:#e3f0ff">🤝 Remise prévue</div></div>'
        : '<div class="zr-badges"><div class="zr-badge" style="color:#1f7a4a;background:#dcf3e6">✅ Livrée · 🤝 En main propre</div></div>';
    }
    const i = info(o);
    if(!i) return '';
    const t = o.zr.tracking ? `<div class="zr-badge" style="color:#111;background:#FFCC00;font-family:monospace;font-weight:800">${esc(o.zr.tracking)}</div>` : '';
    return `<div class="zr-badges"><div class="zr-badge" style="color:${i[2]};background:${i[3]}">${i[0]} ${esc(i[1])}</div>${t}${sitBadge(o)}${o.siteCancelled ? '<div class="zr-badge" style="color:#fff;background:#a4483f">🌐 Annulée sur le site</div>' : ''}</div>`;
  }

  let detailId = null;
  function detail(o){
    detailId = o.id;
    const el = document.getElementById('od-zr');
    if(!el) return;
    const z = o.zr;
    if(o.customer && o.customer.deliveryType === 'main' && !(z && z.parcelId)){   // 🤝 en main propre : pas de ZR
      el.innerHTML = window.handBox ? window.handBox(o) : '';
      if(window.handBind) window.handBind(el, o);
      return;
    }
    if(!relay){ el.innerHTML = ''; return; }
    if(!z && o.swap){ el.innerHTML = ''; return; }   // 🔁 swap fait : part avec un autre colis, rien à envoyer
    if(!z){
      el.innerHTML = `<div class="zr-box"><div class="zr-h"><span class="zr-mark">ZR</span> ZR Express</div><div class="zr-sub">${o.source === 'site' ? '🌐 Commande du site ' + esc((o.site && o.site.name) || '') + ' — appelez la cliente pour confirmer' + (o.customer && o.customer.deliveryType === 'stopdesk' ? ', choisissez le bureau Stop desk avec « Modifier »' : '') + ', puis envoyez.<br>Livraison comprise dans le total : ' + Math.round((o.site && o.site.shipping) || 0) + ' DA' : o.source === 'shopify' ? '🛍️ Commande du site ' + esc((o.shopify && o.shopify.name) || '') + ' — appelez la cliente pour confirmer (vérifiez la wilaya, la commune' + (o.customer && o.customer.deliveryType === 'stopdesk' ? ' et le bureau Stop desk' : '') + '), puis envoyez.' + (o.shopify && o.shopify.shipping ? '<br>Livraison payée sur le site : ' + Math.round(o.shopify.shipping) + ' DA · total site : ' + Math.round(o.shopify.total) + ' DA' : '') : 'Commande pas envoyée à ZR.'}</div>
        <button class="zr-btn" data-zr="send">Envoyer à ZR Express</button></div>`;
    }else{
      const i = info(o);
      const hist = '';
      const pending = !z.parcelId && z.status !== 'error' && !(z.sendAfter && z.sendAfter > today());
      const err = z.status === 'error' ? `<div class="zr-err">${esc(z.error || 'Erreur')}</div>`
        : (pending && z.error ? `<div class="zr-err" style="opacity:.9">Dernier essai : ${esc(z.error)}${z.attempts ? ' (' + z.attempts + ' essai' + (z.attempts > 1 ? 's' : '') + ')' : ''}</div>` : '');
      const tr = z.tracking ? `<div class="zr-track"><span>N° de suivi</span><b>${esc(z.tracking)}</b><button class="zr-mini" data-zr="copy">Copier</button></div>` : '';
      const btns = [];
      if(z.status === 'error') btns.push('<button class="zr-btn" data-zr="retry">🔁 Corriger puis réessayer</button>');
      else if(pending) btns.push('<button class="zr-btn" data-zr="retry">🚚 Envoyer à ZR maintenant</button>');
      if(z.parcelId){
        btns.push('<button class="zr-btn ghost" data-zr="label">🏷️ Étiquette</button>');
        btns.push('<button class="zr-btn ghost" data-zr="track">🔄 Actualiser</button>');
        btns.push('<button class="zr-btn ghost" data-zr="history">📜 Historique</button>');
      }
      el.innerHTML = `<div class="zr-box"><div class="zr-h"><span class="zr-mark">ZR</span> ZR Express <span class="zr-badge" style="color:${i[2]};background:${i[3]}">${i[0]} ${esc(i[1])}</span></div>
        ${sitBadge(o) ? '<div style="margin-top:8px">' + sitBadge(o) + '</div>' : ''}${tr}${hist}${err}<div class="zr-row">${btns.join('')}</div><div class="zr-hist" id="zr-hist"></div></div>`;
    }
    el.querySelectorAll('[data-zr]').forEach(b => b.onclick = () => action(b.dataset.zr, o, b));
  }
  async function showHistory(o, btn){
    const box = document.getElementById('zr-hist');
    if(!box) return;
    if(box.dataset.open === '1'){ box.dataset.open = ''; box.innerHTML = ''; btn.textContent = '📜 Historique'; return; }
    btn.disabled = true; btn.textContent = '⏳';
    try{
      const j = await call('/history', {id: o.id});
      const ev = j.events || [];
      const fmt = iso => { const d = new Date(iso); return d.toLocaleDateString('fr-FR', {day: '2-digit', month: 'short'}) + ' à ' + d.toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'}); };
      const sitCol = t => { const k = String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        return /livre/.test(k) ? '#16a34a' : /report/.test(k) ? '#10b981' : /annul|refus|retour/.test(k) ? '#dc2626' : /repond pas|injoignable/.test(k) ? '#f59e0b' : '#1e88e5'; };
      const pill = e => { const k = String(e.label || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        if(e.kind === 'state') return ['#eef0f3', '#334155'];
        if(/repond pas|injoignable/.test(k)) return ['#FFCC00', '#111'];
        if(/report/.test(k)) return ['#16a34a', '#fff'];
        if(/annul|refus|retour/.test(k)) return ['#dc2626', '#fff'];
        if(/livre/.test(k)) return ['#16a34a', '#fff'];
        return ['#1e88e5', '#fff']; };
      const sd = iso => new Date(iso + 'T00:00:00').toLocaleDateString('fr-FR', {day: 'numeric', month: 'short'});
      box.innerHTML = ev.length ? '<div class="zr-tl"><div class="zr-tl-h"><span>Date</span><span>Situation</span></div>' + ev.map((e, i) => { const c = pill(e);
          return `<div class="zr-ev"${i >= 10 ? ' data-more style="display:none"' : ''}><div class="zr-ev-d">${fmt(e.at)}</div><div class="zr-ev-b"><span class="zr-ev-l" style="background:${c[0]};color:${c[1]}">${esc(e.label || '—')}</span>${e.date ? `<span class="zr-ev-x">📅 ${sd(e.date)}</span>` : ''}${e.hub ? `<span class="zr-ev-x">📍 ${esc(e.hub.replace(/\s+[\u0600-\u06FF].*$/, ''))}</span>` : ''}${e.note ? `<span class="zr-ev-x">💬 ${esc(e.note)}</span>` : ''}</div></div>`; }).join('')
          + (ev.length > 10 ? `<button class="zr-tl-more" onclick="this.parentNode.querySelectorAll('[data-more]').forEach(x=>x.style.display='');this.remove()">Voir tout (${ev.length})</button>` : '') + '</div>'
        : '<div class="zr-sub">Pas encore d\'historique.</div>';
      box.dataset.open = '1'; btn.textContent = '📜 Masquer';
    }catch(e){ toast('Historique : ' + (e.message || e), true); btn.textContent = '📜 Historique'; }
    btn.disabled = false;
  }
  async function action(kind, o, btn){
    const z = o.zr || {};
    if(kind === 'copy'){
      try{ await navigator.clipboard.writeText(z.tracking); toast('N° de suivi copié'); }catch(e){ prompt('N° de suivi', z.tracking); }
      return;
    }
    if(kind === 'history') return showHistory(o, btn);
    const old = btn.textContent; btn.disabled = true; btn.textContent = '⏳';
    try{
      if(kind === 'send' || kind === 'retry'){
        if(kind === 'send'){
          o._force = true; prepare(o); delete o._force;
          if(!o.zr) throw new Error('non configuré');
          o.toConfirm = false;
          if(o.source === 'site' || o.source === 'shopify') o.inAt = new Date().toISOString();   // confirmée maintenant : au-dessus de la ligne ✂️
          await db.collection('orders').doc(o.id).set(Object.assign({zr: o.zr, zrDesc: o.zrDesc, customer: o.customer, toConfirm: false}, o.inAt ? {inAt: o.inAt} : {}), {merge: true});
        }
        const j = await call('/send', {id: o.id, force: true});
        if(j.zr && j.zr.tracking) toast('🚚 Envoyée à ZR Express — ' + j.zr.tracking);
        else if(j.zr && j.zr.error) toast('ZR Express : ' + j.zr.error, true);
      }else if(kind === 'track'){
        await call('/track', {id: o.id}); toast('État mis à jour');
      }else if(kind === 'label'){
        const j = await call('/label', {id: o.id});
        if(j.url) await printPdf(j.url, 'a6');
        else toast(j.error || 'Étiquette indisponible', true);
      }
    }catch(e){ toast('ZR Express : ' + (e.message || e), true); }
    btn.disabled = false; btn.textContent = old;
  }
  function onOrders(){
    const m = document.getElementById('orderDetailModal');
    if(!detailId || !m || !m.classList.contains('show')) return;
    const o = (typeof orders !== 'undefined' ? orders : []).find(x => x.id === detailId);
    if(o) detail(o);
  }

  /* ---------- Suppression d'une commande déjà chez ZR ---------- */
  async function beforeDelete(o){
    const z = o && o.zr;
    if(!z || !z.parcelId) return true;
    if(window.__zrBulkDelete){                       // suppression groupée : pas de question par commande
      if(z.stage !== 'delivered' && z.stage !== 'returned'){ try{ await call('/cancel', {id: o.id}); }catch(e){} }
      return true;
    }
    if(z.stage === 'delivered' || z.stage === 'returned') return confirm('Supprimer cette commande ? (le colis ZR est terminé)');
    const ans = confirm('Ce colis est déjà chez ZR Express (' + (z.tracking || '') + ').\n\nOK = supprimer la commande ET annuler le colis chez ZR\nAnnuler = ne rien supprimer');
    if(!ans) return false;
    try{ await call('/cancel', {id: o.id}); toast('Colis annulé chez ZR'); }
    catch(e){ return confirm('Impossible d\'annuler chez ZR (' + (e.message || e) + ').\nSupprimer quand même la commande ?'); }
    return true;
  }

  /* ---------- Réglages (admin) ---------- */
  function ensureUI(){
    if(document.getElementById('zrSyncModal')) return;
    const css = document.createElement('style');
    css.textContent = `
      .zr-badges{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 6px;}
      .zr-badges .zr-badge{margin:0;}
      .zr-badge{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;font-weight:800;padding:4px 10px;border-radius:999px;margin:0 0 6px;}
      .zr-box{background:var(--cream,#f7f2ef);border:1px solid var(--line,#ddd);border-radius:14px;padding:12px;margin:12px 0;}
      .zr-h{font-weight:800;font-size:14px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;}
      .zr-h .zr-badge{margin:0;}
      .zr-sub{font-size:12.5px;margin-top:6px;opacity:.85;}
      .zr-err{font-size:12.5px;margin-top:8px;color:#a4483f;font-weight:700;}
      .zr-hist:empty{display:none;} .zr-hist{margin-top:12px;}
      .zr-tl{border:1px solid var(--line);border-radius:12px;overflow-x:auto;overflow-y:hidden;-webkit-overflow-scrolling:touch;touch-action:pan-x pan-y;font-size:12.5px;}
      .zr-tl > div{width:max-content;min-width:100%;box-sizing:border-box;}
      .zr-tl .zr-ev-b{flex-wrap:nowrap;}
      .zr-tl .zr-ev-x{white-space:nowrap;}
      .zr-tl-h{display:grid;grid-template-columns:96px 1fr;gap:8px;padding:7px 10px;font-weight:800;font-size:12px;background:color-mix(in srgb,var(--line) 40%,transparent);}
      .zr-ev{display:grid;grid-template-columns:96px 1fr;gap:8px;align-items:center;padding:6px 10px;border-top:1px solid var(--line);}
      .zr-ev-d{font-size:11.5px;white-space:nowrap;}
      .zr-ev-b{display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;min-width:0;}
      .zr-ev-l{display:inline-block;font-size:11.5px;font-weight:700;border-radius:999px;padding:2px 9px;white-space:nowrap;}
      .zr-ev-x{font-size:11px;opacity:.85;}
      .zr-tl-more{display:block;width:100%;border:none;border-top:1px solid var(--line);background:transparent;color:inherit;font:inherit;font-size:12px;font-weight:700;padding:8px;cursor:pointer;}
      .zr-track{display:flex;align-items:center;gap:8px;margin-top:8px;font-size:13px;}
      .zr-track span{opacity:.7;}
      .zr-track b{direction:ltr;letter-spacing:.3px;background:#FFCC00;color:#111;font-family:monospace;font-weight:800;padding:3px 9px;border-radius:7px;}
      .zr-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;}
      .zr-btn{flex:1;min-width:120px;border:none;border-radius:10px;padding:10px;font-weight:800;font-size:13px;background:#1a1a1a;color:#ffd200;cursor:pointer;}
      .zr-btn.ghost{background:var(--card,#fff);color:inherit;border:1px solid var(--line,#ddd);}
      .zr-mini{border:1px solid var(--line,#ddd);background:var(--card,#fff);color:inherit;border-radius:8px;padding:4px 9px;font-size:12px;font-weight:700;cursor:pointer;}
      #zrSyncModal{position:fixed;inset:0;background:rgba(0,0,0,.45);display:none;align-items:flex-end;justify-content:center;z-index:9999;}
      #zrSyncModal.show{display:flex;}
      #zrSyncModal .zm-card{background:var(--card,#fff);color:var(--plum,#222);width:100%;max-width:520px;max-height:88vh;overflow:auto;border-radius:20px 20px 0 0;padding:18px 16px 22px;box-sizing:border-box;}
      #zrSyncModal h3{margin:0 0 6px;font-size:18px;}
      #zrSyncModal input{width:100%;box-sizing:border-box;padding:11px 12px;border:1px solid var(--line,#ddd);border-radius:10px;font-size:14px;margin-top:4px;background:var(--card,#fff);color:inherit;}
      #zrSyncModal label{font-size:12.5px;font-weight:700;display:block;margin-top:10px;}
      #zrSyncModal .zm-row{display:flex;gap:8px;margin-top:14px;}
      #zrSyncModal .zm-row button{flex:1;margin-top:0;}
      #zrSyncModal .zm-msg{font-size:13px;margin-top:10px;white-space:pre-wrap;}`;
    document.head.appendChild(css);
    const m = document.createElement('div');
    m.id = 'zrSyncModal';
    m.innerHTML = `<div class="zm-card">
      <h3><span class="zr-mark">ZR</span> ZR Express</h3>
      <div class="note">Les nouvelles commandes sont envoyées automatiquement à ZR Express. Les commandes reportées partent le jour prévu.</div>
      <label>Adresse du relais ZR (Cloudflare)</label>
      <input type="url" id="zm-url" placeholder="https://atelier-zr.xxxx.workers.dev">
      <div class="zm-row"><button class="btn-secondary" id="zm-test">Tester la connexion</button><button class="btn-primary" id="zm-save">Enregistrer</button></div>
      <div class="zm-msg" id="zm-msg"></div>
      <div class="zm-row"><button class="btn-secondary" id="zm-close">Fermer</button></div>
    </div>`;
    document.body.appendChild(m);
    m.addEventListener('click', e => { if(e.target === m) m.classList.remove('show'); });
    document.getElementById('zm-close').onclick = () => m.classList.remove('show');
    const msg = t => document.getElementById('zm-msg').textContent = t;
    document.getElementById('zm-test').onclick = async () => {
      const url = document.getElementById('zm-url').value.trim().replace(/\/+$/, '');
      if(!url){ msg('Collez d\'abord l\'adresse du relais.'); return; }
      msg('⏳ Test en cours…');
      try{
        const r = await fetch(url + '/test', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}'});
        const j = await r.json();
        msg(j.ok ? '✅ ' + j.message : '❌ ' + (j.error || 'Échec'));
      }catch(e){ msg('❌ Relais injoignable : ' + (e.message || e)); }
    };
    document.getElementById('zm-save').onclick = async () => {
      const url = document.getElementById('zm-url').value.trim().replace(/\/+$/, '');
      try{
        await db.collection('meta').doc('zr').set({url}, {merge: true});
        relay = url;
        msg(url ? '✅ Enregistré — les nouvelles commandes partiront chez ZR.' : 'Envoi automatique désactivé.');
        toast('Réglages ZR enregistrés');
      }catch(e){ msg('❌ ' + (e.message || e)); }
    };
  }
  function openModal(){
    ensureUI();
    document.getElementById('zm-url').value = relay;
    document.getElementById('zm-msg').textContent = relay ? 'Relais configuré ✅' : 'Pas encore configuré.';
    document.getElementById('zrSyncModal').classList.add('show');
  }
  function injectButton(){
    const actions = document.querySelector('#view-accueil .dash-actions');
    if(actions && !document.getElementById('dash-btn-zr')){
      const b = document.createElement('button');
      b.className = 'dash-action admin-only'; b.id = 'dash-btn-zr';
      b.innerHTML = '<span class="zr-mark">ZR</span> ZR Express';
      b.style.gridColumn = '1 / -1';
      b.onclick = openModal;
      actions.appendChild(b);
    }
    const b = document.getElementById('dash-btn-zr');
    if(b) b.style.display = isAdmin() ? '' : 'none';
  }

  ensureUI();
  const start = () => { loadCfg(); injectButton(); try{ listenCuts(); }catch(e){} };
  const origEnter = window.enterApp;
  if(typeof origEnter === 'function'){
    window.enterApp = function(){ const r = origEnter.apply(this, arguments); try{ start(); }catch(e){} return r; };
  }
  setTimeout(() => { try{ if(typeof db !== 'undefined' && db){ loadCfg(); listenCuts(); } if(typeof currentUser !== 'undefined' && currentUser) injectButton(); }catch(e){} }, 1500);

  /* ---------- Sélection des commandes + menu « Actions » (bordereaux A6 / A4, supprimer) ---------- */
  const selected = new Set();
  let shown = [];
  // moment où la commande est entrée dans la liste (site : à la confirmation) — sert aux lignes ✂️
  const inAt = o => window.orderInAt ? window.orderInAt(o) : (o.createdAt || '');
  const waits = o => !!(window.siteWaiting && window.siteWaiting(o));   // site, pas encore confirmée : autre onglet
  const onSite = () => { const h = document.getElementById('ordersHome'); return !!h && h.classList.contains('on-site'); };
  const printable = o => !!(o && o.zr && o.zr.tracking);
  const sel = () => shown.filter(o => selected.has(o.id));
  function selectBox(o){
    return `<label class="oc-check" onclick="event.stopPropagation()" title="Sélectionner"><input type="checkbox" ${selected.has(o.id) ? 'checked' : ''}
      onchange="zrToggle('${o.id}', this.checked)"></label>`;
  }
  window.zrToggle = (id, on) => { on ? selected.add(id) : selected.delete(id); updateBar(); };
  function updateBar(){
    const box = document.getElementById('zr-labels-box'); if(!box) return;
    const n = sel().length, all = shown.length && n === shown.length;
    const a = box.querySelector('#oc-all'); if(a){ a.checked = !!all; a.indeterminate = n > 0 && !all; }
    const btn = box.querySelector('.oc-actions-btn');
    if(btn){ btn.innerHTML = `⚡ Actions${n ? ` <span>${n}</span>` : ''}`; btn.disabled = !n; }
  }
  function labelsButton(list){
    const sum = document.getElementById('ordersSummary'); if(!sum) return;
    let box = document.getElementById('zr-labels-box');
    if(!box){ box = document.createElement('div'); box.id = 'zr-labels-box'; sum.insertAdjacentElement('afterend', box); }
    shown = list || [];
    const ids = new Set(shown.map(o => o.id));
    [...selected].forEach(id => { if(!ids.has(id)) selected.delete(id); });   // garde seulement les commandes visibles
    if(!shown.length){ box.innerHTML = ''; return; }
    box.innerHTML = `<div class="oc-bar">
        <label class="oc-all"><input type="checkbox" id="oc-all"> Tout</label>
        <button class="oc-cut-btn" type="button" title="Tracer une ligne : séparer les commandes déjà traitées des nouvelles">✂️ Ligne</button>
        <button class="oc-actions-btn" disabled>⚡ Actions</button>
      </div>`;
    box.querySelector('#oc-all').onchange = e => {
      shown.forEach(o => e.target.checked ? selected.add(o.id) : selected.delete(o.id));
      document.querySelectorAll('.oc-check input').forEach(c => c.checked = e.target.checked);
      updateBar();
    };
    box.querySelector('.oc-actions-btn').onclick = openActions;
    box.querySelector('.oc-cut-btn').onclick = addCut;
    updateBar();
    newCountInSummary();
  }
  // dans le cadre « N commandes au total » : combien sont arrivées depuis la dernière ligne ✂️
  function newCountInSummary(){
    const sum = document.getElementById('ordersSummary'); if(!sum) return;
    let el = sum.querySelector('.os-new');
    if(onSite() || !cuts.length || (!shown.length && !window.ocNewOnly)){ if(el) el.remove(); return; }
    const last = cuts[0].at;
    const fresh = shown.filter(o => inAt(o) > last);
    if(!el){ el = document.createElement('div'); el.className = 'os-new'; sum.appendChild(el); }
    el.style.cursor = 'pointer';
    el.onclick = () => {
      window.ocNewOnly = !window.ocNewOnly;
      selected.clear();
      if(typeof renderOrdersHistory === 'function') renderOrdersHistory();
    };
    if(window.ocNewOnly){
      el.innerHTML = `✅ Seulement les <b>${fresh.length}</b> nouvelle${fresh.length > 1 ? 's' : ''} après la ligne ✂️ <u>Tout afficher</u>`;
      el.style.outline = '2px solid #1e7b45'; el.style.background = '#dcf3e6'; el.style.color = '#16502f';
    } else {
      el.innerHTML = fresh.length
        ? `🆕 <b>${fresh.length}</b> nouvelle${fresh.length > 1 ? 's' : ''} depuis la ligne ✂️ <u>Afficher seulement</u>`
        : '✂️ Aucune nouvelle commande depuis la ligne';
      el.style.outline = ''; el.style.background = ''; el.style.color = '';
    }
    el.classList.toggle('zero', !fresh.length && !window.ocNewOnly);
  }
  window.ocNewCount = newCountInSummary;
  window.ocLastCutAt = () => cuts[0] ? cuts[0].at : '';
  /* ordre de la liste et des bordereaux : d'abord le lot ✂️ (selon l'enregistrement : une commande confirmée après
     la ligne reste toujours au-dessus), puis l'heure d'arrivée (Telegram si connue, sinon l'enregistrement) */
  const lotOf = o => cuts.reduce((n, c) => n + (inAt(o) > c.at ? 1 : 0), 0);
  const cameAt = o => Date.parse(o.tgAt || inAt(o) || 0) || 0;
  window.orderNewFirst = (a, b) => lotOf(b) - lotOf(a) || cameAt(b) - cameAt(a) || (b.tgMid || 0) - (a.tgMid || 0) || String(b.createdAt || '').localeCompare(String(a.createdAt || ''));

  /* ---------- Ligne de séparation (lots) ----------
     « ✂️ Ligne » trace un trait : tout ce qui est déjà enregistré passe sous la ligne
     (lot traité / envoyé), les nouvelles commandes s'affichent au-dessus.
     Partagé avec toute l'équipe (meta/orderCuts). Toucher une ligne propose de la retirer. */
  let cuts = [];
  function listenCuts(){
    if(typeof db === 'undefined' || !db || listenCuts.on) return;
    listenCuts.on = true;
    db.collection('meta').doc('orderCuts').onSnapshot(d => {
      cuts = ((d.exists && d.data().list) || []).filter(c => c && c.at).sort((a, b) => b.at.localeCompare(a.at));
      const v = document.getElementById('view-commandes');
      if(v && v.classList.contains('active') && typeof renderOrdersHistory === 'function') renderOrdersHistory();
      const h = document.getElementById('view-accueil');
      if(h && h.classList.contains('active') && typeof renderDashboard === 'function') try{ renderDashboard(); }catch(e){}
    }, () => {});
  }
  async function saveCuts(list){
    await db.collection('meta').doc('orderCuts').set({list: list.slice(0, 80), updatedAt: Date.now()});
  }
  // ✂️ Ligne : « Maintenant » (au-dessus de tout) ou « Choisir l'endroit » (entre deux commandes, si on a oublié)
  function addCut(){
    const all = (typeof orders !== 'undefined' ? orders : []);
    const last = cuts[0] ? cuts[0].at : '';
    const n = all.filter(o => !waits(o) && inAt(o) > last).length;
    let m = document.getElementById('ocCutModal');
    if(!m){ m = document.createElement('div'); m.id = 'ocCutModal'; document.body.appendChild(m);
      m.addEventListener('click', e => { if(e.target === m) m.classList.remove('show'); }); }
    m.innerHTML = `<div class="oa-card">
        <h3>✂️ Tracer une ligne</h3>
        <button class="oa-btn" id="cut-now">✂️ Maintenant <small>${n ? n + ' commande' + (n > 1 ? 's' : '') + ' passe' + (n > 1 ? 'nt' : '') + ' sous la ligne · ' : ''}les prochaines s'afficheront au-dessus</small></button>
        <button class="oa-btn" id="cut-pick">📍 Choisir l'endroit <small>vous avez oublié ? placez la ligne entre deux commandes</small></button>
        <button class="oa-cancel" id="cut-cancel">Annuler</button>
      </div>`;
    m.classList.add('show');
    m.querySelector('#cut-cancel').onclick = () => m.classList.remove('show');
    m.querySelector('#cut-now').onclick = () => { m.classList.remove('show'); cutNow(n); };
    m.querySelector('#cut-pick').onclick = () => {
      m.classList.remove('show');
      window.ocPickMode = true; window.ocNewOnly = false; selected.clear();
      if(typeof renderOrdersHistory === 'function') renderOrdersHistory();
      toast('📍 Touchez « ✂️ Ligne ici » entre deux commandes');
    };
  }
  async function cutNow(n){
    const me = (typeof currentUser !== 'undefined' && currentUser) ? currentUser.name : '';
    try{
      await saveCuts([{at: new Date().toISOString(), by: me, n}].concat(cuts));
      window.ocNewOnly = false;
      toast('✂️ Ligne tracée — les nouvelles commandes seront au-dessus');
    }catch(e){ toast('Échec — ligne non enregistrée', true); }
  }
  window.ocRemoveCut = async at => {
    const c = cuts.find(x => x.at === at); if(!c) return;
    const ok = typeof confirmDialog === 'function' ? await confirmDialog({title: 'Retirer cette ligne ?',
      text: 'Ligne du ' + new Date(at).toLocaleString('fr-FR', {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'}) + '. Les commandes ne changent pas.',
      ok: 'Retirer la ligne', cancel: 'Garder'}) : confirm('Retirer cette ligne ?');
    if(!ok) return;
    try{ await saveCuts(cuts.filter(x => x.at !== at)); toast('Ligne retirée'); }catch(e){ toast('Échec', true); }
  };
  window.ocPickMode = false;
  window.ocPickCancel = () => { window.ocPickMode = false; if(typeof renderOrdersHistory === 'function') renderOrdersHistory(); };
  // place une ligne entre deux commandes : « older » et tout ce qui est plus ancien passe dessous
  window.ocPickAt = async (olderAt) => {
    const at = new Date(Date.parse(olderAt) + 1).toISOString();
    const all = (typeof orders !== 'undefined' ? orders : []);
    const lower = cuts.find(c => c.at < at);
    const n = all.filter(o => !waits(o) && inAt(o) < at && (!lower || inAt(o) > lower.at)).length;
    const me = (typeof currentUser !== 'undefined' && currentUser) ? currentUser.name : '';
    window.ocPickMode = false;
    try{
      if(cuts.some(c => c.at === at)){ toast('Il y a déjà une ligne ici'); }
      else{ await saveCuts([{at, by: me, n}].concat(cuts).sort((a, b) => b.at.localeCompare(a.at))); toast('✂️ Ligne ajoutée à cet endroit'); }
    }catch(e){ toast('Échec — ligne non enregistrée', true); }
    if(typeof renderOrdersHistory === 'function') renderOrdersHistory();
  };
  // insère les lignes entre les cartes (liste triée de la plus récente à la plus ancienne)
  window.ocInsertCuts = (wrap, sorted) => {
    if(!wrap || !sorted || !sorted.length) return;
    const cards = [...wrap.children];
    if(cards.length !== sorted.length) return;
    if(window.ocPickMode){   // 📍 mode « choisir l'endroit » : un bouton entre chaque paire de commandes
      const top = document.createElement('div');
      top.className = 'oc-pick-top';
      top.innerHTML = '📍 Touchez <b>✂️ Ligne ici</b> entre la dernière commande déjà traitée et la première nouvelle (ici : ordre de confirmation). <button type="button" onclick="ocPickCancel()">Annuler</button>';
      wrap.insertBefore(top, cards[0]);
      for(let i = 0; i < sorted.length - 1; i++){
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'oc-pick';
        b.textContent = '✂️ Ligne ici';
        const olderAt = inAt(sorted[i + 1]);
        b.onclick = e => { e.stopPropagation(); window.ocPickAt(olderAt); };
        wrap.insertBefore(b, cards[i + 1]);
      }
    }
    if(!cuts.length) return;
    const fmt = iso => new Date(iso).toLocaleString('fr-FR', {weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'});
    const oldest = sorted.reduce((m, o) => inAt(o) < m ? inAt(o) : m, inAt(sorted[0]));
    cuts.forEach((c, k) => {
      if(c.at < oldest) return;                                // ligne plus ancienne que la liste affichée
      const i = sorted.findIndex(o => inAt(o) < c.at);
      const newer = cuts[k - 1] ? cuts[k - 1].at : '9999';
      const below = sorted.filter(o => inAt(o) < c.at && (!cuts[k + 1] || inAt(o) > cuts[k + 1].at)).length;
      const above = k === 0 ? sorted.filter(o => inAt(o) > c.at).length : 0;
      const el = document.createElement('div');
      el.className = 'oc-cut';
      el.onclick = () => window.ocRemoveCut(c.at);
      el.innerHTML = (k === 0 ? `<div class="oc-cut-new">${above ? `⬆️ ${above} nouvelle${above > 1 ? 's' : ''} commande${above > 1 ? 's' : ''} <button type="button" onclick="event.stopPropagation(); ocSelectNew()">Sélectionner</button>` : '⬆️ Les nouvelles commandes s\'afficheront ici'}</div>` : '')
        + `<div class="oc-cut-line"><span>✂️ ${fmt(c.at)}${c.by ? ' · ' + esc(c.by) : ''}${below ? ' · ' + below + ' cmd' : ''}</span></div>`;
      const ref = i === -1 ? null : cards[i];
      if(ref) wrap.insertBefore(el, ref); else wrap.appendChild(el);
    });
  };
  // sélection rapide : seulement les commandes au-dessus de la dernière ligne
  window.ocSelectNew = () => {
    const last = cuts[0] ? cuts[0].at : '';
    shown.forEach(o => inAt(o) > last ? selected.add(o.id) : selected.delete(o.id));
    document.querySelectorAll('.oc-check input').forEach(c => { const m = (c.getAttribute('onchange') || '').match(/zrToggle\('([^']+)'/); if(m) c.checked = selected.has(m[1]); });
    updateBar();
  };

  function openActions(){
    const list = sel(); if(!list.length) return;
    const pr = list.filter(printable).length;
    const isAdm = isAdmin();
    const me = (typeof currentUser !== 'undefined' && currentUser) ? currentUser.name : '';
    const deletable = list.filter(o => isAdm || o.createdBy === me);
    let m = document.getElementById('ocActionsModal');
    if(!m){ m = document.createElement('div'); m.id = 'ocActionsModal'; document.body.appendChild(m);
      m.addEventListener('click', e => { if(e.target === m) m.classList.remove('show'); }); }
    m.innerHTML = `<div class="oa-card">
        <h3>${list.length} commande${list.length > 1 ? 's' : ''} sélectionnée${list.length > 1 ? 's' : ''}</h3>
        <button class="oa-btn print" data-a="a6" ${relay && pr ? '' : 'disabled'}>🏷️ Bordereaux A6 — Thermique <small>${pr} avec n° ZR · vous choisissez l'ordre</small></button>
        <button class="oa-btn print2" data-a="a4" ${relay && pr ? '' : 'disabled'}>📄 Bordereaux A4 <small>4 par page</small></button>
        <button class="oa-btn del" data-a="del" ${deletable.length ? '' : 'disabled'}>🗑️ Supprimer (${deletable.length}) <small>le stock est remis · les colis ZR sont annulés</small></button>
        <button class="oa-cancel" id="oa-cancel">Fermer</button>
      </div>`;
    m.querySelector('#oa-cancel').onclick = () => m.classList.remove('show');
    m.querySelectorAll('.oa-btn').forEach(b => b.onclick = () => {
      const a = b.dataset.a;
      if(a === 'del') return bulkDelete(deletable, m);
      printLabels(a, b, list.filter(printable));
    });
    m.classList.add('show');
  }

  /* ↕️ ordre des bordereaux : flèches ↑ ↓ ou tri rapide, puis « Imprimer » (l'ordre du PDF = l'ordre de cette liste) */
  function orderSheet(list, format){
    return new Promise(res => {
      let cur = list.slice();
      let m = document.getElementById('ocOrderModal');
      if(!m){ m = document.createElement('div'); m.id = 'ocOrderModal'; document.body.appendChild(m); }
      const itemsOf = o => (o.items || []).map(i => (Number(i.qty) > 1 ? i.qty + '× ' : '') + i.name).join(', ');
      const done = v => { m.classList.remove('show'); res(v); };
      const sorts = {
        old: (a, b) => window.orderNewFirst(b, a),
        new: window.orderNewFirst,
        wil: (a, b) => String((a.customer || {}).wilaya || '').localeCompare(String((b.customer || {}).wilaya || ''), 'fr') || sorts.old(a, b),
        art: (a, b) => itemsOf(a).localeCompare(itemsOf(b), 'ar') || sorts.old(a, b)
      };
      const draw = () => {
        m.innerHTML = `<div class="oo-card">
          <h3>↕️ Ordre des bordereaux ${format === 'a4' ? 'A4' : 'A6'}</h3>
          <div class="oo-sorts"><button data-s="old">🕐 Plus anciennes</button><button data-s="new">🆕 Plus récentes</button><button data-s="wil">📍 Par wilaya</button><button data-s="art">👗 Par article</button></div>
          <div class="oo-list">${cur.map((o, i) => { const c = o.customer || {}; return `<div class="oo-row"><span class="oo-n">${i + 1}</span>
            <div class="oo-m"><b>${esc(c.name || 'Cliente')}</b><small>${esc(c.wilaya || '')}${c.commune ? ' / ' + esc(c.commune) : ''} · ${esc(itemsOf(o))}</small></div>
            <button class="oo-up" data-i="${i}" ${i ? '' : 'disabled'}>▲</button><button class="oo-dn" data-i="${i}" ${i < cur.length - 1 ? '' : 'disabled'}>▼</button></div>`; }).join('')}</div>
          <button class="oo-go">🖨️ Imprimer dans cet ordre (${cur.length})</button>
          <button class="oo-x">Annuler</button></div>`;
        m.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { cur.sort(sorts[b.dataset.s]); draw(); });
        m.querySelectorAll('.oo-up').forEach(b => b.onclick = () => { const i = +b.dataset.i; [cur[i - 1], cur[i]] = [cur[i], cur[i - 1]]; draw(); });
        m.querySelectorAll('.oo-dn').forEach(b => b.onclick = () => { const i = +b.dataset.i; [cur[i + 1], cur[i]] = [cur[i], cur[i + 1]]; draw(); });
        m.querySelector('.oo-go').onclick = () => done(cur);
        m.querySelector('.oo-x').onclick = () => done(null);
      };
      m.onclick = e => { if(e.target === m) done(null); };
      draw(); m.classList.add('show');
    });
  }

  async function printLabels(format, btn, list){
    // dans l'ordre d'arrivée des commandes (la plus ancienne d'abord)
    list = list.slice().sort((a, b) => window.orderNewFirst(b, a)).slice(0, 250);
    if(!list.length) return;
    if(list.length > 1){ list = await orderSheet(list, format); if(!list) return; }   // ↕️ choisir l'ordre des bordereaux
    const old = btn.innerHTML; btn.disabled = true; btn.textContent = '⏳ Préparation du PDF…';
    try{
      const j = await call('/labels', {ids: list.map(o => o.id), format});
      if(!j.ok || !j.url) throw new Error(j.error || 'PDF indisponible');
      document.getElementById('ocActionsModal').classList.remove('show');
      await printPdf(j.urls && j.urls.length ? j.urls : j.url, format);
      toast('🖨️ ' + j.count + ' bordereau(x) ' + (format === 'a4' ? 'A4' : 'A6') + (j.failed && j.failed.length ? ' — ' + j.failed.length + ' en échec' : ''));
    }catch(e){ toast('ZR Express : ' + (e.message || e), true); }
    btn.innerHTML = old; btn.disabled = false;
  }

  /* ---------- Impression directe : le PDF de ZR est dessiné dans l'app, puis
     la fenêtre d'impression du téléphone s'ouvre (choix de la machine). ---------- */
  let pdfjsP = null;
  function pdfjs(){
    const B = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/legacy/build/';
    if(!pdfjsP) pdfjsP = import(B + 'pdf.min.mjs').then(lib => {
      lib.GlobalWorkerOptions.workerSrc = B + 'pdf.worker.min.mjs';
      return lib;
    }).catch(e => { pdfjsP = null; throw new Error('Lecteur PDF non chargé (connexion ?)'); });
    return pdfjsP;
  }

  function printModal(){
    let m = document.getElementById('labelPrintModal');
    if(m) return m;
    m = document.createElement('div');
    m.id = 'labelPrintModal';
    m.innerHTML = `<div class="lp-bar">
        <button id="lp-close" type="button">← Retour</button>
        <span class="lp-info"></span>
        <button id="lp-share" type="button">📤 Partager</button>
        <button id="lp-print" type="button">🖨️</button>
      </div>
      <div class="lp-pages"></div>
      <style id="lp-page-style"></style>`;
    document.body.appendChild(m);
    m.querySelector('#lp-close').onclick = () => m.classList.remove('show');
    m.querySelector('#lp-print').onclick = () => window.print();
    // envoie le PDF original de ZR (taille exacte de l'étiquette) à l'appli de la machine thermique
    m.querySelector('#lp-share').onclick = async () => {
      const f = m._pdf;
      if(!f) return;
      try{
        if(navigator.canShare && navigator.canShare({files: [f]})){ await navigator.share({files: [f], title: f.name}); return; }
      }catch(e){ if(e && e.name === 'AbortError') return; }
      const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name;
      document.body.appendChild(a); a.click(); a.remove();
      if(typeof toast === 'function') toast('📄 PDF téléchargé — ouvrez-le avec l\'appli de la machine');
    };
    return m;
  }

  async function printPdf(url, format){
    if(!relay) await loadCfg();
    const m = printModal();
    const pages = m.querySelector('.lp-pages'), info = m.querySelector('.lp-info');
    pages.innerHTML = '<div class="lp-wait">⏳ Préparation des bordereaux…</div>';
    info.textContent = '';
    m.querySelector('#lp-print').disabled = true;
    m.querySelector('#lp-share').disabled = true;
    m._pdf = null;
    m.dataset.url = url;
    m.classList.add('show');
    try{
      const urls = Array.isArray(url) ? url : [url];
      const getPdf = u => fetch(relay + '/pdf?u=' + encodeURIComponent(u)).then(async r => {
        if(!r.ok){ let j = {}; try{ j = await r.json(); }catch(e){} throw new Error(j.error || ('Erreur ' + r.status)); }
        return r.arrayBuffer();
      });
      const bufs = new Array(urls.length);
      for(let k = 0; k < urls.length; k += 6){   // 6 à la fois, l'ordre est gardé
        await Promise.all(urls.slice(k, k + 6).map((u, j) => getPdf(u).then(b => { bufs[k + j] = b; })));
        if(urls.length > 1) pages.innerHTML = `<div class="lp-wait">⏳ Bordereaux ${Math.min(urls.length, k + 6)} / ${urls.length}…</div>`;
      }
      const lib = await pdfjs();
      const buf = bufs.length === 1 ? bufs[0] : await mergePdfs(bufs);
      const stamp = new Date().toISOString().slice(0, 16).replace(/[-T:]/g, '');
      m._pdf = new File([buf.slice(0)], 'bordereaux-' + (format === 'a4' ? 'A4' : 'A6') + '-' + stamp + '.pdf', {type: 'application/pdf'});
      m.querySelector('#lp-share').disabled = false;
      const doc = await lib.getDocument({data: buf}).promise;
      pages.innerHTML = '';
      let wmm = 0, hmm = 0;
      for(let i = 1; i <= doc.numPages; i++){
        const pg = await doc.getPage(i);
        const v1 = pg.getViewport({scale: 1});
        if(i === 1){ wmm = v1.width * 25.4 / 72; hmm = v1.height * 25.4 / 72; }
        const scale = (format === 'a4' ? 2.2 : 3.2);            // ~200–230 dpi : net sur thermique
        const vp = pg.getViewport({scale});
        const c = document.createElement('canvas');
        c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
        const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        await pg.render({canvasContext: ctx, canvas: c, viewport: vp}).promise;
        const img = new Image(); img.src = c.toDataURL('image/png'); img.className = 'lp-page';
        pages.appendChild(img);
      }
      m.querySelector('#lp-page-style').textContent =
        // pas de taille imposée : l'étiquette remplit la feuille choisie dans la fenêtre d'impression (A6, 4x6, A4…)
        `@page{margin:0;}
         @media print{#labelPrintModal .lp-page{width:100vw;height:100vh;object-fit:contain;}}`;   // remplit la feuille choisie (A6, 4x6…)
      info.textContent = doc.numPages + ' page' + (doc.numPages > 1 ? 's' : '') + ' · ' + (format === 'a4' ? 'A4' : 'A6');
      m.querySelector('#lp-print').disabled = false;
    }catch(e){
      pages.innerHTML = `<div class="lp-wait">⚠️ ${e.message || e}<br><br><a href="${url}" target="_blank" rel="noopener">Ouvrir le PDF</a></div>`;
    }
  }
  window.zrPrintPdf = printPdf;

  // plusieurs PDF d'étiquettes → un seul, dans l'ordre
  let pdfLibP = null;
  function pdfLib(){
    if(window.PDFLib) return Promise.resolve(window.PDFLib);
    if(!pdfLibP) pdfLibP = new Promise((res, rej) => {
      const sc = document.createElement('script');
      sc.src = 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js';
      sc.onload = () => res(window.PDFLib);
      sc.onerror = () => { pdfLibP = null; rej(new Error('Outil PDF non chargé (connexion ?)')); };
      document.head.appendChild(sc);
    });
    return pdfLibP;
  }
  async function mergePdfs(bufs){
    const {PDFDocument} = await pdfLib();
    const out = await PDFDocument.create();
    for(const b of bufs){
      const src = await PDFDocument.load(b);
      const pgs = await out.copyPages(src, src.getPageIndices());
      pgs.forEach(p => out.addPage(p));
    }
    return (await out.save()).buffer;
  }

  async function bulkDelete(list, m){
    const atZr = list.filter(o => o.zr && o.zr.parcelId && o.zr.stage !== 'delivered' && o.zr.stage !== 'returned').length;
    const ok = typeof confirmDialog === 'function'
      ? await confirmDialog({title: 'Supprimer ' + list.length + ' commande' + (list.length > 1 ? 's' : '') + ' ?',
          text: 'Le stock des articles sera remis.' + (atZr ? ' ' + atZr + ' colis seront aussi annulés chez ZR Express.' : '') + ' Cette action est définitive.',
          ok: 'Oui, supprimer', cancel: 'Non, garder'})
      : confirm('Supprimer ' + list.length + ' commande(s) ?');
    if(!ok) return;
    m.classList.remove('show');
    window.__zrBulkDelete = true;
    let n = 0;
    try{
      for(const o of list){
        try{ await deleteOrder(o.id); selected.delete(o.id); n++; }catch(e){}
      }
    }finally{ window.__zrBulkDelete = false; }
    toast('🗑️ ' + n + ' commande(s) supprimée(s)');
    if(typeof renderOrdersHistory === 'function') renderOrdersHistory();
  }
  window.zrSelectBox = selectBox;
  const cssP = document.createElement('style');
  cssP.textContent = `
    .zr-mark{display:inline-flex;align-items:center;justify-content:center;background:#FFCC00;color:#111;font-family:'Arial Black',Arial,sans-serif;font-weight:900;font-size:.8em;letter-spacing:.5px;line-height:1;padding:.32em .45em;border-radius:.4em;vertical-align:middle;margin-right:.25em;box-shadow:0 1px 3px rgba(0,0,0,.15);}
    .oc-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:12px 2px 4px;}
    .oc-cut-btn{margin-left:auto;border:0;background:var(--card,#fff);color:var(--plum,#3a2632);border-radius:14px;padding:10px 14px;font:inherit;font-size:14px;font-weight:800;cursor:pointer;box-shadow:0 4px 14px -8px rgba(58,38,50,.5);}
    .oc-cut-btn + .oc-actions-btn{margin-left:0;}
    .oc-cut{margin:16px 0;cursor:pointer;}
    #ordersSummary .os-new{margin:10px auto 0;display:table;padding:7px 14px;border-radius:999px;background:#e3f4ea;color:#1f8a4c;font-size:14px;font-weight:700;}
    #ordersSummary .os-new b{font-size:16px;}
    #ordersSummary .os-new.zero{background:rgba(255,255,255,.55);color:var(--mauve-dark,#6b4a5e);font-weight:600;}
    .oc-cut-line{display:flex;align-items:center;gap:10px;font-size:12px;font-weight:700;color:var(--mauve-dark,#6b4a5e);}
    .oc-cut-line::before,.oc-cut-line::after{content:'';flex:1;border-top:2px dashed var(--mauve,#b48aa3);}
    .oc-cut-line span{white-space:nowrap;padding:5px 10px;border-radius:999px;background:var(--card,#fff);border:1px solid var(--line,#e5d6d0);}
    .oc-cut-new{display:flex;align-items:center;justify-content:center;gap:10px;font-size:12.5px;font-weight:700;color:#1f8a4c;margin-bottom:8px;}
    .oc-cut-new button{border:none;background:#e3f4ea;color:#1f8a4c;border-radius:999px;padding:6px 12px;font:inherit;font-size:12px;font-weight:800;cursor:pointer;}
    .oc-all{display:flex;align-items:center;gap:8px;font-weight:700;font-size:14px;}
    .oc-all input,.oc-check input{width:22px;height:22px;accent-color:var(--plum,#3a2632);margin:0;}
    .oc-check{display:flex;align-items:center;padding:2px;flex-shrink:0;}
    #labelPrintModal{position:fixed;inset:0;z-index:10060;background:#e9e4e1;display:none;flex-direction:column;}
    #labelPrintModal.show{display:flex;}
    #labelPrintModal .lp-bar{display:flex;align-items:center;gap:10px;padding:12px;background:var(--plum,#3a2632);color:#fff;}
    #labelPrintModal .lp-bar button{border:none;border-radius:12px;padding:12px 16px;font:inherit;font-size:15px;font-weight:800;cursor:pointer;}
    #lp-close{background:rgba(255,255,255,.15);color:#fff;}
    #lp-share{background:#2e9e5b;color:#fff;margin-inline-start:auto;font-size:16px !important;}
    #lp-print{background:rgba(255,255,255,.15);color:#fff;font-size:18px !important;padding:10px 14px !important;}
    #lp-print:disabled,#lp-share:disabled{opacity:.5;}
    #labelPrintModal .lp-info{font-size:13px;opacity:.85;}
    #labelPrintModal .lp-pages{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;align-items:center;gap:14px;}
    #labelPrintModal .lp-page{width:100%;max-width:480px;background:#fff;box-shadow:0 2px 10px rgba(0,0,0,.15);}
    #labelPrintModal .lp-wait{padding:40px 20px;text-align:center;font-size:16px;}
    @media print{
      body > *:not(#labelPrintModal){display:none !important;}
      html,body{background:#fff !important;margin:0 !important;padding:0 !important;}
      #labelPrintModal{position:static !important;display:block !important;background:#fff !important;}
      #labelPrintModal .lp-bar{display:none !important;}
      #labelPrintModal .lp-pages{display:block !important;padding:0 !important;overflow:visible !important;}
      #labelPrintModal .lp-page{display:block;max-width:none;box-shadow:none;margin:0;page-break-after:always;break-after:page;}
      #labelPrintModal .lp-page:last-child{page-break-after:auto;break-after:auto;}
    }
    .oc-actions-btn{border:none;border-radius:14px;padding:11px 18px;font:inherit;font-size:15px;font-weight:800;background:linear-gradient(135deg,#7b2ff7,#f107a3);color:#fff;cursor:pointer;box-shadow:0 8px 18px -8px rgba(241,7,163,.6);}
    .oc-actions-btn:disabled{opacity:.4;}
    .oc-actions-btn span{background:#fff;color:var(--plum,#3a2632);border-radius:999px;padding:1px 8px;margin-left:4px;font-size:13px;}
    #ocActionsModal{position:fixed;inset:0;z-index:10040;background:rgba(0,0,0,.45);display:none;align-items:flex-end;justify-content:center;}
    #ocActionsModal.show{display:flex;}
    #ocActionsModal .oa-card{background:var(--card,#fff);color:var(--plum,#222);width:100%;max-width:520px;border-radius:20px 20px 0 0;padding:20px 16px 24px;box-sizing:border-box;}
    #ocActionsModal h3{margin:0 0 10px;font-size:18px;}
    #ocActionsModal button{width:100%;border-radius:14px;padding:14px;font:inherit;font-size:15.5px;font-weight:800;cursor:pointer;margin-top:9px;text-align:left;display:flex;flex-direction:column;gap:2px;}
    #ocActionsModal button small{font-size:12px;font-weight:600;opacity:.8;}
    #ocActionsModal button:disabled{opacity:.4;}
    #ocActionsModal .print{border:none;background:#1a1a1a;color:#ffd200;}
    #ocActionsModal .print2{border:1.5px solid #1a1a1a;background:transparent;color:inherit;}
    #ocActionsModal .del{border:none;background:#fde8e6;color:#c0392b;}
    #ocActionsModal .oa-cancel{border:1px solid var(--line,#ddd);background:var(--card,#fff);color:inherit;align-items:center;}
    #ocOrderModal{position:fixed;inset:0;z-index:10045;background:rgba(0,0,0,.5);display:none;align-items:flex-end;justify-content:center;}
    #ocOrderModal.show{display:flex;}
    #ocOrderModal .oo-card{background:var(--card,#fff);color:var(--plum,#222);width:100%;max-width:520px;max-height:90vh;display:flex;flex-direction:column;border-radius:20px 20px 0 0;padding:16px 14px 20px;box-sizing:border-box;}
    #ocOrderModal h3{margin:0 0 8px;font-size:17px;}
    .oo-sorts{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;} .oo-sorts button{border:1px solid var(--line,#ddd);background:var(--cream,#faf6f3);color:inherit;border-radius:999px;padding:6px 10px;font:inherit;font-size:12.5px;font-weight:700;}
    .oo-list{overflow:auto;flex:1;min-height:80px;border-top:1px solid var(--line,#ddd);}
    .oo-row{display:flex;align-items:center;gap:8px;padding:8px 2px;border-bottom:1px solid var(--line,#eee);}
    .oo-n{width:26px;height:26px;border-radius:50%;background:#FFCC00;color:#111;font-weight:900;font-size:13px;display:flex;align-items:center;justify-content:center;flex-shrink:0;}
    .oo-m{flex:1;min-width:0;} .oo-m b{display:block;font-size:14px;} .oo-m small{display:block;font-size:11.5px;opacity:.75;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
    .oo-up,.oo-dn{width:38px;height:38px;border-radius:10px;border:1px solid var(--line,#ddd);background:var(--cream,#faf6f3);color:inherit;font-size:14px;flex-shrink:0;} .oo-up:disabled,.oo-dn:disabled{opacity:.3;}
    .oo-go{margin-top:10px;width:100%;border:none;border-radius:14px;padding:14px;font:inherit;font-weight:800;font-size:15.5px;background:#1a1a1a;color:#ffd200;}
    .oo-x{margin-top:8px;width:100%;border:1px solid var(--line,#ddd);background:transparent;color:inherit;border-radius:14px;padding:12px;font:inherit;font-weight:700;}
    #ocCutModal{position:fixed;inset:0;z-index:10040;background:rgba(0,0,0,.45);display:none;align-items:flex-end;justify-content:center;}
    #ocCutModal.show{display:flex;}
    #ocCutModal .oa-card{background:var(--card,#fff);color:var(--plum,#222);width:100%;max-width:520px;border-radius:20px 20px 0 0;padding:20px 16px 24px;box-sizing:border-box;}
    #ocCutModal h3{margin:0 0 10px;font-size:18px;}
    #ocCutModal button{width:100%;border-radius:14px;padding:14px;font:inherit;font-size:15.5px;font-weight:800;cursor:pointer;margin-top:9px;text-align:left;display:flex;flex-direction:column;gap:2px;border:1.5px solid var(--plum,#3a2632);background:var(--card,#fff);color:inherit;}
    #ocCutModal button small{font-size:12px;font-weight:600;opacity:.8;}
    #ocCutModal #cut-now{background:var(--plum,#3a2632);color:var(--cream,#fff);}
    #ocCutModal .oa-cancel{border:1px solid var(--line,#ddd);align-items:center;}
    .oc-pick-top{position:sticky;top:60px;z-index:5;background:#fff4e0;border:1.5px solid #f59e0b;color:#5a3a00;border-radius:12px;padding:10px 12px;margin-bottom:10px;font-size:13.5px;line-height:1.45;box-shadow:0 4px 12px rgba(0,0,0,.12);}
    .oc-pick-top button{margin-left:6px;border:1px solid #f59e0b;background:#fff;color:#5a3a00;border-radius:8px;padding:4px 10px;font:inherit;font-weight:700;}
    .oc-pick{display:block;width:100%;margin:-4px 0 6px;border:2px dashed #f59e0b;background:#fff7e6;color:#9a5b00;border-radius:12px;padding:10px;font:inherit;font-weight:800;font-size:14px;cursor:pointer;}
    .zr-print-bar{display:flex;align-items:center;gap:8px;margin:10px 0 4px;}
    .zr-print-bar .zr-all{display:flex;align-items:center;gap:6px;font-weight:800;font-size:14px;padding:0 4px;white-space:nowrap;}
    .zr-print-bar input,.zr-check input{width:20px;height:20px;accent-color:#1a1a1a;}
    .zr-print-btn{flex:1;border:none;border-radius:14px;padding:14px 10px;font:inherit;font-size:15px;font-weight:800;background:#1a1a1a;color:#ffd200;cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,.18);}
    .zr-print-btn:disabled,.zr-a4:disabled{opacity:.45;}
    .zr-a4{border:1.5px solid #1a1a1a;background:transparent;color:inherit;border-radius:12px;padding:12px 10px;font:inherit;font-weight:800;cursor:pointer;}
    .zr-check{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:700;margin:0 8px 6px 0;padding:4px 10px 4px 6px;border-radius:999px;background:#fff7d1;color:#1a1a1a;vertical-align:middle;}
    #zrPrintModal{position:fixed;inset:0;z-index:10040;background:rgba(0,0,0,.45);display:none;align-items:flex-end;justify-content:center;}
    #zrPrintModal.show{display:flex;}
    #zrPrintModal .zp-card{background:var(--card,#fff);color:var(--plum,#222);width:100%;max-width:520px;border-radius:20px 20px 0 0;padding:20px 16px 24px;box-sizing:border-box;}
    #zrPrintModal h3{margin:0 0 4px;font-size:18px;}
    #zrPrintModal .zp-sub{margin:0 0 14px;font-size:13.5px;opacity:.75;}
    #zrPrintModal button{width:100%;border-radius:14px;padding:14px;font:inherit;font-size:15px;font-weight:800;cursor:pointer;margin-top:8px;}
    #zrPrintModal .zp-btn{border:none;background:#1a1a1a;color:#ffd200;}
    #zrPrintModal .zp-cancel{border:1px solid var(--line,#ddd);background:var(--card,#fff);color:inherit;}`;
  document.head.appendChild(cssP);
  window.zrLabelsButton = labelsButton;

  /* ---------- Commande modifiée alors que le colis est déjà chez ZR ---------- */
  async function updateParcel(o){
    if(!relay || !o || !o.zr || !o.zr.parcelId) return;
    if(o.customer && o.customer.deliveryType === 'main'){ toast('🤝 En main propre : pensez à annuler le colis chez ZR (' + (o.zr.tracking || '') + ')', true); return; }
    if(o.zr.stage && o.zr.stage !== 'created'){ toast('⚠️ Colis déjà en route chez ZR : modification NON envoyée à ZR (contactez ZR)', true); return; }
    toast('🔄 Mise à jour du colis chez ZR Express…');
    try{
      const j = await call('/update', {id: o.id});
      if(j.ok && j.zr){
        o.zr = j.zr;
        toast('✅ Colis ZR mis à jour' + (j.zr.tracking ? ' — nouveau n° ' + j.zr.tracking + ' : réimprimez l\'étiquette' : ''));
      } else toast('ZR Express : ' + (j.error || 'modification impossible'), true);
    }catch(e){ toast('ZR Express : ' + (e.message || e), true); }
    try{ if(typeof renderOrdersHistory === 'function') renderOrdersHistory(); }catch(e){}
  }
  window.zrUpdateParcel = updateParcel;
  window.zrCall = call;
  window.zrReady = () => !!relay;

  window.zrFind = async q => call('/find', {...q, auth: await firebase.auth().currentUser.getIdToken()});
  window.zrPrepareOrder = prepare;
  window.zrAfterSave = afterSave;
  window.zrBadge = badge;
  window.zrDetail = detail;
  window.zrOnOrders = onOrders;
  window.zrBeforeDelete = beforeDelete;
  window.openZrSettings = openModal;
})();
