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

  const st2 = document.createElement('style');
  st2.textContent = `
  .pc-model{background:var(--card,#fff);border:1px solid var(--line,#ddd);border-radius:14px;padding:10px;margin-bottom:12px;}
  .pc-model h4{margin:0 0 8px;font-size:14.5px;display:flex;align-items:center;gap:8px;}
  .pc-model h4 .ok{margin-left:auto;font-size:12px;color:#1f7a45;}
  .pc-model h4 .need{margin-left:auto;font-size:12px;color:var(--danger,#a4483f);}
  .pc-opts{display:flex;gap:8px;overflow-x:auto;padding-bottom:4px;}
  .pc-opt{flex:0 0 92px;border:2px solid transparent;border-radius:12px;overflow:hidden;background:var(--cream,#f6efe9);position:relative;cursor:pointer;}
  .pc-opt img{width:100%;aspect-ratio:1;object-fit:cover;display:block;}
  .pc-opt .t{font-size:11px;font-weight:700;padding:4px 5px 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
  .pc-opt .s{font-size:10.5px;padding:0 5px 5px;opacity:.7;}
  .pc-opt.on{border-color:#7b2ff7;box-shadow:0 0 0 2px rgba(123,47,247,.25);}
  .pc-opt.on::after{content:"✓";position:absolute;top:5px;right:5px;width:22px;height:22px;border-radius:50%;background:#7b2ff7;color:#fff;font-weight:900;font-size:13px;display:flex;align-items:center;justify-content:center;}
  .pc-foot{position:sticky;bottom:0;background:var(--cream,#f6efe9);padding:10px 0 4px;display:flex;gap:10px;align-items:center;}
  .pc-foot .pr{font-weight:800;font-size:17px;flex:1;}
  .pc-foot button{flex:1.4;}
  `;
  document.head.appendChild(st2);

  /* ---------- outils ---------- */
  const esc = s => (typeof escapeHtml === 'function') ? escapeHtml(String(s == null ? '' : s)) : String(s == null ? '' : s);
  const money = n => (Math.round(Number(n) || 0)).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ');
  const isAdmin = () => !!(currentUser && currentUser.role === 'admin');
  const ph = () => (typeof placeholderImg === 'function') ? placeholderImg() : '';
  const findPack = id => packs.find(x=> x.id === id);

  // un pack = une liste de MODÈLES (chaque modèle une seule fois) ; la couleur se choisit à la commande
  function packModelIds(pk){
    const seen = new Set(), out = [];
    (pk.items || []).forEach(it=>{ if(it && it.productId && !seen.has(it.productId)){ seen.add(it.productId); out.push(it.productId); } });
    return out;
  }
  // les pièces d'un modèle : photo de vitrine (ci = null) + chaque couleur
  function pieceOf(p, ci){
    const c = ci === null ? null : (p.colors || [])[ci];
    if(ci !== null && !c) return null;
    const price = c && c.price != null && c.price !== '' ? c.price : p.price;
    const cost = c && c.cost != null ? c.cost : (p.cost || 0);
    return {p, ci, c,
      name: ci !== null ? colorLabel(p.name, ci) : p.name,
      cname: (c ? c.name : p.colorName) || '',
      img: (c ? c.img : p.img) || p.img || '',
      stock: Math.max(0, Number(c ? c.qty : p.qty) || 0),
      price: Number(price) || 0, cost: Number(cost) || 0,
      code: (c ? c.code : p.code) || '',
      lightKey: c ? String(c.code || (p.id + '-' + (ci + 1))) : String(p.code || (p.id + '-0'))};
  }
  function piecesOf(p){
    const out = [pieceOf(p, null)];
    (p.colors || []).forEach((c, i)=>{ if(c) out.push(pieceOf(p, i)); });
    return out.filter(Boolean);
  }
  function modelsOf(pk){
    return packModelIds(pk).map(id=> products.find(x=> x.id === id) || null);
  }
  const modelStock = p => piecesOf(p).reduce((t, x)=> t + x.stock, 0);
  function priceRange(p){
    const ps = piecesOf(p).map(x=> x.price);
    return {min: Math.min(...ps), max: Math.max(...ps)};
  }
  function normalPrice(pk){
    return modelsOf(pk).reduce((t, p)=> t + (p ? priceRange(p).min : 0), 0);
  }

  /* ---------- clés du panier : pack::<id>::<choix> (choix = v ou n° de couleur, par modèle) ---------- */
  const enc = ci => ci === null ? 'v' : String(ci);
  const dec = s => s === 'v' ? null : parseInt(s, 10);
  function makePackKey(pk, choices){ return PK + pk.id + '::' + choices.map(enc).join(','); }
  function parsePackKey(key){
    const rest = key.slice(PK.length), i = rest.indexOf('::');
    const id = i < 0 ? rest : rest.slice(0, i);
    const choices = i < 0 ? [] : rest.slice(i + 2).split(',').filter(x=> x !== '').map(dec);
    return {id, choices};
  }
  // pack + choix → pièces réelles (null si un modèle / une couleur n'existe plus)
  function chosenPieces(key){
    const {id, choices} = parsePackKey(key);
    const pk = findPack(id);
    if(!pk) return {pk: null, pieces: null};
    const models = modelsOf(pk);
    if(models.some(p=> !p) || choices.length !== models.length) return {pk, pieces: null};
    const pieces = models.map((p, k)=> pieceOf(p, choices[k]));
    return {pk, pieces: pieces.some(x=> !x) ? null : pieces};
  }

  /* ---------- panier : ce qui est déjà pris ---------- */
  function heldByPacks(productId, ci, exceptKey){
    let n = 0;
    Object.keys(cart || {}).forEach(k=>{
      if(!k.startsWith(PK) || k === exceptKey) return;
      const {pieces} = chosenPieces(k); if(!pieces) return;
      pieces.forEach(x=>{ if(x.p.id === productId && x.ci === (ci ?? null)) n += (cart[k] || 0); });
    });
    return n;
  }
  const heldDirect = (productId, ci)=> cart[makeCartKey(productId, ci)] || 0;
  const freeOf = (x, exceptKey)=> x.stock - heldDirect(x.p.id, x.ci) - heldByPacks(x.p.id, x.ci, exceptKey);
  // combien de packs possibles avec le stock (chaque modèle : toutes couleurs confondues)
  function packMax(pk){
    const models = modelsOf(pk);
    if(!models.length || models.some(p=> !p)) return 0;
    return Math.min(...models.map(modelStock));
  }
  function missingLabel(pk){
    const models = modelsOf(pk);
    if(models.some(p=> !p)) return 'modèle supprimé';
    return models.filter(p=> modelStock(p) <= 0).map(p=> p.name).join(', ');
  }

  window.packHeld = (productId, ci)=> heldByPacks(productId, ci === undefined ? null : ci, null);
  window.isPackKey = k => typeof k === 'string' && k.startsWith(PK);
  window.packCartInfo = key=>{
    const {pk, pieces} = chosenPieces(key);
    if(!pk) return {name: '📦 Pack supprimé', price: 0, img: '', productId: null, colorIndex: null};
    return {
      name: '📦 ' + pk.name, price: Number(pk.price) || 0, img: pk.img || (pieces && pieces[0] && pieces[0].img) || '',
      detail: pieces ? pieces.map(x=> x.name + (x.cname ? ' (' + x.cname + ')' : '')).join(' + ') : '⚠️ modèle ou couleur supprimé',
      productId: null, colorIndex: null, isPack: true
    };
  };
  window.packSetQty = (key, delta)=>{
    const cur = cart[key] || 0;
    if(delta > 0){
      const {pk, pieces} = chosenPieces(key);
      if(!pk || !pieces){ toast('Ce pack a changé — retirez-le et ajoutez-le à nouveau', true); return; }
      const low = pieces.find(x=> freeOf(x, key) - cur < 1);
      if(low){ toast('Stock insuffisant : ' + low.name, true); return; }
    }
    const next = Math.max(0, cur + delta);
    if(next === 0) delete cart[key]; else cart[key] = next;
    renderCart();
    if(window.orderPacksOpen) renderOrderPacks();
  };
  // pack + couleurs choisies → lignes de commande, prix du pack réparti selon le prix normal des pièces
  function splitPrice(pk, pieces){
    const price = Number(pk.price) || 0;
    const W = pieces.reduce((t, x)=> t + x.price, 0);
    let rest = price;
    return pieces.map((x, i)=>{
      const share = i === pieces.length - 1 ? rest : Math.round(W > 0 ? price * x.price / W : price / pieces.length);
      rest -= share;
      return share;
    });
  }
  window.packExpand = (key, n)=>{
    const {pk, pieces} = chosenPieces(key);
    if(!pk) return {error: 'Un pack de la commande a été supprimé'};
    if(!pieces) return {error: 'Le pack « ' + pk.name + ' » a changé (modèle ou couleur supprimé)'};
    const shares = splitPrice(pk, pieces);
    return {pack: pk, total: (Number(pk.price) || 0) * n,
      lines: pieces.map((x, i)=> ({r: x, qty: n, unit: shares[i]}))};
  };

  /* ---------- Firestore ---------- */
  function listen(){
    if(!FIREBASE_OK || !db) return;
    db.collection('meta').doc('packs').onSnapshot(d=>{
      packs = (d.exists && Array.isArray(d.data().list)) ? d.data().list : [];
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
  // pour le catalogue client : chaque pack = ses modèles (le catalogue montre leurs couleurs en stock)
  window.packsLight = ()=> packs.map(pk=> ({id: pk.id, n: pk.name, p: Number(pk.price) || 0, o: pk.order || 0, m: packModelIds(pk)}));

  function refreshAll(){
    const pg = document.getElementById('packsModal');
    if(pg && pg.classList.contains('show')) renderPacksPage();
    if(window.orderPacksOpen && document.getElementById('orderCatProducts') && document.getElementById('orderCatProducts').style.display !== 'none') renderOrderPacks();
    const cf = document.getElementById('catFolders');
    if(cf && cf.style.display !== 'none' && typeof renderCatFolders === 'function' && document.getElementById('view-liste').classList.contains('active')) renderCatFolders();
    const of = document.getElementById('orderCatFolders');
    if(of && of.style.display !== 'none' && document.getElementById('orderBuilder') && document.getElementById('orderBuilder').style.display !== 'none') renderOrderCatFolders();
  }

  /* ---------- couverture d'un pack ---------- */
  function modelCover(p){
    if(!p) return '';
    const v = typeof vitrineView === 'function' ? vitrineView(p) : null;
    return (v && v.img) || p.img || '';
  }
  function coverHtml(pk){
    if(pk.img) return `<div class="pk-cover one"><img src="${pk.img}"></div>`;
    const imgs = modelsOf(pk).map(modelCover).filter(Boolean).slice(0, 4);
    if(!imgs.length) return `<div class="pk-cover one"><img src="${ph()}"></div>`;
    if(imgs.length === 1) return `<div class="pk-cover one"><img src="${imgs[0]}"></div>`;
    if(imgs.length === 3) imgs.push(imgs[0]);
    return `<div class="pk-cover">${imgs.map(s=> `<img src="${s}">`).join('')}</div>`;
  }
  function partsText(pk){
    return modelsOf(pk).map(p=> p ? esc(p.name) : '<b style="color:var(--danger)">modèle supprimé</b>').join(' + ');
  }

  /* ---------- Inventaire : page Packs ---------- */
  window.packsCount = ()=> packs.length;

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
        <div class="pk-field"><label>Nom du pack</label><input type="text" id="pe-name" placeholder="ex : Pack pyjama + nuisette"></div>
        <div class="pk-field"><label>Prix du pack (DA)</label><input type="number" id="pe-price" inputmode="numeric" placeholder="ex : 3500"></div>
        <div class="pk-field"><label>Photo du pack (facultatif)</label>
          <div class="pk-photo"><img id="pe-img"><label class="btn">📷 Choisir<input type="file" accept="image/*" id="pe-file" style="display:none"></label><button id="pe-img-del" type="button">Retirer</button></div>
          <div style="font-size:12px;opacity:.7;margin-top:4px;">Sans photo, le catalogue montre les photos des modèles.</div>
        </div>
        <div class="pk-field"><label>Modèles du pack</label>
          <div style="font-size:12px;opacity:.7;margin:-2px 0 8px;">La couleur de chaque modèle se choisit au moment de la commande.</div>
          <div id="pe-parts"></div>
          <button class="pk-add" type="button" onclick="openPackPicker()">+ Ajouter un modèle</button>
          <div class="pk-sum" id="pe-sum"></div>
        </div>
        <div class="pk-save"><button class="btn-secondary" type="button" onclick="closePackEditor()">Annuler</button><button class="btn-primary" type="button" id="pe-save">Enregistrer</button></div>
      </div>`;
    document.body.appendChild(e);

    const k = document.createElement('div');
    k.id = 'packPickModal'; k.className = 'pk-overlay'; k.style.zIndex = 9010;
    k.innerHTML = `<div class="pk-head"><button onclick="document.getElementById('packPickModal').classList.remove('show')">←</button><h3>Choisir les modèles</h3><button onclick="document.getElementById('packPickModal').classList.remove('show')">OK</button></div>
      <div class="pk-body"><div class="pk-field"><input type="text" id="pp-search" placeholder="🔍 Rechercher un modèle"></div><div class="pk-chips" id="pp-chips"></div><div class="pk-grid" id="pp-grid"></div></div>`;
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
      wrap.innerHTML = `<div class="pk-empty">Aucun pack pour le moment.${isAdmin() ? '<br>Appuyez sur <b>+ Nouveau</b> pour créer un pack (ex : pyjama + nuisette à prix spécial).' : ''}</div>`;
      return;
    }
    wrap.innerHTML = packs.map(pk=>{
      const max = packMax(pk), normal = normalPrice(pk);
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
    edit.models = pk ? packModelIds(pk) : [];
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
    wrap.innerHTML = edit.models.length ? edit.models.map((id, i)=>{
      const p = products.find(x=> x.id === id);
      if(!p) return `<div class="pk-row"><img src="${ph()}"><div class="nm">Modèle supprimé<small class="bad">à retirer du pack</small></div><div class="pk-qty"><button onclick="packEditRemove(${i})">✕</button></div></div>`;
      const st = modelStock(p), pr = priceRange(p), nc = piecesOf(p).filter(x=> x.stock > 0).length;
      return `<div class="pk-row"><img src="${modelCover(p) || ph()}"><div class="nm">${esc(p.name)}<small class="${st <= 0 ? 'bad' : ''}">${pr.min === pr.max ? money(pr.min) : money(pr.min) + '–' + money(pr.max)} DA · ${st} en stock · ${nc} couleur${nc > 1 ? 's' : ''} dispo</small></div>
        <div class="pk-qty"><button onclick="packEditRemove(${i})">✕</button></div></div>`;
    }).join('') : '<div style="font-size:13px;opacity:.7;margin-bottom:8px;">Aucun modèle : ajoutez les modèles qui composent le pack.</div>';
    const normal = edit.models.reduce((t, id)=>{ const p = products.find(x=> x.id === id); return t + (p ? priceRange(p).min : 0); }, 0);
    document.getElementById('pe-sum').innerHTML = edit.models.length ? `Prix normal des modèles : <b>${money(normal)} DA</b>` : '';
  }
  window.packEditRemove = i=>{ if(!edit) return; edit.models.splice(i, 1); renderEditor(); };
  async function saveEditor(){
    if(!edit) return;
    const name = document.getElementById('pe-name').value.trim();
    const price = parseFloat(document.getElementById('pe-price').value);
    if(!name){ toast('Donnez un nom au pack', true); return; }
    if(!(price > 0)){ toast('Entrez le prix du pack', true); return; }
    if(edit.models.length < 2){ toast('Un pack doit contenir au moins 2 modèles', true); return; }
    if(edit.models.some(id=> !products.find(x=> x.id === id))){ toast('Retirez d\'abord le modèle supprimé', true); return; }
    const btn = document.getElementById('pe-save'); btn.disabled = true; const old = btn.textContent; btn.textContent = '⏳…';
    try{
      if(edit.newFull && FIREBASE_OK){
        try{
          const id = 'ph' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
          await withTimeout(db.collection('photos').doc(id).set({d: edit.newFull, at: Date.now()}), 30000);
          edit.imgId = id; edit.imgTh = imgFnv(edit.img);
        }catch(e){ /* la miniature suffit */ }
      }
      const pk = {id: edit.id, name, price, order: edit.order || 0, items: edit.models.map(id=> ({productId: id}))};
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

  /* ---------- Choix des modèles (toucher = ajouter / retirer) ---------- */
  let pickCat = null;
  window.openPackPicker = ()=>{
    if(!pickCat) pickCat = (CATS && CATS[0]) || null;
    document.getElementById('pp-search').value = '';
    document.getElementById('packPickModal').classList.add('show');
    renderPicker();
  };
  function renderPicker(){
    const s = (document.getElementById('pp-search').value || '').trim().toLowerCase();
    document.getElementById('pp-chips').innerHTML = s ? '' : (CATS || []).map(c=> `<button class="${c === pickCat ? 'on' : ''}" onclick="packPickCat(this.dataset.c)" data-c="${esc(c)}">${esc(c)}</button>`).join('');
    let list = products.filter(Boolean);
    if(s) list = list.filter(p=> (p.name + ' ' + (p.code || '') + ' ' + (p.colors || []).map(c=> c ? (c.name || '') + ' ' + (c.code || '') : '').join(' ')).toLowerCase().includes(s));
    else list = list.filter(p=> p.cat === pickCat);
    list = list.slice().sort((a, b)=> (b.order || 0) - (a.order || 0));
    const grid = document.getElementById('pp-grid');
    grid.innerHTML = list.length ? list.map(p=>{
      const on = edit && edit.models.includes(p.id), st = modelStock(p);
      return `<div class="pk-piece ${st <= 0 ? 'out' : ''}" onclick="packPickModel('${p.id}')" style="${on ? 'outline:3px solid #7b2ff7;outline-offset:-3px;' : ''}">
        <img src="${modelCover(p) || ph()}" loading="lazy">${on ? '<span class="b" style="background:#7b2ff7">✓</span>' : ''}
        <div class="t">${esc(p.name)}</div><div class="s">${st} en stock</div></div>`;
    }).join('') : '<div class="pk-empty" style="grid-column:1/-1">Aucun modèle</div>';
  }
  window.packPickCat = c=>{ pickCat = c; renderPicker(); };
  window.packPickModel = productId=>{
    if(!edit) return;
    const i = edit.models.indexOf(productId);
    const p = products.find(x=> x.id === productId);
    if(i >= 0){ edit.models.splice(i, 1); toast('Retiré : ' + (p ? p.name : '')); }
    else { edit.models.push(productId); toast('Ajouté : ' + (p ? p.name : '')); }
    renderPicker(); renderEditor();
  };

  /* ---------- Commande : dossier Packs ---------- */
  window.orderPacksOpen = false;
  window.packsOrderFolder = ()=>{
    if(!packs.length) return '';
    const withImg = packs.find(pk=> pk.img);
    const thumb = (withImg && withImg.img) || modelCover(modelsOf(packs[0]).find(Boolean)) || ph();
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
      const inCart = Object.keys(cart).filter(k=> k.startsWith(PK + pk.id + '::')).reduce((t, k)=> t + (cart[k] || 0), 0);
      const max = packMax(pk), out = max <= 0;
      const pill = out ? '<div class="op-stock zero">Indisponible</div>' : `<div class="op-stock ${max <= 2 ? 'low' : 'ok'}">${max} dispo</div>`;
      const cover = pk.img || modelCover(modelsOf(pk).find(Boolean)) || ph();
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

  /* ---------- Choix des couleurs du pack (à la commande) ---------- */
  let choose = null;   // {pk, sel: [ci par modèle]}
  function ensureChooser(){
    if(document.getElementById('packChooseModal')) return;
    const d = document.createElement('div');
    d.id = 'packChooseModal'; d.className = 'pk-overlay'; d.style.zIndex = 9020;
    d.innerHTML = `<div class="pk-head"><button onclick="closePackChooser()">←</button><h3 id="pc-title">Pack</h3></div>
      <div class="pk-body"><div style="font-size:13px;opacity:.8;margin-bottom:10px;">Choisissez la couleur de chaque modèle :</div><div id="pc-list"></div>
      <div class="pc-foot"><div class="pr" id="pc-price"></div><button class="btn-primary" id="pc-add" type="button">Ajouter</button></div></div>`;
    document.body.appendChild(d);
    document.getElementById('pc-add').addEventListener('click', confirmChooser);
  }
  window.closePackChooser = ()=>{ const d = document.getElementById('packChooseModal'); if(d) d.classList.remove('show'); choose = null; };
  const editMode = ()=> typeof pickerMode !== 'undefined' && pickerMode === 'editOrder';
  // stock libre d'une pièce : en commande nouvelle on retire ce qui est déjà dans le panier
  const freeNow = x=> editMode() ? x.stock : freeOf(x, null);
  function renderChooser(){
    if(!choose) return;
    const models = modelsOf(choose.pk);
    document.getElementById('pc-title').textContent = '📦 ' + choose.pk.name;
    document.getElementById('pc-price').textContent = money(choose.pk.price) + ' DA';
    document.getElementById('pc-list').innerHTML = models.map((p, k)=>{
      const opts = piecesOf(p).filter(x=> freeNow(x) > 0);
      const chosen = choose.sel[k] !== undefined;
      return `<div class="pc-model"><h4>${esc(p.name)}${chosen ? '<span class="ok">✓ choisi</span>' : '<span class="need">à choisir</span>'}</h4>
        <div class="pc-opts">${opts.length ? opts.map(x=> `<div class="pc-opt ${chosen && choose.sel[k] === x.ci ? 'on' : ''}" onclick="packChoose(${k}, ${x.ci === null ? 'null' : x.ci})">
          <img src="${x.img || ph()}" loading="lazy"><div class="t">${esc(x.cname || (x.ci === null ? 'Vitrine' : '#' + (x.ci + 1)))}</div><div class="s">${freeNow(x)} en stock</div></div>`).join('')
          : '<div style="font-size:13px;color:var(--danger,#a4483f);font-weight:700;">Rupture de stock</div>'}</div></div>`;
    }).join('');
    const ready = models.every((p, k)=> choose.sel[k] !== undefined);
    const btn = document.getElementById('pc-add');
    btn.disabled = !ready; btn.style.opacity = ready ? '' : '.5';
  }
  window.packChoose = (k, ci)=>{ if(!choose) return; choose.sel[k] = ci; renderChooser(); };
  window.addPackToCart = id=>{
    const pk = findPack(id); if(!pk) return;
    const models = modelsOf(pk);
    if(models.some(p=> !p)){ toast('Ce pack contient un modèle supprimé — modifiez le pack', true); return; }
    const sel = [];
    for(let k = 0; k < models.length; k++){
      const opts = piecesOf(models[k]).filter(x=> freeNow(x) > 0);
      if(!opts.length){ toast('Pack indisponible — rupture : ' + models[k].name, true); return; }
      if(opts.length === 1) sel[k] = opts[0].ci;   // une seule couleur : déjà choisie
    }
    ensureChooser();
    choose = {pk, sel};
    document.getElementById('packChooseModal').classList.add('show');
    renderChooser();
  };
  function confirmChooser(){
    if(!choose) return;
    const pk = choose.pk, models = modelsOf(pk);
    if(!models.every((p, k)=> choose.sel[k] !== undefined)){ toast('Choisissez une couleur pour chaque modèle', true); return; }
    const key = makePackKey(pk, models.map((p, k)=> choose.sel[k]));
    if(editMode()){
      const ex = window.packExpand(key, 1);
      if(ex.error){ toast(ex.error, true); return; }
      const low = ex.lines.find(l=> l.r.stock < 1);
      if(low){ toast('Stock insuffisant : ' + low.r.name, true); return; }
      ex.lines.forEach(l=>{
        editingOrderItems.push({productId: l.r.p.id, ...(l.r.ci !== null ? {colorIndex: l.r.ci} : {}), code: l.r.code || '',
          name: l.r.name, price: l.unit, cost: l.r.cost, qty: 1, img: l.r.img || '', pack: pk.name, packId: pk.id});
      });
    } else {
      const {pieces} = chosenPieces(key);
      const low = pieces && pieces.find(x=> freeOf(x, key) - (cart[key] || 0) < 1);
      if(!pieces || low){ toast('Stock insuffisant : ' + (low ? low.name : pk.name), true); return; }
      cart[key] = (cart[key] || 0) + 1;
      renderCart();
      renderOrderPacks();
    }
    closePackChooser();
    toast('📦 ' + pk.name + ' ajouté à la commande');
  }

  if(FIREBASE_OK) listen();
})();
