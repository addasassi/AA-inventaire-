/* =====================================================================
   Page « Suivi ZR » : état de chaque colis, comme le tableau de bord ZR
   Domicile / Stop desk → Livrées aujourd'hui, Ne répond pas 1/2/3,
   annulées, reportées… + colis en route. Touchez une ligne → les commandes.
   Dépend de : orders, showOrderDetail, toast (index.html), window.zrCall (zr-sync.js)
   ===================================================================== */
(function(){
  const DAY = 86400000;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = n => Math.round(Number(n) || 0).toLocaleString('fr-FR').replace(/[  ]/g, ' ') + ' DA';
  const norm = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const dayKey = d => { const x = new Date(d); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
  const all = () => (typeof orders !== 'undefined' && Array.isArray(orders)) ? orders : [];
  const isUuid = s => /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(String(s || ''));
  const sitOf = o => { const s = (o.zr && o.zr.situation) || ''; return isUuid(s) ? '' : s; };
  const final = o => { const st = o.zr && o.zr.stage; return st === 'delivered' || st === 'returned'; };
  const nrpN = o => { const m = norm(sitOf(o)).match(/r[e]?pond\w*\s+pas\D*(\d)/); return m ? Number(m[1]) : (/repond pas|sans reponse|injoignable/.test(norm(sitOf(o))) ? 1 : 0); };
  const today = () => dayKey(Date.now());
  const fmtDay = k => { try{ return new Date(k + 'T00:00:00').toLocaleDateString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long'}); }catch(e){ return k; } };

  // lignes du tableau : [clé, couleur, libellé, test]
  const ROWS = [
    ['liv',  '#22c55e', "Livrées aujourd'hui", o => o.zr.stage === 'delivered' && o.zr.finalAt && dayKey(o.zr.finalAt) === today()],
    ['appel', '#1e88e5', 'Appel téléphonique', o => !final(o) && /appel tel/.test(norm(sitOf(o)))],
    ['nrp1', '#eab308', 'Ne répond pas 1', o => !final(o) && nrpN(o) === 1],
    ['nrp2', '#f97316', 'Ne répond pas 2', o => !final(o) && nrpN(o) === 2],
    ['nrp3', '#c2410c', 'Ne répond pas 3', o => !final(o) && nrpN(o) >= 3],
    ['ann',  '#ef4444', 'Commande annulée', o => !final(o) && /annul|refus/.test(norm(sitOf(o)))],
    ['rep',  '#10b981', 'Commande reportée', o => !final(o) && /report/.test(norm(sitOf(o)))],
    ['rdv',  '#0f766e', 'Rendez-vous client', o => !final(o) && /rendez/.test(norm(sitOf(o)))],
    ['chsd', '#16a34a', 'Changement Stop desk', o => !final(o) && /changement/.test(norm(sitOf(o))) && /stop ?desk|bureau/.test(norm(sitOf(o)))],
    ['comm', '#d97706', 'Commune erronée', o => !final(o) && /commune/.test(norm(sitOf(o))) && /erron|faux|fausse|incorrect/.test(norm(sitOf(o)))],
  ];
  // Stop desk : sans « Rendez-vous » ni « Commune erronée », avec « En attente du client »
  const ROWS_SD = ROWS.filter(r => r[0] !== 'rdv' && r[0] !== 'comm');
  ROWS_SD.splice(ROWS_SD.findIndex(r => r[0] === 'nrp1'), 0, ['att', '#8b5cf6', 'En attente du client', o => !final(o) && /attente/.test(norm(sitOf(o)))]);
  // texte affiché sur le colis : la situation ZR si elle existe, sinon l'état
  const shownOf = o => norm(sitOf(o) || (o.zr && o.zr.state) || '');
  const isCfb = o => { const t = shownOf(o); return /confirm/.test(t) && /bureau/.test(t); };
  const FLOW = [
    ['new',  '#94a3b8', 'Créées — pas encore expédiées', o => !final(o) && (o.zr.stage || 'created') === 'created'],
    ['way',  '#60a5fa', 'Vers la wilaya', o => !final(o) && o.zr.stage === 'in_transit' && /dispatch/.test(shownOf(o)) && /autre wilaya/.test(shownOf(o))],
    ['cfb',  '#7c3aed', 'Confirmé au bureau', o => !final(o) && isCfb(o)],
    ['hub',  '#0ea5e9', 'Au bureau / agence', o => !final(o) && o.zr.stage === 'at_hub' && !isCfb(o)],
    ['ret',  '#dc2626', "Retournées aujourd'hui", o => o.zr.stage === 'returned' && o.zr.finalAt && dayKey(o.zr.finalAt) === today()],
    ['retp', '#b91c1c', 'Retours à récupérer', o => o.zr.stage === 'returned' && !(o.returnInfo && o.returnInfo.at)],
  ];

  let open = '';   // ligne ouverte (type|clé)
  // 🗑️ colis supprimé chez ZR Express : on le retire du suivi (la commande reste dans l'historique)
  window.zsDeleted = async id => {
    const o = all().find(x => x.id === id); if(!o || !o.zr) return;
    if(!confirm('Ce colis a été supprimé chez ZR Express ?\n' + ((o.customer && o.customer.name) || '') + ' — il ne sera plus suivi ni compté « en cours ».')) return;
    const nowIso = new Date().toISOString();
    o.zr = Object.assign({}, o.zr, {stage: 'cancelled', state: 'Supprimé chez ZR', status: 'cancelled', active: false, cancelledAt: nowIso, updatedAt: nowIso});
    const ok = typeof saveOrderDoc === 'function' ? await saveOrderDoc(o) : false;
    if(typeof toast === 'function') toast(ok ? '🗑️ Retiré du suivi ZR' : 'Échec — réessayez', !ok);
    try{ if(typeof window.zsRender === 'function') window.zsRender(); }catch(e){}
    try{ document.querySelectorAll('.zs-o').forEach(el => { if(el.getAttribute('onclick') === "zsOpen('" + id + "')") el.remove(); }); }catch(e){}
  };
  function parcels(){ return all().filter(o => o.zr && o.zr.parcelId && o.zr.stage !== 'cancelled'); }

  function card(o, col){
    const c = o.customer || {}, z = o.zr || {};
    const sit = sitOf(o);
    const since = Math.floor((Date.now() - Date.parse(z.situationAt || z.stateAt || z.sentAt || o.createdAt)) / DAY);
    const when = final(o) && z.finalAt ? (dayKey(z.finalAt) === today() ? "aujourd'hui à " + new Date(z.finalAt).toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'}) : 'le ' + new Date(z.finalAt).toLocaleDateString('fr-FR'))
      : (since > 0 ? 'depuis ' + since + ' j' : "aujourd'hui");
    return `<div class="zs-o" style="--c:${col}" onclick="zsOpen('${esc(o.id)}')">
      <div class="zs-o-m"><div class="zs-o-n">${esc(c.name || 'Cliente')}</div>
        <div class="zs-o-w">📍 ${esc(c.wilaya || '')}${c.commune ? ' — ' + esc(c.commune) : ''}</div>
        <div class="zs-o-s"><span class="zs-pill">${esc(sit || z.state || '—')}</span>${z.situationNote ? `<span class="zs-why">${esc(String(z.situationNote).replace(/\.$/, ''))}</span>` : ''}<span class="zs-when">${when}</span></div>
        ${/report/.test(norm(sit)) ? `<div class="zs-rep">📅 ${z.reportDate ? 'Reportée au <b>' + fmtDay(z.reportDate) + '</b>' : 'Date du report pas indiquée par ZR'}${(z.reportedAt || z.situationAt) ? ' · reportée le ' + fmtDay(dayKey(z.reportedAt || z.situationAt)) : ''}</div>` : ''}

        ${z.tracking ? `<div class="zs-o-t">${esc(z.tracking)}</div>` : ''}</div>
      <div class="zs-o-r"><div class="zs-o-p">${money(o.total)}</div>${c.phone ? `<a href="tel:${esc(c.phone)}" onclick="event.stopPropagation()" aria-label="Appeler">📞</a>` : ''}
        ${!final(o) && (z.stage || 'created') === 'created' ? `<button class="zs-del" onclick="event.stopPropagation();zsDeleted('${esc(o.id)}')" title="Supprimée chez ZR">🗑️</button>` : ''}</div></div>`;
  }
  // affichage en mosaïque : 3 cases par ligne (seulement les états qui ont des colis), les états à 0 dans une petite ligne
  const SHORT = {'Commande annulée': 'Annulée', 'Commande reportée': 'Reportée', 'Rendez-vous client': 'Rendez-vous', 'Changement Stop desk': 'Chang. Stop desk',
    'Commune erronée': 'Commune erronée', 'Créées — pas encore expédiées': 'Pas encore expédiées', 'En attente du client': 'Attente cliente'};
  function block(type, title, icon, list, rows){
    const data = rows.map(([k, col, label, test]) => ({k, col, label, items: list.filter(o => { try{ return test(o); }catch(e){ return false; } })}));
    const full = data.filter(d => d.items.length), empty = data.filter(d => !d.items.length);
    const cur = full.find(d => open === type + '|' + d.k);
    return `<div class="zs-box"><div class="zs-h"><span class="zs-ic">${icon}</span>${title}</div>
      ${full.length ? `<div class="zs-grid">${full.map(d => `<button type="button" class="zs-t${cur === d ? ' on' : ''}${d.k === 'liv' ? ' solid' : ''}${d.k === 'ann' ? ' solid' : ''}" style="--c:${d.k === 'ann' ? '#b91c1c' : d.k === 'liv' ? '#16a34a' : d.col}" onclick="zsRow('${type}|${d.k}')"><b>${d.items.length}</b><small>${esc(SHORT[d.label] || d.label)}</small></button>`).join('')}</div>` : '<div class="zs-empty">Aucun colis</div>'}
      ${cur ? `<div class="zs-list zs-open"><div class="zs-open-h" style="--c:${cur.col}">${esc(cur.label)} · ${cur.items.length}<span onclick="zsRow('${type}|${cur.k}')">✕</span></div>${cur.items.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).map(o => card(o, cur.col)).join('')}</div>` : ''}
      ${empty.length ? `<div class="zs-zero">À 0 : ${empty.map(d => esc(SHORT[d.label] || d.label)).join(' · ')}</div>` : ''}</div>`;
  }

  /* ---------- Recherche d'un colis (téléphone, nom, n° de suivi) ---------- */
  let query = '';
  const digits = t => String(t || '').replace(/\D/g, '').replace(/^213/, '0');
  function colorOf(o){
    const z = o.zr || {};
    if(z.stage === 'delivered') return '#22c55e';
    if(z.stage === 'returned') return '#dc2626';
    const sk = norm(sitOf(o));
    if(/annul|refus/.test(sk)) return '#ef4444';
    if(nrpN(o)) return '#f59e0b';
    if(/report/.test(sk)) return '#10b981';
    if(z.stage === 'out_for_delivery') return '#14b8a6';
    if(z.stage === 'at_hub') return '#0ea5e9';
    if(z.stage === 'in_transit') return '#60a5fa';
    return '#94a3b8';
  }
  function results(){
    const box = document.getElementById('zs-results');
    if(!box) return;
    const q = query.trim(), qd = digits(q), qn = norm(q);
    if(q.length < 2){ box.innerHTML = ''; return; }
    const hits = all().filter(o => {
      if(!o.zr && !(o.customer && o.customer.deliveryType !== 'main')) return false;
      const c = o.customer || {}, z = o.zr || {};
      if(qd.length >= 3 && digits(c.phone).includes(qd)) return true;
      if(z.tracking && norm(z.tracking).replace(/[^a-z0-9]/g, '').includes(qn.replace(/[^a-z0-9]/g, '')) && qn.replace(/[^a-z0-9]/g, '').length >= 3) return true;
      return qn.length >= 2 && !/^\d+$/.test(q) && norm(c.name).includes(qn);
    }).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 30);
    box.innerHTML = hits.length
      ? `<div class="zs-rcount">${hits.length} colis trouvé${hits.length > 1 ? 's' : ''}</div><div class="zs-list">` + hits.map(o => o.zr && o.zr.parcelId ? card(o, colorOf(o))
          : `<div class="zs-o" style="--c:#94a3b8" onclick="zsOpen('${esc(o.id)}')"><div class="zs-o-m"><div class="zs-o-n">${esc((o.customer || {}).name || 'Cliente')}</div><div class="zs-o-w">📍 ${esc((o.customer || {}).wilaya || '')}</div><div class="zs-o-s"><span class="zs-pill">${o.zr && o.zr.status === 'error' ? '❌ Erreur ZR' : (o.deferred ? '🕓 Reportée — pas encore envoyée' : '📦 Pas encore envoyée à ZR')}</span><span class="zs-when">${new Date(o.createdAt).toLocaleDateString('fr-FR')}</span></div></div><div class="zs-o-r"><div class="zs-o-p">${money(o.total)}</div></div></div>`).join('') + '</div>'
      : '<div class="zs-empty">Aucun colis trouvé pour « ' + esc(q) + ' »</div>';
  }
  window.zsSearch = v => { query = v; results(); const x = document.getElementById('zs-x'); if(x) x.style.display = v ? '' : 'none'; };

  function render(){
    const page = document.getElementById('zsPage');
    if(!page) return;
    if(!document.getElementById('zs-body')){
      page.innerHTML = `<div class="zs-search"><span>🔍</span><input id="zs-q" type="text" enterkeyhint="search" autocomplete="off" placeholder="N° de téléphone, nom ou n° de suivi" oninput="zsSearch(this.value)"><button id="zs-x" style="display:none" onclick="var i=document.getElementById('zs-q');i.value='';zsSearch('');i.focus()">✕</button></div>
        <div id="zs-results"></div><div id="zs-body"></div>`;
    }
    results();
    const root = document.getElementById('zs-body');
    const P = parcels();
    const dom = P.filter(o => (o.customer || {}).deliveryType !== 'stopdesk'), sd = P.filter(o => (o.customer || {}).deliveryType === 'stopdesk');
    const last = P.reduce((m, o) => Math.max(m, Date.parse(o.zr.updatedAt || 0) || 0), 0);
    const y = window.scrollY;
    root.innerHTML = `
      <div class="zs-top"><div class="zs-sub">${P.filter(o => !final(o)).length} colis en cours${last ? ' · dernier changement ' + new Date(last).toLocaleString('fr-FR', {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'}) : ''}</div>
        <button class="zs-refresh" id="zs-refresh" onclick="zsRefresh()">🔄 Actualiser</button></div>
      ${block('d', 'Livraison à domicile', '🚚', dom, ROWS)}
      ${block('s', 'Stop desk', '🏪', sd, ROWS_SD)}
      <div class="zs-cap">Colis en route</div>
      ${block('fd', 'Domicile', '🚚', dom, FLOW)}
      ${block('fs', 'Stop desk', '🏪', sd, FLOW)}
      <div class="zs-hint">Les états viennent de ZR Express (mis à jour automatiquement toutes les 10 min). Touchez une case pour voir les commandes, puis une commande pour l'ouvrir.</div>`;
    window.scrollTo(0, y);
  }

  window.zsRow = id => { open = open === id ? '' : id; render(); };
  window.zsOpen = id => { if(typeof showOrderDetail === 'function') showOrderDetail(id); };
  window.zsRefresh = async () => {
    const b = document.getElementById('zs-refresh');
    if(!window.zrCall){ toast('ZR Express non configuré', true); return; }
    const list = parcels().filter(o => !final(o));
    if(b){ b.disabled = true; }
    let done = 0;
    for(const o of list){
      try{ const r = await window.zrCall('/track', {id: o.id}); if(r && r.zr) o.zr = r.zr; }catch(e){}
      done++; if(b) b.textContent = '🔄 ' + done + '/' + list.length;
    }
    if(b){ b.disabled = false; b.textContent = '🔄 Actualiser'; }
    toast('✅ ' + list.length + ' colis actualisés');
    render();
  };
  window.renderZsPage = render;

  /* ---------- 📵 Alerte « Ne répond pas 2 / 3 » et « Commande annulée » : appeler la cliente avant le retour ---------- */
  const seenKey = 'nrpSeen';
  const getSeen = () => { try{ return JSON.parse(localStorage.getItem(seenKey) || '{}'); }catch(e){ return {}; } };
  const setSeen = v => { try{ localStorage.setItem(seenKey, JSON.stringify(v)); }catch(e){} };
  // niveau d'alerte : 2 / 3 = Ne répond pas, 10 = Commande annulée (la plus urgente)
  const isAnn = o => /annul|refus/.test(norm(sitOf(o)));
  const alertLvl = o => final(o) ? 0 : (isAnn(o) ? 10 : (nrpN(o) >= 2 ? nrpN(o) : 0));
  const alertTxt = o => isAnn(o) ? 'Commande annulée' : 'Ne répond pas ' + nrpN(o);
  function nrpCheck(){
    if(typeof currentUser === 'undefined' || !currentUser || document.getElementById('nrpModal')) return;
    const seen = getSeen();
    const list = parcels().filter(o => alertLvl(o) > 0);
    // nettoyage : oublie les colis qui ne sont plus en alerte
    const keep = {}; list.forEach(o => { if(seen[o.id]) keep[o.id] = seen[o.id]; });
    const fresh = list.filter(o => (keep[o.id] || 0) < alertLvl(o));
    if(Object.keys(keep).length !== Object.keys(seen).length) setSeen(keep);
    if(!fresh.length) return;
    fresh.sort((a, b) => alertLvl(b) - alertLvl(a));
    const nAnn = fresh.filter(isAnn).length, nNrp = fresh.length - nAnn;
    const title = nAnn && !nNrp ? '❌ Commande annulée — appelez la cliente' : nAnn ? '⚠️ Annulées / Ne répond pas — appelez' : '📵 Ne répond pas — appelez la cliente';
    const m = document.createElement('div'); m.id = 'nrpModal';
    m.innerHTML = `<div class="nrp-card"><h3>${title}</h3>
      <p>${fresh.length > 1 ? fresh.length + ' colis risquent' : 'Ce colis risque'} de revenir en retour. Appelez la cliente pour qu'elle prenne son colis.</p>
      ${fresh.map(o => { const c = o.customer || {}, lv = alertLvl(o); return `<div class="nrp-o lv${lv >= 10 ? 'x' : Math.min(3, lv)}">
        <div class="nrp-m" onclick="zsOpen('${esc(o.id)}')"><b>${esc(c.name || 'Cliente')}</b> · ${esc(c.wilaya || '')}<br><span class="nrp-p">${esc(alertTxt(o))}</span>${o.zr && o.zr.situationNote ? ' <small class="nrp-why">' + esc(String(o.zr.situationNote).replace(/\.$/, '')) + '</small>' : ''} <span class="nrp-t">${esc((o.zr && o.zr.tracking) || '')}</span><br><small>${money(o.total)}${c.phone ? ' · ' + esc(c.phone) : ''}</small>${window.swapPendingLine ? window.swapPendingLine(o) : ''}</div>
        ${c.phone ? `<a href="tel:${esc(c.phone)}" class="nrp-call">📞</a>` : ''}</div>`; }).join('')}
      <button class="nrp-ok" id="nrp-ok">OK, compris</button></div>`;
    document.body.appendChild(m);
    const ack = () => { const v = getSeen(); fresh.forEach(o => { v[o.id] = alertLvl(o); }); setSeen(v); m.remove(); };
    m.querySelector('#nrp-ok').onclick = ack;
    m.querySelectorAll('.nrp-m').forEach(x => x.addEventListener('click', ack));
    if(document.hidden && 'Notification' in window && Notification.permission === 'granted' && navigator.serviceWorker){
      if(window.pushMute) window.pushMute('nrp');
      navigator.serviceWorker.ready.then(reg => reg.showNotification(nAnn ? '❌ Commande annulée' : '📵 Ne répond pas', {body: fresh.map(o => ((o.customer || {}).name || 'Cliente') + ' — ' + alertTxt(o)).join(', '), icon: 'icon-192.png', tag: 'nrp'})).catch(() => {});
    }
  }
  setInterval(nrpCheck, 60 * 1000); setTimeout(nrpCheck, 8000);
  document.addEventListener('visibilitychange', () => { if(!document.hidden) setTimeout(nrpCheck, 2500); });
  window.nrpCheck = nrpCheck;

  /* ---------- Onglet + page ---------- */
  function mount(){
    if(document.getElementById('view-zrsuivi')) return;
    const nav = document.querySelector('.tab-btn[data-tab="zr"]');
    const btn = document.createElement('button');
    btn.className = 'tab-btn'; btn.dataset.tab = 'zrsuivi'; btn.title = 'Suivi des colis ZR';
    btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="4.5" fill="#FFCC00"/><text x="12" y="15.6" text-anchor="middle" font-family="Arial Black,Arial,sans-serif" font-weight="900" font-size="9.5" fill="#111">ZR</text></svg>';
    if(nav) nav.insertAdjacentElement('beforebegin', btn); else return;
    const v = document.createElement('section');
    v.className = 'view'; v.id = 'view-zrsuivi';
    v.innerHTML = '<div class="cat-title">Suivi ZR</div><div id="zsPage"></div>';
    const ref = document.getElementById('view-zr');
    ref.parentNode.insertBefore(v, ref);
    btn.addEventListener('click', () => {
      document.activeElement && document.activeElement.blur && document.activeElement.blur();
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.view').forEach(x => x.classList.remove('active'));
      btn.classList.add('active'); v.classList.add('active');
      if(typeof closeSidebar === 'function') closeSidebar();
      // après un rechargement de la page (glisser vers le bas) : « Actualiser » automatiquement, une fois
      let isReload = false;
      try{ const nv = performance.getEntriesByType('navigation')[0]; isReload = !!nv && nv.type === 'reload'; }catch(e){}
      const auto = isReload && !window.__zsAutoDone;
      if(auto) window.__zsAutoDone = true;
      const go = () => { render(); if(auto) (function wait(n){ if(!v.classList.contains('active')) return; if(window.zrReady && window.zrReady()) window.zsRefresh(); else if(n < 100) setTimeout(() => wait(n + 1), 100); })(0); };
      if(typeof loadOrders === 'function') loadOrders().then(go, go); else go();
    });
    // rafraîchit tout seul quand les commandes changent
    let sig = '';
    setInterval(() => {
      if(!v.classList.contains('active')) return;
      const s = all().length + '|' + all().reduce((t, o) => t + ((o.zr && o.zr.updatedAt) || ''), '');
      if(s !== sig){ sig = s; render(); }
    }, 3000);
    const st = document.createElement('style');
    st.textContent = `
      .zs-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;}
      /* cases : fond clair de la couleur de l'état ; « Livrées » et « Annulée » en plein (bien visibles) */
      .zs-t{position:relative;overflow:hidden;border:1.5px solid color-mix(in srgb,var(--c) 45%,#fff);background:color-mix(in srgb,var(--c) 14%,#fff);color:color-mix(in srgb,var(--c) 80%,#000);border-radius:12px;padding:10px 4px 8px;font:inherit;text-align:center;cursor:pointer;}
      .zs-t b{display:block;font-size:23px;line-height:1.1;color:color-mix(in srgb,var(--c) 85%,#000);} .zs-t small{display:block;font-size:11px;line-height:1.2;font-weight:700;margin-top:2px;color:color-mix(in srgb,var(--c) 60%,#2a1a22);}
      .zs-t.solid{background:var(--c);border-color:var(--c);box-shadow:0 3px 8px color-mix(in srgb,var(--c) 35%,transparent);}
      .zs-t.solid b,.zs-t.solid small{color:#fff;}
      .zs-t.on{box-shadow:0 0 0 3px var(--plum,#3a2632);}
      .zs-open{margin-top:10px;} .zs-open-h{display:flex;justify-content:space-between;align-items:center;font-weight:800;font-size:13.5px;border-left:5px solid var(--c);padding:4px 8px;margin-bottom:6px;}
      .zs-open-h span{cursor:pointer;padding:2px 8px;opacity:.7;}
      .zs-zero{font-size:11.5px;opacity:.55;text-align:center;margin-top:8px;line-height:1.4;}
      .zs-search{display:flex;align-items:center;gap:8px;background:var(--card);border:2px solid #FFCC00;border-radius:14px;padding:4px 6px 4px 12px;margin:2px 0 10px;}
      .zs-search input{flex:1;min-width:0;border:none;background:transparent;color:inherit;font:inherit;font-size:16px;padding:10px 0;outline:none;}
      .zs-search button{border:none;background:transparent;color:inherit;font-size:18px;padding:6px 10px;cursor:pointer;}
      #zs-results{margin-bottom:6px;} #zs-results:empty{display:none;}
      .zs-rcount{font-size:12.5px;font-weight:700;color:var(--mauve-dark);margin:0 2px 6px;}
      .zs-top{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:2px 0 12px;}
      .zs-sub{font-size:12.5px;color:var(--mauve-dark);}
      .zs-refresh{border:none;border-radius:12px;padding:9px 14px;background:#FFCC00;color:#111;font:inherit;font-weight:800;font-size:13px;cursor:pointer;white-space:nowrap;}
      .zs-box{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:14px 12px 6px;margin-bottom:14px;}
      .zs-h{display:flex;align-items:center;gap:12px;font-weight:900;font-size:17px;margin-bottom:8px;}
      .zs-ic{width:44px;height:44px;border-radius:12px;background:color-mix(in srgb,var(--line) 55%,transparent);display:flex;align-items:center;justify-content:center;font-size:22px;}
      .zs-r{display:grid;grid-template-columns:14px 1fr auto 34px;align-items:center;gap:10px;padding:11px 4px;border-top:1px solid var(--line);cursor:pointer;font-size:14.5px;}
      .zs-r i{width:14px;height:14px;border-radius:50%;}
      .zs-r b{min-width:44px;text-align:center;background:#FFCC00;color:#111;border-radius:999px;padding:4px 10px;font-size:14px;}
      .zs-r.zero b{background:color-mix(in srgb,var(--line) 70%,transparent);color:var(--mauve-dark);}
      .zs-r em{font-style:normal;text-align:center;font-weight:900;border:1px solid var(--line);border-radius:9px;padding:5px 0;font-size:14px;}
      .zs-r.on em{background:var(--plum);color:#fff;border-color:var(--plum);}
      .zs-list{display:flex;flex-direction:column;gap:6px;padding:4px 0 10px;}
      .zs-o{display:flex;justify-content:space-between;gap:10px;padding:11px 12px;border-radius:12px;background:var(--card);border:1px solid var(--line);border-left:6px solid var(--c);color:var(--plum);cursor:pointer;box-shadow:0 1px 3px rgba(0,0,0,.06);}
      html[data-theme="dark"] .zs-o{color:#fff;}
      .zs-o-m{min-width:0;}
      .zs-o-n{font-weight:800;font-size:15.5px;}
      .zs-o-w{font-size:13.5px;font-weight:600;margin-top:3px;overflow-wrap:anywhere;}
      .zs-rep{margin-top:7px;font-size:13.5px;font-weight:600;background:#d1fae5;color:#065f46;border-radius:9px;padding:6px 9px;}
      .zs-why{background:#fff;color:#92600a;border:1.5px dashed #f2c14e;font-weight:700;font-size:12.5px;padding:3px 9px;border-radius:999px;}
      .zs-note{margin-top:6px;font-size:13px;font-style:italic;}
      .zs-o-s{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:6px;}
      .zs-pill{background:color-mix(in srgb,var(--c) 28%,#fff);border:1.5px solid var(--c);color:#111;font-weight:800;font-size:12.5px;padding:3px 9px;border-radius:999px;}
      .zs-when{font-size:12.5px;font-weight:700;}
      .zs-o-t{display:inline-block;background:#FFCC00;color:#111;font-family:monospace;font-size:13px;font-weight:800;margin-top:7px;padding:3px 9px;border-radius:7px;letter-spacing:.02em;}
      .zs-o-r{text-align:right;white-space:nowrap;display:flex;flex-direction:column;align-items:flex-end;justify-content:space-between;gap:8px;}
      .zs-del{border:0;border-radius:12px;background:#fde8e6;width:44px;height:38px;font-size:18px;cursor:pointer;}
      .zs-o-p{font-weight:900;font-size:15px;}
      .zs-o-r a{text-decoration:none;font-size:20px;background:#dcf3e6;border-radius:12px;padding:6px 9px;}
      .zs-empty{font-size:13px;color:var(--mauve-dark);padding:6px 4px;}
      .zs-cap{font-weight:800;font-size:13px;color:var(--mauve-dark);margin:18px 2px 8px;text-transform:uppercase;letter-spacing:.04em;}
      #nrpModal{position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:10045;display:flex;align-items:flex-end;justify-content:center;}
      #nrpModal .nrp-card{background:var(--card,#fff);color:var(--plum,#222);width:100%;max-width:520px;max-height:88vh;overflow:auto;border-radius:20px 20px 0 0;padding:18px 16px 22px;box-sizing:border-box;}
      #nrpModal h3{margin:0 0 6px;} #nrpModal p{margin:0 0 12px;font-size:14px;line-height:1.45;}
      .nrp-o{display:flex;align-items:center;gap:10px;border:1px solid var(--line,#ddd);border-left:6px solid #fbbf24;border-radius:12px;padding:10px;margin-bottom:8px;}
      .nrp-o.lv3{border-left-color:#ef4444;}
      .nrp-o.lvx{border-left-color:#b91c1c;} .nrp-o.lvx .nrp-p{background:#b91c1c;color:#fff;}
      .nrp-m{flex:1;min-width:0;font-size:14px;cursor:pointer;} .nrp-m small{opacity:.8;}
      .nrp-p{display:inline-block;background:#FFCC00;color:#111;font-weight:800;font-size:12px;border-radius:999px;padding:2px 9px;margin-top:4px;}
      .nrp-o.lv3 .nrp-p{background:#ef4444;color:#fff;}
      .nrp-t{font-family:monospace;font-size:12px;font-weight:700;}
      .nrp-call{font-size:22px;text-decoration:none;background:#dcf3e6;border-radius:12px;padding:8px 11px;}
      .nrp-ok{display:block;width:100%;border:none;border-radius:12px;padding:13px;font:inherit;font-weight:800;margin-top:8px;background:var(--plum,#3b2433);color:#fff;cursor:pointer;}
      .zs-hint{font-size:12px;color:var(--mauve-dark);line-height:1.45;margin:4px 2px 30px;}`;
    document.head.appendChild(st);
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
