/* =====================================================================
   🖼️ Photos de la commande → articles dans le panier
   On choisit les photos envoyées par la cliente ; pour chacune :
   1) même photo que dans le stock (même recadrée ou capture Facebook) :
      comparaison directe, sans Internet. Si c'est sûr → ajoutée au panier ;
   2) sinon : jusqu'à 3 propositions, l'employé choisit (rien n'est ajouté seul).
   Capture d'écran WhatsApp entière : chaque photo de la capture est traitée à part, et le
   texte (téléphone, adresse, nom) est lu puis analysé comme un message collé.
   Rien n'est enregistré ni envoyé à ZR ici : il faut toujours « Enregistrer ».
   Dépend de (index.html) : products, cart, pickerMode, loadProducts, addToCart,
   addColorToCart, setCartQty, makeCartKey, cartLineInfo, getAvailableStock,
   ensureVisionModel, getEmbeddingForImage, cosineSim, escapeHtml, toast
   ===================================================================== */
(function(){
  const G = 16, P = 48;                       // grille de comparaison / taille des vignettes du stock
  const SURE = 0.86, GAP = 0.05, MAYBE = 0.6; // sûr / écart avec le 2e / à proposer
  const MAX = 20;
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
  function sample(px, x0, y0, w, h, G){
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
  function inside(small, sAr, big, bAr, fast){
    const n = fast ? 8 : G, step = fast ? 5 : 2.5, g = sample(small, 0, 0, P, P, n); let best = -1;
    let fw = 1, fh = bAr / sAr; if(fh > 1){ fw = 1 / fh; fh = 1; }   // plus grande fenêtre de même forme
    let at = null;
    const tryAt = (k, x, y, sx) => {
      const w = P * fw * k * sx, h = P * fh * k; if(w < P * .3 || h < P * .3 || w > P || h > P) return false;
      x = Math.max(0, Math.min(P - w, x)); y = Math.max(0, Math.min(P - h, y));
      const s = gridSim(g, sample(big, x, y, w, h, n)); if(s <= best) return false; best = s; at = [k, x, y, sx]; return true;
    };
    for(const k of fast ? [1, .84, .7] : [1, .92, .84, .76, .68]){
      const w = P * fw * k, h = P * fh * k, nx = Math.ceil((P - w) / step), ny = Math.ceil((P - h) / step);
      for(let a = 0; a <= nx; a++) for(let b = 0; b <= ny; b++) tryAt(k, nx ? (P - w) * a / nx : 0, ny ? (P - h) * b / ny : 0, 1);
    }
    // ajustement fin autour de la meilleure position
    if(!fast && at && best > .45) for(let d = 1.6, dk = .05; d > .15; d /= 2, dk /= 2) for(let t = 0, go = true; go && t < 8; t++){
      go = false; const [k, x, y, sx] = at;
      for(const [a, b, c, e] of [[d, 0, 0, 0], [-d, 0, 0, 0], [0, d, 0, 0], [0, -d, 0, 0], [0, 0, dk, 0], [0, 0, -dk, 0], [-d, -d, dk, 0], [d, d, -dk, 0], [0, 0, 0, dk], [0, 0, 0, -dk]]) if(tryAt(k + c, x + a, y + b, sx + e)) go = true;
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
  // vignettes gardées sur le téléphone (IndexedDB) : la préparation du stock ne se fait qu'une fois par photo
  const sig = t => { let h = t.length; const k = Math.max(1, Math.floor(t.length / 400)); for(let i = 0; i < t.length; i += k) h = (h * 31 + t.charCodeAt(i)) | 0; return h; };
  let dbP = null;
  const idb = () => dbP || (dbP = new Promise(ok => { try{ const q = indexedDB.open('orderPhotos', 1); q.onupgradeneeded = () => q.result.createObjectStore('t'); q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); }catch(e){ ok(null); } }));
  let restored = null;
  const restore = () => restored || (restored = (async () => {
    const d = await idb(); if(!d) return;
    await new Promise(ok => { try{ const o = d.transaction('t').objectStore('t'), k = o.getAllKeys(), v = o.getAll(); v.onsuccess = () => { k.result.forEach((x, i) => { if(!thumbs.has(x)) thumbs.set(x, v.result[i]); }); ok(); }; v.onerror = () => ok(); }catch(e){ ok(); } });
  })());
  async function small(src){
    if(window.createImageBitmap && /^data:/.test(src)){
      try{ // décodage hors du fil principal : l'écran ne se bloque pas
        const bin = atob(src.slice(src.indexOf(',') + 1)), u = new Uint8Array(bin.length); for(let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        const bm = await createImageBitmap(new Blob([u])); const r = {px: Uint8Array.from(pixels(bm, P, P)), ar: bm.width / bm.height}; bm.close(); return r;
      }catch(e){}
    }
    const im = await load(src); return {px: Uint8Array.from(pixels(im, P, P)), ar: im.naturalWidth / im.naturalHeight};
  }
  let prep = Promise.resolve();
  function prepareStock(list, say){ return prep = prep.then(() => prepare(list, say)).catch(e => console.warn(e)); }
  async function prepare(list, say){
    await restore();
    const todo = list.filter(s => { s.sig = sig(s.img); const o = thumbs.get(s.key); return !o || o.sig !== s.sig; }), save = [];
    for(let i = 0; i < todo.length; i++){
      const s = todo[i];
      try{ const t = await small(s.img); t.sig = s.sig; thumbs.set(s.key, t); embs.delete(s.key); save.push([s.key, t]); }catch(e){ thumbs.delete(s.key); }
      if(i % 5 === 0){ say('Préparation du stock (une seule fois) ' + (i + 1) + '/' + todo.length + '…'); await tick(); }
    }
    if(save.length){ const d = await idb(); if(d) try{ const o = d.transaction('t', 'readwrite').objectStore('t'); save.forEach(([k, v]) => o.put(v, k)); }catch(e){} }
  }
  /* empreintes du stock pour le relais : il reconnaît les photos de Telegram même app fermée (alerte rupture).
     meta/tgPrints = {empreinte → photo} : seules les photos nouvelles ou changées sont envoyées, une fois pour toute l'équipe */
  let sent_ = '', sending = false;
  async function publishPrints(){
    if(sending || busy || document.hidden || typeof db === 'undefined' || !db || typeof currentUser === 'undefined' || !currentUser || !products.length || (typeof productsSynced !== 'undefined' && !productsSynced) || !firebase.auth().currentUser) return;
    sending = true;
    try{
      const list = stockPhotos().map(s => { const p = products.find(x => x.id === s.id), code = s.ci === null ? String(p.code || (p.id + '-0')) : String(p.colors[s.ci].code || (p.id + '-' + (s.ci + 1))); return Object.assign(s, {code, g: sig(s.img), pr: (s.id + '~' + (s.ci === null ? 'b' : 'c') + '~' + code).replace(/[^\w~-]/g, '_').slice(0, 200)}); });
      const now = list.map(s => s.pr + s.g).sort().join('|'); if(now === sent_) return;
      const ref = db.collection('meta').doc('tgPrints'), d = await ref.get(); let old = {}; try{ old = JSON.parse((d.exists && d.data().m) || '{}'); }catch(e){}
      const todo = list.filter(s => old[s.pr] !== s.g), m = {}; list.forEach(s => { if(old[s.pr] === s.g) m[s.pr] = s.g; });
      if(todo.length){
        await prepareStock(list, () => {});
        for(let i = 0; i < todo.length; i += 40){
          const b = db.batch(); let n = 0;
          todo.slice(i, i + 40).forEach(s => { const t = thumbs.get(s.key); if(!t || t.sig !== s.g) return; let x = ''; for(let k = 0; k < t.px.length; k++) x += String.fromCharCode(t.px[k]); b.set(db.collection('tgPrints').doc(s.pr), {pid: s.id, code: s.code, base: s.ci === null, s: s.g, ar: t.ar, px: btoa(x)}); m[s.pr] = s.g; n++; });
          if(n) await b.commit();
        }
      }
      if(JSON.stringify(m) !== JSON.stringify(old)) await ref.set({m: JSON.stringify(m), at: new Date().toISOString()});
      if(Object.keys(m).length === new Set(list.map(s => s.pr)).size) sent_ = now;
    }catch(e){ console.warn('empreintes', e); }finally{ sending = false; }
  }
  // listes wilayas / communes telles que l'app les utilise : le relais lit les messages avec les mêmes (envoyées seulement si elles changent)
  let listed = false;
  async function publishLists(){
    if(listed || document.hidden || typeof db === 'undefined' || !db || typeof currentUser === 'undefined' || !currentUser || typeof algeriaDataLoaded === 'undefined' || !algeriaDataLoaded || !firebase.auth().currentUser) return;
    listed = true;
    try{
      const j = JSON.stringify({wilayasList, wilayaArList, communesByWilaya, communeArByCode}), n = Object.values(communesByWilaya).reduce((t, l) => t + l.length, 0), h = sig(j) + '|' + j.length;
      if(n < 1000 || localStorage.getItem('tgLists') === h) return;
      const ref = db.collection('meta').doc('tgLists'), d = await ref.get(), o = d.exists ? d.data() : null;
      if(!o || (o.h !== h && n >= o.n)) await ref.set({h, n, j, at: new Date().toISOString()});   // une liste chargée à moitié (réseau) ne remplace jamais la complète
      localStorage.setItem('tgLists', h);
    }catch(e){ listed = false; console.warn('listes', e); }
  }
  window.publishPrints = publishPrints; window.publishLists = publishLists;
  setTimeout(publishLists, 15000); setInterval(publishLists, 60000);
  setTimeout(publishPrints, 20000); setInterval(publishPrints, 60000);
  async function match(im, box, list){
    const q = pixels(im, P, P, box), ar = box.w / box.h, have = list.filter(s => thumbs.has(s.key));
    const both = (t, fast) => Math.max(inside(q, ar, t.px, t.ar, fast), inside(t.px, t.ar, q, ar, fast));
    // 1) passage rapide sur tout le stock, 2) comparaison fine sur les plus proches
    const res = [];
    for(let i = 0; i < have.length; i++){ const s = have[i]; res.push({s, f: both(thumbs.get(s.key), true)}); if(i % 60 === 59) await tick(); }
    res.sort((a, b) => b.f - a.f);
    return res.slice(0, 14).map(({s}) => ({key: s.key, id: s.id, ci: s.ci, img: s.img, sim: both(thumbs.get(s.key), false)})).sort((a, b) => b.sim - a.sim);
  }

  // photo barrée au feutre (✗ vert, rouge…) : trait d'une couleur vive que l'article du stock n'a pas
  const hueOf = (r, g, b) => { const M = Math.max(r, g, b), m = Math.min(r, g, b), d = M - m; if(d < 95 || M < 150) return -1; const x = M === r ? ((g - b) / d + 6) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4; return Math.floor(x * 4) % 24; };
  const hueShare = (px, h) => { let n = 0; for(let i = 0; i < px.length; i += 3){ const k = hueOf(px[i], px[i + 1], px[i + 2]); if(k >= 0 && [0, 1, 23].includes((k - h + 24) % 24)) n++; } return n / (px.length / 3); };
  function inkHue(im, box){
    const w = 60, h = Math.round(60 * box.h / box.w), px = pixels(im, w, h, box), hist = new Array(24).fill(0);
    for(let i = 0; i < w * h; i++){ const k = hueOf(px[i * 3], px[i * 3 + 1], px[i * 3 + 2]); if(k >= 0) hist[k]++; }
    for(let t = 0; t < 3; t++){
      const k = hist.indexOf(Math.max(...hist)); if(hist[k] < w * h * .015) return -1;
      const on = new Uint8Array(w * h); for(let i = 0; i < w * h; i++){ const q = hueOf(px[i * 3], px[i * 3 + 1], px[i * 3 + 2]); if(q >= 0 && [0, 1, 23].includes((q - k + 24) % 24)) on[i] = 1; }
      for(let i = 0; i < w * h; i++) if(on[i] === 1){ // plus grand trait d'un seul tenant
        const st = [i]; on[i] = 2; let n = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
        while(st.length){ const j = st.pop(), x = j % w, y = (j / w) | 0; n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
          for(let dy = -1; dy <= 1; dy++) for(let dx = -1; dx <= 1; dx++){ const u = x + dx, v = y + dy; if(u >= 0 && v >= 0 && u < w && v < h && on[v * w + u] === 1){ on[v * w + u] = 2; st.push(v * w + u); } } }
        const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
        if(n > w * h * .02 && bw > w * .28 && bh > h * .22 && n < bw * bh * .62) return k;
      }
      hist[k] = hist[(k + 1) % 24] = hist[(k + 23) % 24] = 0;
    }
    return -1;
  }
  function crossed(r, m){
    const k = inkHue(r.im, r.box); if(k < 0) return false;
    if(!m[0] || m[0].sim < .5) return true;
    return hueShare(thumbs.get(m[0].key).px, k) < .012;
  }

  /* ---------- capture d'écran WhatsApp : photos + texte ---------- */
  const near = (a, i, c, t) => Math.abs(a[i] - c[0]) + Math.abs(a[i + 1] - c[1]) + Math.abs(a[i + 2] - c[2]) < t;
  const THEMES = [
    {bubble: [[217, 253, 211], [255, 255, 255]], own: [217, 253, 211], bg: [[245, 241, 235], [239, 234, 226], [232, 222, 208]], t: 34},
    {bubble: [[0, 92, 75], [20, 77, 55], [32, 44, 51], [36, 38, 38]], own: null, bg: [[11, 20, 26], [18, 27, 33], [22, 23, 23]], t: 22}
  ];
  // galerie de photos ouverte (Messenger « 5 photos », Facebook, téléphone) : vignettes sur fond uni, clair ou noir
  const GALLERY = [
    {bubble: [[255, 255, 255]], bg: [[240, 240, 240], [228, 230, 235]], t: 26, page: true, grey: [[240, 240, 240], [228, 230, 235]]},
    {bubble: [[0, 0, 0]], bg: [[18, 18, 18], [28, 28, 30], [36, 37, 38], [48, 48, 48], [58, 59, 60]], t: 20, page: true, grey: [[48, 48, 48], [58, 59, 60]]}
  ];
  function readChat(im){
    const W0 = im.naturalWidth || im.width, H0 = im.naturalHeight || im.height;
    if(H0 / W0 < 1.2) return null;
    const k = W0 < 380 ? 1 : 1080 / W0, W = Math.round(W0 * k), H = Math.round(H0 * k);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const cx = cv.getContext('2d', {willReadFrequently: true}); cx.imageSmoothingQuality = 'high'; cx.drawImage(im, 0, 0, W, H);   // Telegram réduit les captures (≈ 580 px) : même échelle pour tout le monde
    const a = cx.getImageData(0, 0, W, H).data;
    // fond de discussion reconnu sur le bord gauche + une bulle quelque part
    let T = null;
    for(const th of THEMES){
      let n = 0, b = 0, m = 0, v = 0;
      for(let y = Math.round(H * .15); y < H * .88; y += 5){ n++; if(th.bg.some(c => near(a, (y * W + Math.round(W * .015)) * 4, c, th.t + 6))) b++; for(let x = 0; x < W; x += 24) if(near(a, (y * W + x) * 4, th.own || th.bubble[0], th.t) || (!th.own && near(a, (y * W + x) * 4, th.bubble[1], th.t))) m++; if(th.own) for(let x = 3; x < W; x += 7) if(near(a, (y * W + x) * 4, th.own, 20)) v++; }
      // discussion pleine de photos : il ne reste que le mince cadre vert des bulles
      if((b / n > .7 && m / (n * W / 24) > .02) || (b / n > .85 && v / (n * W / 7) > .003)){ T = th; break; }
    }
    if(!T){ // photos transférées, sans cadre vert : marges beiges des deux côtés + bandeau blanc en haut
      const share = (n, at, cs, t) => { let c = 0; for(let i = 0; i < n; i++) if(cs.some(q => near(a, at(i), q, t))) c++; return c / n; };
      const col = x => share(150, i => (Math.round(H * (.16 + .7 * i / 150)) * W + Math.round(W * x)) * 4, THEMES[0].bg, 40);
      const top = share(100, i => (Math.round(H * .068) * W + Math.round(W * (.01 + .98 * i / 100))) * 4, [[255, 255, 255]], 20);
      if(col(.015) > .85 && col(.985) > .8 && top > .5) T = THEMES[0];
    }
    if(!T) for(const th of GALLERY){
      const col = x => { let c = 0; for(let i = 0; i < 150; i++){ const j = (Math.round(H * (.12 + .84 * i / 150)) * W + Math.round(W * x)) * 4; if(th.bubble.concat(th.bg).some(q => near(a, j, q, th.t))) c++; } return c / 150; };
      if(col(.012) > .9 && col(.988) > .9){ T = th; break; }
    }
    if(!T) return null;
    const isBub = i => T.bubble.some(c => near(a, i, c, T.t)), isBg = i => T.bg.some(c => near(a, i, c, T.t));
    const Y0 = Math.round(H * (T.page ? .045 : .122)), Y1 = Math.round(H * (T.page ? .975 : .908));
    // blocs de 6 px qui ne sont ni fond ni bulle, rétrécis pour séparer les emojis et le texte
    const S = 6, w = Math.floor(W / S), h = Math.floor((Y1 - Y0) / S), g = new Int32Array((w + 1) * (h + 1));
    for(let y = 0; y < h; y++){ let r = 0; for(let x = 0; x < w; x++){ let c = 0; for(const [dx, dy] of [[1, 1], [4, 1], [1, 4], [4, 4]]){ const i = ((Y0 + y * S + dy) * W + x * S + dx) * 4; if(!isBub(i) && !isBg(i)) c++; } r += c >= 2 ? 1 : 0; g[(y + 1) * (w + 1) + x + 1] = g[y * (w + 1) + x + 1] + r; } }
    const sum = (x0, y0, x1, y1) => g[y1 * (w + 1) + x1] - g[y0 * (w + 1) + x1] - g[y1 * (w + 1) + x0] + g[y0 * (w + 1) + x0];
    const R = 5, seen = new Uint8Array(w * h), core = (x, y) => x >= R && y >= R && x < w - R && y < h - R && sum(x - R, y - R, x + R + 1, y + R + 1) > .93 * (2 * R + 1) ** 2;
    let boxes = [];
    for(let y = 0; y < h; y++) for(let x = 0; x < w; x++){
      if(seen[y * w + x] || !core(x, y)) continue;
      const b = [x, y, x, y], st = [[x, y]]; seen[y * w + x] = 1;
      while(st.length){ const [u, v] = st.pop(); b[0] = Math.min(b[0], u); b[1] = Math.min(b[1], v); b[2] = Math.max(b[2], u); b[3] = Math.max(b[3], v);
        for(const [p, q] of [[u + 1, v], [u - 1, v], [u, v + 1], [u, v - 1]]) if(p >= 0 && q >= 0 && p < w && q < h && !seen[q * w + p] && core(p, q)){ seen[q * w + p] = 1; st.push([p, q]); } }
      boxes.push([b[0] - R, b[1] - R, b[2] + R + 1, b[3] + R + 1]);
    }
    // la recherche rétrécit les petites photos (rond blanc du logo sur le bord) : on rend leur vraie taille
    boxes = boxes.map(b => {
      b = [Math.max(0, b[0]), Math.max(0, b[1]), Math.min(w, b[2]), Math.min(h, b[3])];
      for(let go = true; go;){ go = false;
        if(b[0] > 0 && sum(b[0] - 1, b[1], b[0], b[3]) > .3 * (b[3] - b[1])){ b[0]--; go = true; }
        if(b[2] < w && sum(b[2], b[1], b[2] + 1, b[3]) > .3 * (b[3] - b[1])){ b[2]++; go = true; }
        if(b[1] > 0 && sum(b[0], b[1] - 1, b[2], b[1]) > .3 * (b[2] - b[0])){ b[1]--; go = true; }
        if(b[3] < h && sum(b[0], b[3], b[2], b[3] + 1) > .3 * (b[2] - b[0])){ b[3]++; go = true; } }
      return b;
    });
    for(let again = true; again;){ again = false; // morceaux d'une même photo
      for(let i = 0; i < boxes.length && !again; i++) for(let j = i + 1; j < boxes.length && !again; j++){ const p = boxes[i], q = boxes[j]; if(p[0] < q[2] && q[0] < p[2] && p[1] < q[3] && q[1] < p[3]){ boxes[i] = [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[2], q[2]), Math.max(p[3], q[3])]; boxes.splice(j, 1); again = true; } } }
    const min = W * .1, tiles = [];
    // photos collées (album) : séparées par une fine ligne de la couleur de la bulle
    const cut = (x0, y0, x1, y1, depth) => {
      if(x1 - x0 < min || y1 - y0 < min) return;
      const share = (i, m, at, f) => { let c = 0, t = 0; for(let j = 4; j < m - 4; j += 3){ t++; if(f(at(i, j))) c++; } return c / t; };
      // capture réduite (Telegram) : la ligne de séparation est floue → plus de tolérance, mais elle doit trancher avec ses voisines
      const blur = i => T.bubble.some(c => near(a, i, c, T.t * 4)), soft = k > 1.2;
      const line = (n, m, at) => { const o = []; for(let i = 0; i < n; i++){
        if(share(i, m, at, q => isBub(q) || isBg(q)) > .93) o.push(i);
        else if(soft && i > 8 && i < n - 8 && share(i, m, at, blur) > .9 && share(i - 7, m, at, blur) < .7 && share(i + 7, m, at, blur) < .7) o.push(i);
      } return o; };
      const endOf = l => { let e = l[0]; for(const i of l) if(i - e <= 4) e = i; return e; };   // fin de la 1re séparation seulement
      const go = (l, n) => l.filter(i => i > min * .8 && i < n - min * .8);
      const vs = go(line(x1 - x0, y1 - y0, (i, j) => ((y0 + j) * W + x0 + i) * 4), x1 - x0);
      if(vs.length && depth < 12){ cut(x0, y0, x0 + vs[0], y1, depth + 1); cut(x0 + endOf(vs) + 1, y0, x1, y1, depth + 1); return; }
      const hs = go(line(y1 - y0, x1 - x0, (i, j) => ((y0 + i) * W + x0 + j) * 4), y1 - y0);
      if(hs.length && depth < 12){ cut(x0, y0, x1, y0 + hs[0], depth + 1); cut(x0, y0 + endOf(hs) + 1, x1, y1, depth + 1); return; }
      tiles.push({x: x0 / k, y: y0 / k, w: (x1 - x0) / k, h: (y1 - y0) / k, edge: y0 <= Y0 + 14 || y1 >= Y1 - 14});
    };
    boxes.forEach(b => { const x0 = b[0] * S, x1 = Math.min(W, b[2] * S), y0 = Y0 + b[1] * S, y1 = Y0 + b[3] * S; if(sum(Math.max(0, b[0]), Math.max(0, b[1]), Math.min(w, b[2]), Math.min(h, b[3])) > .5 * (b[2] - b[0]) * (b[3] - b[1])) cut(x0, y0, x1, y1, 0); });
    tiles.sort((p, q) => Math.abs(p.y - q.y) > 40 ? p.y - q.y : p.x - q.x);

    if(T.page){ // au moins 2 vignettes de même taille et alignées, sinon c'est une simple photo (ex. article sur fond blanc)
      // conversation Messenger : bulles grises de la cliente (à gauche)
      let gr = 0, tot = 0;
      for(let y = Math.round(H * .13); y < H * .88; y += 3){ tot++; let c = 0, m = 0; for(let x = Math.round(W * .06); x < W * .9; x += 6){ if(T.grey.some(q => near(a, (y * W + x) * 4, q, 12))) c++; m++; } if(c / m > .14 && !tiles.some(t => y > t.y * k && y < (t.y + t.h) * k)) gr++; }
      if(gr / tot > .018){
        // bulles colorées de la boutique : lignes d'une seule couleur vive → pas des photos
        const flat = t => { let f = 0, n = 0; for(let y = t.y * k + 10; y < (t.y + t.h) * k - 10; y += 7){ const px = []; for(let x = t.x * k + 8; x < (t.x + t.w) * k - 8; x += 5) px.push((Math.round(y) * W + Math.round(x)) * 4); let best = 0; for(let q = 0; q < px.length; q += 6){ const c = [a[px[q]], a[px[q] + 1], a[px[q] + 2]]; if(Math.max(...c) - Math.min(...c) < 80) continue; best = Math.max(best, px.filter(i => near(a, i, c, 22)).length / px.length); } n++; if(best > .5) f++; } return n && f / n > .7; };
        const real = tiles.filter(t => (t.y + t.h) * k > H * .135 && t.y * k < H * .9 && !flat(t));
        const y0 = Math.round(H * .115), y1 = Math.round(H * .905), o = document.createElement('canvas'); o.width = W; o.height = y1 - y0;
        const c = o.getContext('2d'); c.drawImage(cv, 0, -y0); c.fillStyle = 'rgb(' + T.bubble[0] + ')';
        real.forEach(t => c.fillRect(t.x * k - 3, t.y * k - y0 - 3, t.w * k + 6, t.h * k + 6));
        return {tiles: real, text: o.toDataURL('image/jpeg', .9), bubbles: 1};
      }
      const eq = (x, y) => Math.abs(x - y) < W / k * .035;
      const ok = tiles.filter((p, i) => tiles.some((q, j) => i !== j && eq(p.w, q.w) && (eq(p.x, q.x) || (eq(p.y, q.y) && eq(p.h, q.h)))));
      return ok.length >= 2 ? {tiles: ok, text: null, bubbles: 0} : null;
    }

    // bulles de texte : recopiées à gauche sur fond gris (le relais lit les bulles grises de gauche)
    const rows2 = []; let s0 = -1;
    for(let y = Y0; y <= Y1; y++){
      let c = 0; if(y < Y1) for(let x = 0; x < W; x += 4) if(isBub((y * W + x) * 4)) c++;
      const on = c > W / 4 * .2 && !tiles.some(t => y > t.y * k + 3 && y < (t.y + t.h) * k - 3);
      if(on && s0 < 0) s0 = y;
      if(!on && s0 >= 0){ if(y - s0 > W * .085) rows2.push([s0, y]); s0 = -1; }
    }
    const bubbles = rows2.map(([y0, y1]) => {
      let x0 = W, x1 = 0, ye = 0, n = 0;
      for(let y = y0; y < y1; y += 3) for(let x = 0; x < W; x += 3){ const i = (y * W + x) * 4; if(isBub(i)){ x0 = Math.min(x0, x); x1 = Math.max(x1, x); } n++; if(a[i] > 200 && a[i + 1] > 120 && a[i + 2] < 110) ye++; }
      return {x0, x1, y0, y1, emoji: ye / n > .06};
    }).filter(b => !b.emoji && b.x1 - b.x0 > W * .2).filter(b => {
      // titre d'une galerie (« 5 photos ») ou bande avec l'heure seule : pas un message
      if(tiles.some(t => t.w * k < W * .25 && t.x * k > b.x0 - 8 && (t.x + t.w) * k < b.x1 + 8 && (Math.abs(t.y * k - b.y1) < W * .07 || Math.abs(b.y0 - (t.y + t.h) * k) < W * .07))) return false;
      let l = W, r = 0; for(let y = b.y0 + 8; y < b.y1 - 8; y += 2) for(let x = b.x0 + 14; x < b.x1 - 14; x += 2){ const i = (y * W + x) * 4, v = .3 * a[i] + .59 * a[i + 1] + .11 * a[i + 2]; if(T.t < 30 ? v > 150 : v < 150){ l = Math.min(l, x); r = Math.max(r, x); } }
      return r > l && !(r - l < W * .22 && b.x1 - b.x0 > W * .4 && l > b.x0 + (b.x1 - b.x0) * .6);
    });
    let text = null;
    if(bubbles.length){
      const out = document.createElement('canvas'), pad = 14; out.width = W; out.height = bubbles.reduce((t, b) => t + b.y1 - b.y0 + pad, pad);
      const o = out.getContext('2d'); o.fillStyle = '#fff'; o.fillRect(0, 0, out.width, out.height);
      let y = pad;
      bubbles.forEach(b => {
        const bw = b.x1 - b.x0, bh = b.y1 - b.y0, d = cx.getImageData(b.x0, b.y0, bw, bh), p = d.data;
        for(let i = 0; i < p.length; i += 4){ let v = .3 * p[i] + .59 * p[i + 1] + .11 * p[i + 2]; if(T.t < 30) v = 255 - v; v = Math.min(236, v); p[i] = p[i + 1] = p[i + 2] = v; }
        o.putImageData(d, 8, y); y += bh + pad;
      });
      text = out.toDataURL('image/jpeg', .9);
    }
    return {tiles, text, bubbles: bubbles.length};
  }
  window.chatTextImage = async file => { const u = URL.createObjectURL(file); try{ const c = readChat(await load(u)); return c && c.text; }catch(e){ return null; }finally{ URL.revokeObjectURL(u); } };
  // capture sans texte : l'IA répond par une phrase (« Je suis désolé, il n'y a pas de texte… ») → jamais dans le message
  const CHATTER = /d[ée]sol[ée]|sorry|capture d.{0,2}[ée]cran|screenshot|pas de texte|aucun(e)? (texte|information|message|contenu)|no (visible )?text|recopier|extraire|pourriez-vous|voici le texte|here is the text|serais ravi|vous aider|i can.?(no)?t|je ne (peux|vois)|l.image (est|ne|montre)|لا يوجد (اي |أي )?نص|لا يوجد في الصور|آسف|عذرا/i;
  window.ocrClean = t => String(t || '').split(/\n+/).map(l => l.trim()).filter(l => {
    if(!l || /^\d+\s*photos?$|^\d{1,2}[:h]\d{2}\D{0,3}$/i.test(l)) return false;
    return /0[5-7](?:[\s.\-]*\d){8}/.test(l) || !CHATTER.test(l);
  }).join('\n');
  async function ocrTexts(imgs){
    const res = await Promise.all(imgs.slice(0, 5).map(image => window.zrCall('/ocr', {image}).catch(() => null)));
    const lines = [], seen = new Set();                 // la même bulle peut être sur 2 captures qui se suivent
    res.forEach(j => { if(j && j.ok && j.text) window.ocrClean(j.text).split('\n').forEach(l => { const k = l.replace(/\s+/g, ' '); if(k && !seen.has(k)){ seen.add(k); lines.push(l); } }); });
    return {text: lines.join('\n'), res};
  }
  async function readText(imgs){
    const ta = document.getElementById('text-import'), go = document.getElementById('text-import-btn');
    if(!ta || !go || pickerMode === 'editOrder') return '';
    if(!window.zrCall) return '⚠️ Texte non lu : relais ZR non configuré.';
    if(ta.value.trim()) return '';                      // un message est déjà collé : on n'y touche pas
    const {text, res} = await ocrTexts(imgs);
    if(!text) return res.every(j => j && j.ok) ? 'Pas de texte sur la capture : collez le message de la cliente.' : '⚠️ Texte illisible : collez le message.';
    if(ta.value.trim()) return '';
    ta.value = text; go.click();
    const tels = new Set((ta.value.replace(/[\s.\-]/g, '').match(/0[5-7]\d{8}/g) || []));
    return (tels.size > 1 ? '⚠️ ' + tels.size + ' numéros trouvés : vérifiez que c\'est la même cliente.' : '📝 Infos client remplies : vérifiez le téléphone.') + (!tels.size && res.some(j => !j || !j.ok) ? ' ⚠️ Une capture n\'a pas pu être lue.' : '');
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

  const both2 = (a, aAr, b, bAr, fast) => Math.max(inside(a, aAr, b, bAr, fast), inside(b, bAr, a, aAr, fast));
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
      const st = r.state === 'wait' ? '⏳ Analyse…' : r.sel ? (r.mem && r.cands[0] && r.sel === r.cands[0].key ? '🧠 Appris · dans le panier' : '✅ Dans le panier') : r.crossed ? '🚫 Barré : non compté' : r.sure ? '⚠️ Trouvé, mais en rupture de stock'
        : r.cands.length ? '👉 Choisissez le bon modèle' : '❌ Introuvable : ajoutez-le depuis les catégories';
      return `<div class="opx-row ${r.sel ? 'ok' : ''}"><img class="opx-q" src="${r.url}" alt=""><div class="opx-main"><div class="opx-st">${st}</div><div class="opx-c">` +
        r.cands.map((c, j) => {
          const inf = cartLineInfo(c.key) || {name: '', price: 0}, stock = getAvailableStock(c.id, c.ci);
          return `<button type="button" class="${r.sel === c.key ? 'on' : ''}" data-r="${i}" data-c="${j}" ${stock <= 0 && r.sel !== c.key ? 'disabled' : ''}><img src="${escapeHtml(c.img)}" alt=""><b>${escapeHtml(inf.name)}</b><small>${stock > 0 ? Number(inf.price).toFixed(0) + ' DA' : 'Rupture'}</small></button>`;
        }).join('') + '</div>' + (r.state === 'done' && !r.sel && !r.sure && !r.ai && !r.crossed ? `<button type="button" class="opx-ai" data-ai="${i}">🔍 Chercher des modèles ressemblants (plus lent)</button>` : '') + '</div></div>';
    }).join('');
    w.querySelectorAll('button[data-ai]').forEach(b => b.onclick = () => more(rows[+b.dataset.ai]));
    w.querySelectorAll('button[data-r]').forEach(b => b.onclick = () => { const r = rows[+b.dataset.r]; pick(r, r.cands[+b.dataset.c]); render(); });
  }
  function reset(){ token++; rows = []; busy = false; render(); const s = document.getElementById('op-status'); if(s) s.textContent = ''; const b = document.getElementById('op-btn'); if(b) b.disabled = false; }

  const cropUrl = (im, b) => { const c = document.createElement('canvas'), k = Math.min(1, 260 / b.w); c.width = Math.max(1, Math.round(b.w * k)); c.height = Math.max(1, Math.round(b.h * k)); c.getContext('2d').drawImage(im, b.x, b.y, b.w, b.h, 0, 0, c.width, c.height); return c; };
  const crop = (im, b) => { const c = document.createElement('canvas'), k = Math.min(1, 700 / b.w); c.width = Math.round(b.w * k); c.height = Math.round(b.h * k); c.getContext('2d').drawImage(im, b.x, b.y, b.w, b.h, 0, 0, c.width, c.height); return c; };
  async function more(r){
    if(busy) return;
    const my = token, say = t => { if(my === token) document.getElementById('op-status').textContent = t; };
    busy = true; r.ai = true; render();
    try{ const l = await matchAi(r.im, r.box, stockPhotos(), say); if(my !== token) return;
      l.forEach(a => { if(r.cands.length < 3 && !r.cands.some(c => c.key === a.key)) r.cands.push(a); }); say(r.cands.length ? 'Choisissez le bon modèle.' : 'Aucun modèle ressemblant.'); }
    catch(e){ r.ai = false; say('Recherche impossible : vérifiez la connexion.'); }
    finally{ if(my === token){ busy = false; render(); } }
  }
  // album WhatsApp 2 × 2 : à partir de 5 photos, les suivantes sont cachées derrière « +N »
  const isAlbum = t => t.some((a, i) => { const b = t[i + 1], c = t[i + 2], d = t[i + 3]; const eq = (x, y) => Math.abs(x - y) < a.w * .08; return d && eq(a.y, b.y) && eq(c.y, d.y) && eq(a.x, c.x) && eq(b.x, d.x) && Math.abs(c.y - a.y - a.h) < a.h * .08; });
  // analyse sans toucher à l'écran ni au panier : sert au formulaire ET à la préparation des commandes Telegram
  async function scan(files, h){
    const fresh = [], texts = []; let hidden = false;
    for(const f of files.slice(0, MAX)){
      const u = URL.createObjectURL(f);
      try{
        const im = await load(u), chat = readChat(im);
        const parts = chat ? chat.tiles.map(b => Object.assign(crop(im, b), {edge: b.edge})) : [crop(im, {x: 0, y: 0, w: im.naturalWidth, h: im.naturalHeight})];
        const fromHere = fresh.length;
        for(const c of parts){
          // captures qui se suivent : la même photo vue 2 fois ne compte qu'une fois (on garde la plus complète)
          const px = pixels(c, P, P), ar = c.width / c.height;
          const twin = chat && fresh.slice(0, fromHere).find(r => r.chat && Math.max(inside(px, ar, r.px, r.ar), inside(r.px, r.ar, px, ar)) > (c.edge || r.im.edge ? .84 : .9));
          if(twin){ if(c.width * c.height > twin.im.width * twin.im.height) Object.assign(twin, {im: c, px, ar, url: cropUrl(c, {x: 0, y: 0, w: c.width, h: c.height}).toDataURL('image/jpeg', .8)}); continue; }
          fresh.push({file: f, chat: !!chat, px, ar, im: c, url: cropUrl(c, {x: 0, y: 0, w: c.width, h: c.height}).toDataURL('image/jpeg', .8), state: 'wait', cands: [], sel: null, sure: false});
        }
        if(chat && isAlbum(chat.tiles)) hidden = true;
        if(chat && chat.text) texts.push(chat.text);
      }catch(e){ console.warn('photo commande', e); }finally{ URL.revokeObjectURL(u); }
      await tick();
    }
    if(!h.live()) return null;
    h.found(fresh, texts);
    if(!products.length) await loadProducts();
    const list = stockPhotos();
    await prepareStock(list, h.say);
    for(let i = 0; i < fresh.length; i++){
      if(!h.live()) return null;
      const r = fresh[i]; h.say('Photo ' + (i + 1) + '/' + fresh.length + '…');
      try{
        r.box = photoBox(r.im); const m = await match(r.im, r.box, list);
        if(!h.live()) return null;
        r.crossed = r.chat && crossed(r, m);
        // photo coupée en haut / en bas d'une capture, déjà comptée sur l'autre capture
        if(!r.crossed && isSure(m) && r.chat){
          const o = fresh.slice(0, i).find(x => x.sure && x.file !== r.file && x.cands[0].key === m[0].key && (x.im.edge || r.im.edge));
          if(o){ r.gone = true; continue; }
        }
        r.sure = !r.crossed && isSure(m); r.cands = r.sure ? [m[0]] : m.filter(x => x.sim >= MAYBE).slice(0, 3);
        // 🧠 photo déjà corrigée par l'équipe : le modèle retenu passe avant la comparaison (sauf si le stock colle encore mieux)
        const mm = !r.crossed && window.tgLearn ? window.tgLearn.photo(pixels(r.im, P, P, r.box), r.box.w / r.box.h) : null;
        if(mm && mm.sure && (mm.sim >= .97 || !m[0] || mm.sim >= m[0].sim)){ r.sure = true; r.cands = [mm.cand]; r.mem = mm.id; }
        else if(mm && !r.sure){ r.cands = [mm.cand].concat(r.cands.filter(x => x.key !== mm.cand.key)).slice(0, 3); }
        h.row(r, m);
      }catch(e){ console.warn('photo commande', e); }
      r.state = 'done'; h.done(); await tick();
    }
    for(let i = fresh.length - 1; i >= 0; i--) if(fresh[i].gone) fresh.splice(i, 1);
    return {fresh, texts, hidden};
  }
  async function run(files){
    if(busy || !files.length) return;
    const my = ++token, live = () => my === token;
    busy = true;
    const btn = document.getElementById('op-btn'), stEl = document.getElementById('op-status');
    const say = t => { if(live()) stEl.textContent = t; };
    btn.disabled = true; say('Lecture des photos…');
    try{
      let reading = Promise.resolve('');
      const s = await scan(files, {live, say, done: render,
        found: (f, texts) => { rows = rows.concat(f); render(); if(texts.length) reading = readText(texts); },   // texte lu en même temps que les photos
        row: (r, m) => { const c = r.cands[0]; if(r.sure && c && getAvailableStock(c.id, c.ci) > 0) pick(r, c); }});
      if(!s) return;
      const fresh = s.fresh, texts = s.texts, hidden = s.hidden;
      rows = rows.filter(r => !r.gone); render();
      const ok = fresh.filter(r => r.sel).length, bar = fresh.filter(r => r.crossed && !r.sel).length, left = fresh.length - ok - bar;
      const sum = ok + ' article' + (ok > 1 ? 's' : '') + ' ajouté' + (ok > 1 ? 's' : '') + (left ? ' · ' + left + ' à choisir' : '') + (bar ? ' · ' + bar + ' barré' + (bar > 1 ? 's' : '') + ' (non compté' + (bar > 1 ? 's' : '') + ')' : '') + (files.length > MAX ? ' · ' + MAX + ' photos maximum à la fois' : '') + '. ';
      if(texts.length) say(sum + '⏳ Lecture du texte…');
      const t = await reading;
      say(sum + t + (hidden ? ' ⚠️ Si la 4e photo porte « +2, +3… », ajoutez aussi les photos cachées.' : '') + ' Vérifiez avant d\'enregistrer.');
    }catch(e){ console.error(e); say('Erreur pendant l\'analyse : réessayez.'); }
    finally{ if(live()){ busy = false; btn.disabled = false; } }
  }
  // commande préparée d'avance : lignes (article sûr / à choisir / barré), texte des captures
  async function analyze(files){
    let reading = Promise.resolve({text: '', res: []}), shot = '';
    const s = await scan(files, {live: () => true, say(){}, done(){}, row(){}, found: (f, texts) => { if(texts.length && window.zrCall){ shot = texts[texts.length - 1]; reading = ocrTexts(texts); } }});
    const t = await reading;
    const thumb = async (src, w, q) => { const im = await load(src), c = document.createElement('canvas'), k = Math.min(1, w / im.naturalWidth); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', q); };
    const rows = [];
    for(const r of s.fresh) rows.push({t: await thumb(r.url, 110, .65), s: r.crossed ? 'bar' : r.sure ? 'sure' : r.cands.length ? 'ask' : 'none', key: r.sure ? r.cands[0].key : '', ...(r.mem ? {m: r.mem} : {}), cands: r.cands.map(c => ({key: c.key, g: sig(c.img)}))});
    return {rows, text: t.text, ocrFail: !t.text && t.res.some(j => !j || !j.ok), shot: shot && t.text ? await thumb(shot, 560, .6) : '', hidden: s.hidden};
  }

  function install(){
    const folders = document.getElementById('orderCatFolders'); if(!folders || document.getElementById('op-box')) return;
    const box = document.createElement('div'); box.id = 'op-box';
    box.innerHTML = '<button type="button" id="op-btn">🖼️ Photos de la commande<small>Photos ou capture WhatsApp / Messenger : articles + infos client</small></button><input type="file" id="op-file" accept="image/*" multiple hidden><div id="op-status" role="status"></div><div id="op-rows"></div>';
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
      .opx-ai{margin-top:8px;border:0;border-radius:10px;padding:9px 10px;background:rgba(168,61,141,.14);color:inherit;font:inherit;font-size:12.5px;font-weight:700;}
      .opx-c img{width:100%;height:76px;object-fit:cover;border-radius:7px;display:block;}
      .opx-c b{display:block;font-size:12px;line-height:1.25;margin-top:3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;} .opx-c small{font-size:12px;}`;
    document.head.appendChild(st);
    // le stock se prépare en arrière-plan dès l'ouverture de « Nouvelle commande »
    const nb = document.getElementById('btn-new-order'); if(nb) nb.addEventListener('click', () => setTimeout(() => { if(products.length) prepareStock(stockPhotos(), () => {}); }, 1200));
    // commande enregistrée ou annulée → on repart à zéro
    const home = window.showOrdersHome;
    if(typeof home === 'function') window.showOrdersHome = function(){ reset(); return home.apply(this, arguments); };
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install); else install();
  // empreinte d'une photo (sans ses bandes unies) et comparaison : utilisées par la mémoire des corrections
  const fp = async url => { const im = await load(url), b = photoBox(im); return {px: Uint8Array.from(pixels(im, P, P, b)), ar: b.w / b.h}; };
  const linesNow = () => rows.filter(r => r.state === 'done').map(r => ({t: r.url, s: r.crossed ? 'bar' : r.sure && r.cands[0] && r.sel === r.cands[0].key ? 'sure' : r.sure ? 'fix' : r.cands.length ? 'ask' : 'none', key: r.sel || (r.sure && r.cands[0] ? r.cands[0].key : '')}));
  window.orderPhotos = {run, reset, analyze, sig, _fp: fp, _cmp: both2, lines: linesNow, _chat: async u => readChat(await load(u)), _match: async (url) => { const im = await load(url), l = stockPhotos(); await prepareStock(l, () => {}); const b = photoBox(im); const m = await match(im, b, l); return {box: b, sure: isSure(m), top: m.slice(0, 3).map(x => [x.key, +x.sim.toFixed(3)])}; }};
})();
