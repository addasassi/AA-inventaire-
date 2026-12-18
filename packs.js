/* =====================================================================
   📦 Packs : plusieurs pièces précises vendues ensemble à un prix spécial
   - Stockés dans meta/packs  { list: [ {id, name, price, img, imgId, imgTh,
       items: [ {productId, code, colorIndex, qty} ] } ] }
   - Page « Packs » (depuis l'inventaire) : créer / modifier / supprimer (admin)
   - Commande : dossier « 📦 Packs » → le pack entre dans le panier au prix du pack,
     et à l'enregistrement CHAQUE pièce du pack est retirée de son stock.
   - Le catalogue client (aa-vetements.github.io) affiche les packs disponibles.
   ===================================================================== */
(function(){
  const PK = 'pack::';
  let packs = [];
  let packsLoaded = false;

  /* ---------- styles ---------- */
  const st = document.createElement('style');
  st.textContent = `
  .pk-overlay{position:fixed;inset:0;z-index:9000;background:var(--cream,#f6efe9);display:none;flex-direction:column;}
  .pk-overlay.show{display:flex;}
  .pk-head{display:flex;align-items:center;gap:10px;padding:12px 14px;background:var(--plum,#3a2632);color:#fff;flex-shrink:0;}
  .pk-head h3{flex:1;font-size:17px;margin:0;}
  .pk-head button{background:rgba(255,255,255,.15);color:#fff;border:0;border-radius:10px;padding:8px 12px;font-weight:700;font-size:14px;}
  .pk-body{flex:1;overflow-y:auto;padding:14px;padding-bottom:40px;}
  .pk-card{display:flex;gap:12px;background:var(--card,#fff);border:1px solid var(--line,#ddd);border-radius:14px;padding:10px;margin-bottom:12px;}
  .pk-cover{width:96px;height:96px;border-radius:10px;flex-shrink:0;overflow:hidden;background:var(--rose,#e3c9c2);display:grid;grid-template-columns:1fr 1fr;gap:2px;}
  .pk-cover img{width:100%;height:100%;object-fit:cover;display:block;}
  .pk-cover.one{grid-template-columns:1fr;}
  .pk-info{flex:1;min-width:0;}
  .pk-name{font-weight:800;font-size:15px;}
  .pk-price{font-weight:800;color:var(--mauve-dark,#6b4152);margin:2px 0;}
  .pk-price s{color:#999;font-weight:500;font-size:12px;margin-left:6px;}
  .pk-parts{font-size:12px;opacity:.8;line-height:1.35;}
  .pk-av{display:inline-block;font-size:11.5px;font-weight:800;padding:3px 9px;border-radius:999px;margin-top:6px;background:#e4f3e8;color:#1f7a45;}
  .pk-av.out{background:#fbe5e2;color:var(--danger,#a4483f);}
  .pk-acts{display:flex;gap:6px;margin-top:8px;}
  .pk-acts button{flex:1;border:1px solid var(--line,#ddd);background:transparent;border-radius:9px;padding:7px;font-weight:700;font-size:13px;color:inherit;}
  .pk-acts .del{color:var(--danger,#a4483f);}
  .pk-empty{text-align:center;opacity:.7;padding:40px 10px;line-height:1.6;}
  .pk-field{margin-bottom:14px;}
  .pk-field label{display:block;font-weight:700;font-size:13px;margin-bottom:5px;}
  .pk-field input[type=text],.pk-field input[type=number]{width:100%;padding:11px;border:1px solid var(--line,#ddd);border-radius:10px;font-size:15px;background:var(--card,#fff);color:inherit;box-sizing:border-box;}
  .pk-photo{display:flex;align-items:center;gap:10px;}
  .pk-photo img{width:72px;height:72px;object-fit:cover;border-radius:10px;background:var(--rose,#e3c9c2);}
  .pk-photo button,.pk-photo label.btn{border:1px solid var(--line,#ddd);background:var(--card,#fff);border-radius:9px;padding:8px 10px;font-weight:700;font-size:13px;color:inherit;}
  .pk-row{display:flex;align-items:center;gap:10px;background:var(--card,#fff);border:1px solid var(--line,#ddd);border-radius:12px;padding:8px;margin-bottom:8px;}
  .pk-row img{width:52px;height:52px;object-fit:cover;border-radius:8px;flex-shrink:0;}
  .pk-row .nm{flex:1;min-width:0;font-weight:700;font-size:13.5px;}
  .pk-row .nm small{display:block;font-weight:500;opacity:.7;}
  .pk-row .nm small.bad{color:var(--danger,#a4483f);opacity:1;font-weight:700;}
  .pk-qty{display:flex;align-items:center;gap:6px;}
  .pk-qty button{width:30px;height:30px;border-radius:8px;border:1px solid var(--line,#ddd);background:transparent;font-weight:800;font-size:16px;color:inherit;}
  .pk-add{width:100%;border:2px dashed var(--mauve,#a97c8c);background:transparent;border-radius:12px;padding:12px;font-weight:800;color:var(--mauve-dark,#6b4152);font-size:14px;margin-bottom:12px;}
  .pk-sum{font-size:13px;opacity:.85;margin:4px 0 14px;}
  .pk-save{display:flex;gap:8px;}
  .pk-save button{flex:1;}
  .pk-chips{display:flex;gap:6px;overflow-x:auto;padding-bottom:8px;margin-bottom:8px;}
  .pk-chips button{white-space:nowrap;border:1px solid var(--line,#ddd);background:var(--card,#fff);border-radius:999px;padding:6px 12px;font-weight:700;font-size:13px;color:inherit;}
  .pk-chips button.on{background:var(--plum,#3a2632);color:#fff;border-color:var(--plum,#3a2632);}
  .pk-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(105px,1fr));gap:8px;}
  .pk-piece{background:var(--card,#fff);border:1px solid var(--line,#ddd);border-radius:10px;overflow:hidden;position:relative;}
  .pk-piece img{width:100%;aspect-ratio:1;object-fit:cover;display:block;}
  .pk-piece .t{font-size:11.5px;font-weight:700;padding:5px 6px 1px;}
  .pk-piece .s{font-size:11px;padding:0 6px 6px;opacity:.7;}
  .pk-piece .b{position:absolute;top:5px;right:5px;background:var(--plum,#3a2632);color:#fff;border-radius:999px;font-size:12px;font-weight:800;padding:2px 8px;}
  .pk-piece.out img{opacity:.45;}
  .packs-shortcut{margin-bottom:10px;}
  .order-pick .pk-tag,.pk-tag{display:inline-block;font-size:11px;font-weight:800;background:#efe3f7;color:#6b3f8a;border-radius:999px;padding:2px 8px;margin-top:3px;}
  [data-theme=dark] .pk-av{background:#1d3a28;color:#8fe0ae;}
  [data-theme=dark] .pk-av.out{background:#3d1f1c;color:#f0a49b;}
  [data-theme=dark] .pk-tag{background:#3a2a46;color:#e2c6f5;}
  `;
  document.head.appendChild(st);

  /* ---------- outils ---------- */
  const esc = s => (typeof escapeHtml === 'function') ? escapeHtml(String(s == null ? '' : s)) : String(s == null ? '' : s);
  const money = n => (Math.round(Number(n) || 0)).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ');
  const isAdmin = () => !!(currentUser && currentUser.role === 'admin');
  const ph = () => (typeof placeholderImg === 'function') ? placeholderImg() : '';

  // une pièce d'un pack → la pièce réelle du stock (le code passe avant l'index : les couleurs peuvent bouger)
  function resolvePart(part){
    const p = products.find(x=> x.id === part.productId);
    if(!p) return null;
    let ci = (part.colorIndex === undefined || part.colorIndex === null) ? null : Number(part.colorIndex);
    if(part.code){
      if(String(p.code || '') === String(part.code)) ci = null;
      else {
        const k = (p.colors || []).findIndex(c=> c && String(c.code || '') === String(part.code));
        if(k >= 0) ci = k;
      }
    }
    const c = ci !== null ? (p.colors || [])[ci] : null;
    if(ci !== null && !c) return null;
    const price = c && c.price != null && c.price !== '' ? c.price : p.price;
    const cost = c && c.cost != null ? c.cost : (p.cost || 0);
    return {
      p, ci, c,
      name: ci !== null ? colorLabel(p.name, ci) : p.name,
      img: (c ? c.img : p.img) || '',
      stock: Math.max(0, Number(c ? c.qty : p.qty) || 0),
      price: Number(price) || 0, cost: Number(cost) || 0,
      code: (c ? c.code : p.code) || '',
      lightKey: c ? String(c.code || (p.id + '-' + (ci + 1))) : String(p.code || (p.id + '-0')),
      q: Math.max(1, parseInt(part.qty, 10) || 1)
    };
  }
  function resolvePack(pk){
    const parts = (pk.items || []).map(resolvePart);
    return {parts, broken: parts.some(x=> !x)};
  }
  function normalPrice(pk){
    return (pk.items || []).reduce((t, it)=>{ const r = resolvePart(it); return t + (r ? r.price * r.q : 0); }, 0);
  }
  const findPack = id => packs.find(x=> x.id === id);

  /* ---------- panier : combien de pièces sont déjà prises ---------- */
  function partsHeldByPacks(productId, ci, exceptKey){
    let n = 0;
    Object.keys(cart || {}).forEach(k=>{
      if(!k.startsWith(PK) || k === exceptKey) return;
      const pk = findPack(k.slice(PK.length)); if(!pk) return;
      (pk.items || []).forEach(it=>{
        const r = resolvePart(it);
        if(r && r.p.id === productId && (r.ci ?? null) === (ci ?? null)) n += r.q * (cart[k] || 0);
      });
    });
    return n;
  }
  function heldDirect(productId, ci){
    const key = makeCartKey(productId, ci);
    return cart[key] || 0;
  }
  // nombre de packs encore possibles (stock − ce qui est déjà dans le panier hors ce pack)
  function packMax(pk, useCart){
    const {parts, broken} = resolvePack(pk);
    if(broken || !parts.length) return 0;
    let max = Infinity;
    parts.forEach(r=>{
      // la même pièce peut apparaître deux fois dans un pack : on additionne
      const need = parts.filter(o=> o.p.id === r.p.id && o.ci === r.ci).reduce((t,o)=> t + o.q, 0);
      let avail = r.stock;
      if(useCart) avail -= heldDirect(r.p.id, r.ci) + partsHeldByPacks(r.p.id, r.ci, PK + pk.id);
      max = Math.min(max, Math.floor(Math.max(0, avail) / need));
    });
    return max === Infinity ? 0 : max;
  }
  function missingLabel(pk){
    const {parts, broken} = resolvePack(pk);
    if(broken) return 'article supprimé';
    const out = parts.filter(r=> r.stock < r.q);
    return out.map(r=> r.name).join(', ');
  }

  window.packHeld = (productId, ci)=> partsHeldByPacks(productId, ci === undefined ? null : ci, null);
  window.isPackKey = k => typeof k === 'string' && k.startsWith(PK);
  window.packCartInfo = key=>{
    const pk = findPack(key.slice(PK.length));
    if(!pk) return {name: '📦 Pack supprimé', price: 0, img: '', productId: null, colorIndex: null};
    const {parts} = resolvePack(pk);
    return {
      name: '📦 ' + pk.name, price: Number(pk.price) || 0, img: pk.img || (parts[0] && parts[0].img) || '',
      detail: parts.map(r=> r ? (r.q > 1 ? r.q + '× ' : '') + r.name : '?').join(' + '),
      productId: null, colorIndex: null, isPack: true
    };
  };
  window.packSetQty = (key, delta)=>{
    const pk = findPack(key.slice(PK.length));
    const cur = cart[key] || 0;
    if(delta > 0){
      if(!pk){ toast('Ce pack n\'existe plus', true); return; }
      const max = packMax(pk, true) - cur;
      if(max < 1){ toast('Stock insuffisant pour ce pack (' + (missingLabel(pk) || 'pièces déjà prises') + ')', true); return; }
    }
    const next = Math.max(0, cur + delta);
    if(next === 0) delete cart[key]; else cart[key] = next;
    renderCart();
    if(window.orderPacksOpen) renderOrderPacks();
  };
  // à l'enregistrement de la commande : un pack → ses pièces, au prix du pack réparti
  window.packExpand = (key, n)=>{
    const pk = findPack(key.slice(PK.length));
    if(!pk) return {error: 'Un pack de la commande a été supprimé'};
    const {parts, broken} = resolvePack(pk);
    if(broken || !parts.length) return {error: 'Le pack « ' + pk.name + ' » contient un article supprimé'};
    const price = Number(pk.price) || 0;
    const W = parts.reduce((t, r)=> t + r.price * r.q, 0);
    let rest = price;
    const lines = parts.map((r, i)=>{
      let share = i === parts.length - 1 ? rest
        : Math.round(W > 0 ? price * (r.price * r.q) / W : price * r.q / parts.reduce((t,o)=> t + o.q, 0));
      rest -= share;
      return {r, qty: r.q * n, unit: share / r.q};
    });
    return {pack: pk, lines, total: price * n};
  };

  /* ---------- Firestore ---------- */
  function listen(){
    if(!FIREBASE_OK || !db) return;
    db.collection('meta').doc('packs').onSnapshot(d=>{
      packs = (d.exists && Array.isArray(d.data().list)) ? d.data().list : [];
      packsLoaded = true;
      refreshAll();
      if(typeof scheduleStockLight === 'function') scheduleStockLight();
    }, ()=>{});
  }
  async function savePacks(list){
    if(!FIREBASE_OK){ warnStorage(); return false; }
    try{
      await withTimeout(db.collection('meta').doc('packs').set({list, updated: Date.now()}), 20000);
      packs = list;
      if(typeof scheduleStockLight === 'function') scheduleStockLight();
      return true;
    }catch(e){ warnStorage(); return false; }
  }
  // pour le catalogue client (stock léger) : packs + clés des pièces
  window.packsLight = ()=> packs.map(pk=>{
    const {parts, broken} = resolvePack(pk);
    if(broken) return null;
    return {id: pk.id, n: pk.name, p: Number(pk.price) || 0, o: pk.order || 0,
      parts: parts.map(r=> ({k: r.lightKey, q: r.q, n: r.p.name, c: (r.c ? r.c.name : r.p.colorName) || ''}))};
  }).filter(Boolean);

  function refreshAll(){
    if(document.getElementById('packsModal') && document.getElementById('packsModal').classList.contains('show')) renderPacksPage();
    if(window.orderPacksOpen && document.getElementById('orderCatProducts') && document.getElementById('orderCatProducts').style.display !== 'none') renderOrderPacks();
    const cf = document.getElementById('catFolders');
    if(cf && cf.style.display !== 'none' && typeof renderCatFolders === 'function' && document.getElementById('view-liste').classList.contains('active')) renderCatFolders();
    const of = document.getElementById('orderCatFolders');
    if(of && of.style.display !== 'none' && document.getElementById('orderBuilder') && document.getElementById('orderBuilder').style.display !== 'none') renderOrderCatFolders();
  }

  /* ---------- couverture d'un pack ---------- */
  function coverHtml(pk){
    if(pk.img) return `<div class="pk-cover one"><img src="${pk.img}"></div>`;
    const imgs = (pk.items || []).map(resolvePart).filter(Boolean).map(r=> r.img).filter(Boolean).slice(0, 4);
    if(!imgs.length) return `<div class="pk-cover one"><img src="${ph()}"></div>`;
    if(imgs.length === 1) return `<div class="pk-cover one"><img src="${imgs[0]}"></div>`;
    if(imgs.length === 3) imgs.push(imgs[0]);
    return `<div class="pk-cover">${imgs.map(s=> `<img src="${s}">`).join('')}</div>`;
  }
  function partsText(pk){
    return (pk.items || []).map(it=>{ const r = resolvePart(it); return r ? (r.q > 1 ? r.q + '× ' : '') + esc(r.name) : '<b style="color:var(--danger)">article supprimé</b>'; }).join(' + ');
  }

  /* ---------- Inventaire : raccourci + page Packs ---------- */
  window.packsCount = ()=> packs.length;
  window.packsStockBar = ()=> `<div class="out-shortcut has packs-shortcut" onclick="openPacksPage()" style="border-color:#b48fd0;">
      <span class="os-ico">📦</span><span class="os-txt">Packs</span><span class="os-count" style="background:#7b4fa0;">${packs.length}</span>
    </div>`;

  function ensurePage(){
    if(document.getElementById('packsModal')) return;
    const d = document.createElement('div');
    d.id = 'packsModal'; d.className = 'pk-overlay';
    d.innerHTML = `<div class="pk-head"><button onclick="closePacksPage()">←</button><h3>📦 Packs</h3><button id="pk-new" onclick="openPackEditor(null)">+ Nouveau</button></div><div class="pk-body" id="pk-list"></div>`;
    document.body.appendChild(d);

    const e = document.createElement('div');
    e.id = 'packEditModal'; e.className = 'pk-overlay'; e.style.zIndex = 9005;
    e.innerHTML = `<div class="pk-head"><button onclick="closePackEditor()">←</button><h3 id="pe-title">Nouveau pack</h3></div>
      <div class="pk-body">
        <div class="pk-field"><label>Nom du pack</label><input type="text" id="pe-name" placeholder="ex : Pack 2 pyjamas"></div>
        <div class="pk-field"><label>Prix du pack (DA)</label><input type="number" id="pe-price" inputmode="numeric" placeholder="ex : 3500"></div>
        <div class="pk-field"><label>Photo du pack (facultatif)</label>
          <div class="pk-photo"><img id="pe-img"><label class="btn">📷 Choisir<input type="file" accept="image/*" id="pe-file" style="display:none"></label><button id="pe-img-del" type="button">Retirer</button></div>
          <div style="font-size:12px;opacity:.7;margin-top:4px;">Sans photo, le catalogue montre les photos des pièces.</div>
        </div>
        <div class="pk-field"><label>Pièces du pack</label><div id="pe-parts"></div>
          <button class="pk-add" type="button" onclick="openPackPicker()">+ Ajouter une pièce</button>
          <div class="pk-sum" id="pe-sum"></div>
        </div>
        <div class="pk-save"><button class="btn-secondary" type="button" onclick="closePackEditor()">Annuler</button><button class="btn-primary" type="button" id="pe-save">Enregistrer</button></div>
      </div>`;
    document.body.appendChild(e);

    const k = document.createElement('div');
    k.id = 'packPickModal'; k.className = 'pk-overlay'; k.style.zIndex = 9010;
    k.innerHTML = `<div class="pk-head"><button onclick="document.getElementById('packPickModal').classList.remove('show')">←</button><h3>Choisir une pièce</h3><button onclick="document.getElementById('packPickModal').classList.remove('show')">OK</button></div>
      <div class="pk-body"><div class="pk-field"><input type="text" id="pp-search" placeholder="🔍 Rechercher (nom, code)"></div><div class="pk-chips" id="pp-chips"></div><div class="pk-grid" id="pp-grid"></div></div>`;
    document.body.appendChild(k);

    document.getElementById('pe-file').addEventListener('change', async ev=>{
      const f = ev.target.files && ev.target.files[0]; if(!f) return;
      try{
        const full = await compressImage(f, 1200, 0.85);
        edit.newFull = full;
        edit.img = await makeThumb(full);
        edit.imgId = null; edit.imgTh = null;
        renderEditor();
      }catch(e){ toast('Photo illisible', true); }
      ev.target.value = '';
    });
    document.getElementById('pe-img-del').addEventListener('click', ()=>{ edit.img = ''; edit.imgId = null; edit.imgTh = null; edit.newFull = null; renderEditor(); });
    document.getElementById('pe-save').addEventListener('click', saveEditor);
    document.getElementById('pp-search').addEventListener('input', renderPicker);
  }

  window.openPacksPage = ()=>{
    ensurePage();
    document.getElementById('packsModal').classList.add('show');
    renderPacksPage();
  };
  window.closePacksPage = ()=>{ const p = document.getElementById('packsModal'); if(p) p.classList.remove('show'); };

  function renderPacksPage(){
    const wrap = document.getElementById('pk-list'); if(!wrap) return;
    document.getElementById('pk-new').style.display = isAdmin() ? '' : 'none';
    if(!packs.length){
      wrap.innerHTML = `<div class="pk-empty">Aucun pack pour le moment.${isAdmin() ? '<br>Appuyez sur <b>+ Nouveau</b> pour créer un pack (ex : 2 pyjamas à prix spécial).' : ''}</div>`;
      return;
    }
    wrap.innerHTML = packs.map(pk=>{
      const max = packMax(pk, false), normal = normalPrice(pk);
      const av = max > 0 ? `<span class="pk-av">✅ ${max} pack${max > 1 ? 's' : ''} disponible${max > 1 ? 's' : ''}</span>`
        : `<span class="pk-av out">⚠️ Indisponible — ${esc(missingLabel(pk) || 'rupture')}</span>`;
      return `<div class="pk-card">${coverHtml(pk)}<div class="pk-info">
        <div class="pk-name">${esc(pk.name)}</div>
        <div class="pk-price">${money(pk.price)} DA${normal > Number(pk.price) ? `<s>${money(normal)} DA</s>` : ''}</div>
        <div class="pk-parts">${partsText(pk)}</div>${av}
        ${isAdmin() ? `<div class="pk-acts"><button onclick="openPackEditor('${pk.id}')">✏️ Modifier</button><button class="del" onclick="deletePack('${pk.id}')">🗑️ Supprimer</button></div>` : ''}
      </div></div>`;
    }).join('');
  }

  /* ---------- Éditeur ---------- */
  let edit = null;
  window.openPackEditor = id=>{
    if(!isAdmin()) return;
    ensurePage();
    const pk = id ? findPack(id) : null;
    edit = pk ? JSON.parse(JSON.stringify(pk)) : {id: 'pk' + Date.now().toString(36), name: '', price: '', img: '', items: [], order: packs.length + 1};
    edit.isNew = !pk;
    document.getElementById('pe-title').textContent = pk ? 'Modifier le pack' : 'Nouveau pack';
    document.getElementById('pe-name').value = edit.name || '';
    document.getElementById('pe-price').value = edit.price || '';
    document.getElementById('packEditModal').classList.add('show');
    renderEditor();
  };
  window.closePackEditor = ()=>{ document.getElementById('packEditModal').classList.remove('show'); edit = null; };
  function renderEditor(){
    if(!edit) return;
    document.getElementById('pe-img').src = edit.img || ph();
    document.getElementById('pe-img-del').style.display = edit.img ? '' : 'none';
    const wrap = document.getElementById('pe-parts');
    wrap.innerHTML = edit.items.length ? edit.items.map((it, i)=>{
      const r = resolvePart(it);
      if(!r) return `<div class="pk-row"><img src="${ph()}"><div class="nm">Article supprimé<small class="bad">à retirer du pack</small></div><div class="pk-qty"><button onclick="packEditQty(${i},-99)">✕</button></div></div>`;
      return `<div class="pk-row"><img src="${r.img || ph()}"><div class="nm">${esc(r.name)}<small class="${r.stock < r.q ? 'bad' : ''}">${money(r.price)} DA · stock ${r.stock}</small></div>
        <div class="pk-qty"><button onclick="packEditQty(${i},-1)">−</button><b>${r.q}</b><button onclick="packEditQty(${i},1)">+</button></div></div>`;
    }).join('') : '<div style="font-size:13px;opacity:.7;margin-bottom:8px;">Aucune pièce : ajoutez les modèles qui composent le pack.</div>';
    const normal = edit.items.reduce((t, it)=>{ const r = resolvePart(it); return t + (r ? r.price * r.q : 0); }, 0);
    document.getElementById('pe-sum').innerHTML = edit.items.length ? `Prix normal des pièces : <b>${money(normal)} DA</b>` : '';
  }
  window.packEditQty = (i, d)=>{
    const it = edit && edit.items[i]; if(!it) return;
    it.qty = Math.max(0, (parseInt(it.qty, 10) || 1) + d);
    if(it.qty === 0 || d <= -99) edit.items.splice(i, 1);
    renderEditor();
  };
  async function saveEditor(){
    if(!edit) return;
    const name = document.getElementById('pe-name').value.trim();
    const price = parseFloat(document.getElementById('pe-price').value);
    if(!name){ toast('Donnez un nom au pack', true); return; }
    if(!(price > 0)){ toast('Entrez le prix du pack', true); return; }
    const units = edit.items.reduce((t, it)=> t + (parseInt(it.qty, 10) || 0), 0);
    if(units < 2){ toast('Un pack doit contenir au moins 2 pièces', true); return; }
    if(edit.items.some(it=> !resolvePart(it))){ toast('Retirez d\'abord l\'article supprimé', true); return; }
    const btn = document.getElementById('pe-save'); btn.disabled = true; const old = btn.textContent; btn.textContent = '⏳…';
    try{
      if(edit.newFull && FIREBASE_OK){
        try{
          const id = 'ph' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
          await withTimeout(db.collection('photos').doc(id).set({d: edit.newFull, at: Date.now()}), 30000);
          edit.imgId = id; edit.imgTh = imgFnv(edit.img);
        }catch(e){ /* la miniature suffit */ }
      }
      const pk = {id: edit.id, name, price, order: edit.order || 0,
        items: edit.items.map(it=> ({productId: it.productId, code: it.code || '', colorIndex: it.colorIndex ?? null, qty: parseInt(it.qty, 10) || 1}))};
      if(edit.img){ pk.img = edit.img; if(edit.imgId){ pk.imgId = edit.imgId; pk.imgTh = edit.imgTh; } }
      const list = packs.filter(x=> x.id !== pk.id);
      const at = packs.findIndex(x=> x.id === pk.id);
      if(at >= 0) list.splice(at, 0, pk); else list.push(pk);
      const ok = await savePacks(list);
      if(!ok){ toast('Échec — pack NON enregistré, réessayez', true); return; }
      toast('📦 Pack enregistré');
      closePackEditor();
      renderPacksPage();
    } finally { btn.disabled = false; btn.textContent = old; }
  }
  window.deletePack = async id=>{
    const pk = findPack(id); if(!pk || !isAdmin()) return;
    if(!confirm('Supprimer le pack « ' + pk.name + ' » ?\n(Les commandes déjà faites ne changent pas.)')) return;
    const ok = await savePacks(packs.filter(x=> x.id !== id));
    if(!ok){ toast('Échec — réessayez', true); return; }
    toast('Pack supprimé');
    renderPacksPage();
  };

  /* ---------- Choix des pièces ---------- */
  let pickCat = null;
  window.openPackPicker = ()=>{
    if(!pickCat) pickCat = (CATS && CATS[0]) || null;
    document.getElementById('pp-search').value = '';
    document.getElementById('packPickModal').classList.add('show');
    renderPicker();
  };
  function allPieces(){
    const out = [];
    products.forEach(p=>{
      if(!p) return;
      out.push({p, ci: null, name: p.name, img: p.img, qty: Number(p.qty) || 0, code: p.code || ''});
      (p.colors || []).forEach((c, i)=>{ if(c) out.push({p, ci: i, name: colorLabel(p.name, i), img: c.img || p.img, qty: Number(c.qty) || 0, code: c.code || '', cname: c.name || ''}); });
    });
    return out;
  }
  function renderPicker(){
    const s = (document.getElementById('pp-search').value || '').trim().toLowerCase();
    document.getElementById('pp-chips').innerHTML = s ? '' : (CATS || []).map(c=> `<button class="${c === pickCat ? 'on' : ''}" onclick="packPickCat(this.dataset.c)" data-c="${esc(c)}">${esc(c)}</button>`).join('');
    let list = allPieces();
    if(s) list = list.filter(x=> (x.name + ' ' + (x.cname || '') + ' ' + x.code).toLowerCase().includes(s));
    else list = list.filter(x=> x.p.cat === pickCat);
    list.sort((a, b)=> (b.p.order || 0) - (a.p.order || 0));
    const inPack = it=> edit ? edit.items.filter(e=> e.productId === it.p.id && (e.colorIndex ?? null) === it.ci).reduce((t, e)=> t + (parseInt(e.qty, 10) || 0), 0) : 0;
    const grid = document.getElementById('pp-grid');
    grid.innerHTML = list.length ? list.map(x=>{
      const n = inPack(x);
      return `<div class="pk-piece ${x.qty <= 0 ? 'out' : ''}" onclick="packPickPiece('${x.p.id}', ${x.ci === null ? 'null' : x.ci})">
        <img src="${x.img || ph()}" loading="lazy">${n ? `<span class="b">${n}</span>` : ''}
        <div class="t">${esc(x.name)}</div><div class="s">${x.qty} en stock</div></div>`;
    }).join('') : '<div class="pk-empty" style="grid-column:1/-1">Aucun article</div>';
  }
  window.packPickCat = c=>{ pickCat = c; renderPicker(); };
  window.packPickPiece = (productId, ci)=>{
    if(!edit) return;
    const p = products.find(x=> x.id === productId); if(!p) return;
    const code = ci === null ? (p.code || '') : ((p.colors[ci] && p.colors[ci].code) || '');
    const ex = edit.items.find(e=> e.productId === productId && (e.colorIndex ?? null) === ci);
    if(ex) ex.qty = (parseInt(ex.qty, 10) || 1) + 1;
    else edit.items.push({productId, code, colorIndex: ci, qty: 1});
    toast('Ajouté : ' + (ci === null ? p.name : colorLabel(p.name, ci)));
    renderPicker(); renderEditor();
  };

  /* ---------- Commande : dossier Packs ---------- */
  window.orderPacksOpen = false;
  window.packsOrderFolder = ()=>{
    if(!packs.length) return '';
    const first = packs.find(pk=> pk.img) || null;
    const r0 = !first && packs[0] && (packs[0].items || []).map(resolvePart).find(r=> r && r.img);
    const thumb = (first && first.img) || (r0 && r0.img) || ph();
    return `<div class="cat-folder" onclick="openOrderPacks()" style="outline:2px solid #b48fd0;">
      <img src="${thumb}">
      <div class="overlay"><div class="cname">📦 Packs</div><div class="ccount">${packs.length} pack${packs.length > 1 ? 's' : ''}</div></div>
    </div>`;
  };
  window.openOrderPacks = ()=>{
    window.orderPacksOpen = true;
    document.getElementById('orderCatFolders').style.display = 'none';
    document.getElementById('orderCatProducts').style.display = 'block';
    renderOrderPacks();
  };
  function renderOrderPacks(){
    const wrap = document.getElementById('orderProductsGrid');
    if(!wrap) return;
    if(!packs.length){ wrap.innerHTML = '<div class="empty"><h3>Aucun pack</h3></div>'; return; }
    wrap.innerHTML = '<div class="grid-wrap">' + packs.map(pk=>{
      const inCart = cart[PK + pk.id] || 0;
      const stockMax = packMax(pk, false);
      const out = stockMax <= 0;
      const pill = out ? '<div class="op-stock zero">Indisponible</div>' : `<div class="op-stock ${stockMax <= 2 ? 'low' : 'ok'}">${stockMax} dispo</div>`;
      const cover = pk.img || ((pk.items || []).map(resolvePart).find(r=> r && r.img) || {}).img || ph();
      return `<div class="order-pick ${out ? 'out-pick' : ''}" onclick="addPackToCart('${pk.id}')">
        <img src="${cover}">
        ${inCart > 0 ? `<div class="op-badge">${inCart}</div>` : ''}
        <div class="op-info">
          <div class="op-name">📦 ${esc(pk.name)}</div>
          <div class="op-price">${Number(pk.price).toFixed(2)} DA</div>
          <div style="font-size:11px;opacity:.75;line-height:1.3;margin:2px 0;">${partsText(pk)}</div>
          ${pill}
        </div>
      </div>`;
    }).join('') + '</div>';
  }
  window.renderOrderPacks = renderOrderPacks;
  window.addPackToCart = id=>{
    const pk = findPack(id); if(!pk) return;
    if(typeof pickerMode !== 'undefined' && pickerMode === 'editOrder'){ addPackToEditing(pk); return; }
    const key = PK + id;
    const max = packMax(pk, true) - (cart[key] || 0);
    if(max < 1){
      const miss = missingLabel(pk);
      toast(miss ? 'Pack indisponible — rupture : ' + miss : 'Stock disponible atteint pour ce pack', true);
      return;
    }
    cart[key] = (cart[key] || 0) + 1;
    renderCart();
    renderOrderPacks();
    toast('📦 ' + pk.name + ' ajouté à la commande');
  };
  // ajouter un pack dans une commande déjà enregistrée (modification)
  function addPackToEditing(pk){
    const ex = window.packExpand(PK + pk.id, 1);
    if(ex.error){ toast(ex.error, true); return; }
    const low = ex.lines.find(l=> l.r.stock < l.qty);
    if(low){ toast('Stock insuffisant : ' + low.r.name, true); return; }
    ex.lines.forEach(l=>{
      editingOrderItems.push({productId: l.r.p.id, ...(l.r.ci !== null ? {colorIndex: l.r.ci} : {}), code: l.r.code || '',
        name: l.r.name, price: l.unit, cost: l.r.cost, qty: l.qty, img: l.r.img || '', pack: pk.name, packId: pk.id});
    });
    toast('📦 ' + pk.name + ' ajouté à la commande');
  }

  if(FIREBASE_OK) listen();
})();
