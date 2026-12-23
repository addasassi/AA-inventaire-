/* =====================================================================
   🖼️ Photos de la commande → articles dans le panier
   On choisit les photos envoyées par la cliente ; pour chacune :
   1) même photo que dans le stock (même recadrée ou capture Facebook) :
      comparaison directe, sans Internet. Si c'est sûr → ajoutée au panier ;
   2) sinon : jusqu'à 3 propositions, l'employé choisit (rien n'est ajouté seul).
   Rien n'est enregistré ni envoyé à ZR ici : il faut toujours « Enregistrer ».
   Dépend de (index.html) : products, cart, pickerMode, loadProducts, addToCart,
   addColorToCart, setCartQty, makeCartKey, cartLineInfo, getAvailableStock,
   ensureVisionModel, getEmbeddingForImage, cosineSim, escapeHtml, toast
   ===================================================================== */
(function(){
  const G = 16, P = 48;                       // grille de comparaison / taille des vignettes du stock
  const SURE = 0.86, GAP = 0.05, MAYBE = 0.6; // sûr / écart avec le 2e / à proposer
  const MAX = 10;
  const thumbs = new Map();                   // clé → {src, px} (vignettes du stock déjà préparées)
  const embs = new Map();
  let rows = [], busy = false, token = 0;

  const load = src => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; if(!/^(data|blob):/.test(src)) i.crossOrigin = 'anonymous'; i.src = src; });
  function pixels(im, w, h, b){
    // réduction en 2 temps : évite le crénelage des petites tailles
    b = b || {x: 0, y: 0, w: im.naturalWidth || im.width, h: im.naturalHeight || im.height};
    const mid = document.createElement('canvas'); mid.width = w * 4; mid.height = h * 4;
    const mx = mid.getContext('2d'); mx.imageSmoothingQuality = 'high'; mx.drawImage(im, b.x, b.y, b.w, b.h, 0, 0, w * 4, h * 4);
    const s = mx.getImageData(0, 0, w * 4, h * 4).data, out = new Float32Array(w * h * 3);
    for(let y = 0; y < h * 4; y++) for(let x = 0; x < w * 4; x++){
      const i = (y * w * 4 + x) * 4, o = ((y >> 2) * w + (x >> 2)) * 3;
      out[o] += s[i] / 16; out[o + 1] += s[i + 1] / 16; out[o + 2] += s[i + 2] / 16;
    }
    return out;
  }
  // capture Facebook / galerie : enlève les bandes noires ou blanches unies autour de la photo
  function photoBox(im){
    const W = im.naturalWidth || im.width, H = im.naturalHeight || im.height, w = 60, h = Math.max(20, Math.round(60 * H / W));
    const px = pixels(im, w, h);
    const plain = (n, at) => { let d = 0, l = 0; for(let i = 0; i < n; i++){ const o = at(i), v = Math.max(px[o], px[o + 1], px[o + 2]), m = Math.min(px[o], px[o + 1], px[o + 2]); if(v < 38) d++; else if(m > 246) l++; } return d > n * .72 || l > n * .8; };
    const run = flags => { let best = [0, flags.length], len = 0, s = -1; flags.concat(true).forEach((f, i) => { if(!f && s < 0) s = i; if(f && s >= 0){ if(i - s > len){ len = i - s; best = [s, i]; } s = -1; } }); return len ? best : [0, flags.length]; };
    const ry = run(Array.from({length: h}, (_, y) => plain(w, x => (y * w + x) * 3)));
    const rx = run(Array.from({length: w}, (_, x) => plain(ry[1] - ry[0], y => ((y + ry[0]) * w + x) * 3)));
    const b = {x: rx[0] * W / w, y: ry[0] * H / h, w: (rx[1] - rx[0]) * W / w, h: (ry[1] - ry[0]) * H / h};
    return (b.w > W * .3 && b.h > H * .25) ? b : {x: 0, y: 0, w: W, h: H};
  }
  // ressemblance de 2 grilles : la forme ET la couleur (même photo recoloriée ≠ même article)
  function gridSim(a, b){
    const n = a.length; let ma = 0, mb = 0;
    for(let i = 0; i < n; i++){ ma += a[i]; mb += b[i]; } ma /= n; mb /= n;
    let ab = 0, aa = 0, bb = 0, d = 0;
    for(let i = 0; i < n; i++){ const x = a[i] - ma, y = b[i] - mb; ab += x * y; aa += x * x; bb += y * y; d += Math.abs(x - y); }
    return ab / (Math.sqrt(aa * bb) + 1e-6) - (d / n) / 255;
  }
  function sample(px, x0, y0, w, h){
    const o = new Float32Array(G * G * 3);
    for(let j = 0; j < G; j++) for(let i = 0; i < G; i++){
      const fx = Math.min(P - 1.001, Math.max(0, x0 + (i + .5) * w / G - .5)), fy = Math.min(P - 1.001, Math.max(0, y0 + (j + .5) * h / G - .5));
      const x = fx | 0, y = fy | 0, u = fx - x, v = fy - y;
      for(let c = 0; c < 3; c++){
        const q = (yy, xx) => px[(yy * P + xx) * 3 + c];
        o[(j * G + i) * 3 + c] = (q(y, x) * (1 - u) + q(y, x + 1) * u) * (1 - v) + (q(y + 1, x) * (1 - u) + q(y + 1, x + 1) * u) * v;
      }
    }
    return o;
  }
  // cherche la photo « small » dans « big » (photo recadrée par WhatsApp, zoom…) ; ar = largeur / hauteur
  function inside(small, sAr, big, bAr){
    const g = sample(small, 0, 0, P, P); let best = -1;
    let fw = 1, fh = bAr / sAr; if(fh > 1){ fw = 1 / fh; fh = 1; }   // plus grande fenêtre de même forme
    for(const k of [1, .92, .84, .76, .68]){
      const w = P * fw * k, h = P * fh * k; if(w < P * .4 || h < P * .4) break;
      const nx = Math.ceil((P - w) / 2.5), ny = Math.ceil((P - h) / 2.5);
      for(let a = 0; a <= nx; a++) for(let b = 0; b <= ny; b++){
        const s = gridSim(g, sample(big, nx ? (P - w) * a / nx : 0, ny ? (P - h) * b / ny : 0, w, h));
        if(s > best) best = s;
      }
    }
    return best;
  }

  function stockPhotos(){
    const l = [];
    products.forEach(p => {
      if(p.img) l.push({key: makeCartKey(p.id, null), id: p.id, ci: null, img: p.img});
      (p.colors || []).forEach((c, i) => { if(c && c.img) l.push({key: makeCartKey(p.id, i), id: p.id, ci: i, img: c.img}); });
    });
    return l;
  }
  const tick = () => new Promise(r => setTimeout(r));
  async function prepareStock(list, say){
    for(let i = 0; i < list.length; i++){
      const s = list[i], old = thumbs.get(s.key);
      if(old && old.src === s.img) continue;
      try{ const im = await load(s.img); thumbs.set(s.key, {src: s.img, px: pixels(im, P, P), ar: im.naturalWidth / im.naturalHeight}); embs.delete(s.key); }
      catch(e){ thumbs.delete(s.key); }
      if(i % 12 === 0){ say('Préparation du stock ' + (i + 1) + '/' + list.length + '…'); await tick(); }
    }
  }
  async function match(im, box, list){
    const q = pixels(im, P, P, box), ar = box.w / box.h, res = [];
    let n = 0;
    for(const s of list){
      const t = thumbs.get(s.key); if(!t) continue;
      res.push({key: s.key, id: s.id, ci: s.ci, img: s.img, sim: Math.max(inside(q, ar, t.px, t.ar), inside(t.px, t.ar, q, ar))});
      if(++n % 25 === 0) await tick();
    }
    return res.sort((a, b) => b.sim - a.sim);
  }
  // photo différente du même modèle : reconnaissance IA déjà utilisée par la recherche visuelle → propositions seulement
  async function matchAi(im, box, list, say){
    say('Recherche des modèles ressemblants…');
    const model = await ensureVisionModel();
    const cv = document.createElement('canvas'); cv.width = cv.height = 224; cv.getContext('2d').drawImage(im, box.x, box.y, box.w, box.h, 0, 0, 224, 224);
    const qe = await getEmbeddingForImage(cv, model), best = new Map();
    let n = 0;
    for(const s of list){
      let e = embs.get(s.key);
      if(!e){ try{ e = await getEmbeddingForImage(await load(s.img), model); embs.set(s.key, e); }catch(x){ continue; } }
      const sim = cosineSim(qe, e), b = best.get(s.id);
      if(!b || sim > b.sim) best.set(s.id, Object.assign({}, s, {sim}));
      if(++n % 8 === 0){ say('Recherche des modèles ressemblants ' + n + '/' + list.length + '…'); await tick(); }
    }
    return [...best.values()].filter(x => x.sim >= .45).sort((a, b) => b.sim - a.sim).slice(0, 3);
  }

  // sûr : très proche, et nettement devant le 2e (deux couleurs qui se ressemblent → on demande)
  const isSure = m => { const a = m[0] ? m[0].sim : 0, g = a - (m[1] ? m[1].sim : 0); return (a >= SURE && g >= GAP) || (a >= .8 && g >= .12); };
  const inCart = k => Number(cart[k]) || 0;
  function pick(r, c){
    const edit = pickerMode === 'editOrder';
    if(r.sel && !edit){ const k = r.sel; r.sel = null; if(inCart(k)) setCartQty(k, -1); if(k === c.key) return; }
    const before = inCart(c.key);
    if(c.ci === null) addToCart(c.id); else addColorToCart(c.id, c.ci);
    if(edit || inCart(c.key) > before) r.sel = c.key;
  }

  function render(){
    const w = document.getElementById('op-rows'); if(!w) return;
    w.innerHTML = rows.map((r, i) => {
      const st = r.state === 'wait' ? '⏳ Analyse…' : r.sel ? '✅ Dans le panier' : r.sure ? '⚠️ Trouvé, mais en rupture de stock'
        : r.cands.length ? '👉 Choisissez le bon modèle' : '❌ Introuvable : ajoutez-le depuis les catégories';
      return `<div class="opx-row ${r.sel ? 'ok' : ''}"><img class="opx-q" src="${r.url}" alt=""><div class="opx-main"><div class="opx-st">${st}</div><div class="opx-c">` +
        r.cands.map((c, j) => {
          const inf = cartLineInfo(c.key) || {name: '', price: 0}, stock = getAvailableStock(c.id, c.ci);
          return `<button type="button" class="${r.sel === c.key ? 'on' : ''}" data-r="${i}" data-c="${j}" ${stock <= 0 && r.sel !== c.key ? 'disabled' : ''}><img src="${escapeHtml(c.img)}" alt=""><b>${escapeHtml(inf.name)}</b><small>${stock > 0 ? Number(inf.price).toFixed(0) + ' DA' : 'Rupture'}</small></button>`;
        }).join('') + '</div></div></div>';
    }).join('');
    w.querySelectorAll('button[data-r]').forEach(b => b.onclick = () => { const r = rows[+b.dataset.r]; pick(r, r.cands[+b.dataset.c]); render(); });
  }
  function reset(){ token++; rows.forEach(r => URL.revokeObjectURL(r.url)); rows = []; busy = false; render(); const s = document.getElementById('op-status'); if(s) s.textContent = ''; const b = document.getElementById('op-btn'); if(b) b.disabled = false; }

  async function run(files){
    if(busy || !files.length) return;
    const my = ++token, live = () => my === token;
    busy = true;
    const btn = document.getElementById('op-btn'), stEl = document.getElementById('op-status');
    const say = t => { if(live()) stEl.textContent = t; };
    btn.disabled = true;
    const fresh = files.slice(0, MAX).map(f => ({url: URL.createObjectURL(f), state: 'wait', cands: [], sel: null, sure: false}));
    rows = rows.concat(fresh); render();
    try{
      if(!products.length) await loadProducts();
      const list = stockPhotos();
      await prepareStock(list, say);
      for(let i = 0; i < fresh.length; i++){
        if(!live()) return;
        const r = fresh[i]; say('Photo ' + (i + 1) + '/' + fresh.length + '…');
        try{
          const im = await load(r.url), box = photoBox(im), m = await match(im, box, list);
          if(!live()) return;
          const top = m[0];
          r.cands = m.filter(x => x.sim >= MAYBE).slice(0, 3);
          r.sure = isSure(m);
          if(r.sure) r.cands = [top];
          else{
            try{ const ai = await matchAi(im, box, list, say); if(!live()) return; ai.forEach(a => { if(r.cands.length < 3 && !r.cands.some(c => c.key === a.key)) r.cands.push(a); }); }catch(e){ /* hors ligne : on garde la comparaison directe */ }
          }
          if(!live()) return;
          if(r.sure && getAvailableStock(top.id, top.ci) > 0) pick(r, top);
        }catch(e){ console.warn('photo commande', e); }
        r.state = 'done'; render();
      }
      const ok = fresh.filter(r => r.sel).length, left = fresh.length - ok;
      say(ok + ' article' + (ok > 1 ? 's' : '') + ' ajouté' + (ok > 1 ? 's' : '') + (left ? ' · ' + left + ' à choisir' : '') + (files.length > MAX ? ' · ' + MAX + ' photos maximum à la fois' : '') + '. Vérifiez avant d\'enregistrer.');
    }catch(e){ console.error(e); say('Erreur pendant l\'analyse : réessayez.'); }
    finally{ if(live()){ busy = false; btn.disabled = false; } }
  }

  function install(){
    const folders = document.getElementById('orderCatFolders'); if(!folders || document.getElementById('op-box')) return;
    const box = document.createElement('div'); box.id = 'op-box';
    box.innerHTML = '<button type="button" id="op-btn">🖼️ Photos de la commande<small>Les articles s\'ajoutent tout seuls au panier</small></button><input type="file" id="op-file" accept="image/*" multiple hidden><div id="op-status" role="status"></div><div id="op-rows"></div>';
    folders.insertAdjacentElement('beforebegin', box);
    const fi = document.getElementById('op-file');
    document.getElementById('op-btn').onclick = () => fi.click();
    fi.onchange = () => { const f = [...(fi.files || [])]; fi.value = ''; run(f); };
    const st = document.createElement('style');
    st.textContent = `#op-box{margin:10px 0 16px;}
      #op-btn{width:100%;border:0;border-radius:16px;padding:14px;font:inherit;font-size:16px;font-weight:800;color:#fff;background:#a83d8d;cursor:pointer;}
      #op-btn small{display:block;font-size:12.5px;font-weight:600;margin-top:2px;} #op-btn:disabled{opacity:.6;}
      #op-status{font-size:13.5px;margin:8px 2px;min-height:18px;}
      .opx-row{display:flex;gap:10px;padding:10px;margin-bottom:8px;border-radius:14px;background:var(--card,#fff);border:1.5px solid rgba(128,128,128,.3);}
      .opx-row.ok{border-color:#1f9d55;}
      .opx-q{width:72px;height:104px;object-fit:cover;border-radius:10px;flex:none;} .opx-main{flex:1;min-width:0;}
      .opx-st{font-size:13.5px;font-weight:800;margin-bottom:6px;} .opx-c{display:flex;gap:8px;}
      .opx-c button{flex:1 1 0;max-width:110px;min-width:0;border:2px solid transparent;border-radius:10px;padding:3px;background:rgba(128,128,128,.13);color:inherit;font:inherit;text-align:left;cursor:pointer;}
      .opx-c button.on{border-color:#1f9d55;} .opx-c button:disabled{opacity:.5;}
      .opx-c img{width:100%;height:76px;object-fit:cover;border-radius:7px;display:block;}
      .opx-c b{display:block;font-size:12px;line-height:1.25;margin-top:3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;} .opx-c small{font-size:12px;}`;
    document.head.appendChild(st);
    // commande enregistrée ou annulée → on repart à zéro
    const home = window.showOrdersHome;
    if(typeof home === 'function') window.showOrdersHome = function(){ reset(); return home.apply(this, arguments); };
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install); else install();
  window.orderPhotos = {run, reset, _match: async (url) => { const im = await load(url), l = stockPhotos(); await prepareStock(l, () => {}); const b = photoBox(im); const m = await match(im, b, l); return {box: b, sure: isSure(m), top: m.slice(0, 3).map(x => [x.key, +x.sim.toFixed(3)])}; }};
})();
