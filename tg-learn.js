/* =====================================================================
   🧠 Mémoire des corrections (commandes Telegram, photos, messages collés)
   Quand une commande est ENREGISTRÉE avec une correction, on retient :
   - photo de la cliente → bon modèle et bonne couleur ;
   - mot écrit par la cliente → bonne wilaya / commune / bureau.
   Partagé avec toute l'équipe (collection tgLearn). La dernière correction gagne ; un mot
   qui peut désigner deux endroits n'est jamais choisi seul (« Vérifiez »).
   Une déduction peu sûre ne devient automatique qu'après une 2e confirmation.
   Rien n'est appris d'une commande annulée ou non enregistrée ; chaque souvenir peut être oublié.
   ===================================================================== */
(function(){
  const SAME = .92, NEAR = .82, MAXP = 400;
  let mem = new Map(), last = '', off = null, uid = '';
  const P = () => window.parseTools, OP = () => window.orderPhotos;
  const who = () => (typeof currentUser !== 'undefined' && currentUser && currentUser.name) || '';
  const live = k => [...mem.values()].filter(e => !e.del && (!k || e.k === k));

  /* ---------- stockage : équipe (Firestore) + copie sur le téléphone, seules les nouveautés sont relues ---------- */
  const idb = new Promise(ok => { try{ const q = indexedDB.open('tgLearn', 1); q.onupgradeneeded = () => q.result.createObjectStore('m'); q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); }catch(e){ ok(null); } });
  async function cached(){ const d = await idb; if(!d) return null; return new Promise(ok => { try{ const g = d.transaction('m').objectStore('m').get('all'); g.onsuccess = () => ok(g.result || null); g.onerror = () => ok(null); }catch(e){ ok(null); } }); }
  let saveT = null;
  function keepCache(){ clearTimeout(saveT); saveT = setTimeout(async () => { const d = await idb; if(d) try{ d.transaction('m', 'readwrite').objectStore('m').put({last, list: [...mem.values()]}, 'all'); }catch(e){} }, 400); }
  function take(e){ const o = mem.get(e.id); if(o && String(o.at) > String(e.at)) return; if(e.px && !(e.px instanceof Uint8Array)) e.px = unpack(e.px); mem.set(e.id, e); if(String(e.at) > last) last = String(e.at); }
  async function start(){
    if(off || typeof db === 'undefined' || !db || !who() || !firebase.auth().currentUser) return;
    off = () => {};
    const c = await cached(); if(c && Array.isArray(c.list)) c.list.forEach(take);
    const from = last ? new Date(Date.parse(last) - 864e5).toISOString() : '';
    off = db.collection('tgLearn').where('at', '>=', from).onSnapshot(s => { s.docs.forEach(d => take(d.data())); keepCache(); }, () => { off = null; });
  }
  const pack = u => { let s = ''; for(let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); };
  const unpack = t => { const b = atob(t), u = new Uint8Array(b.length); for(let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  function put(e){
    e = Object.assign({}, e, {at: new Date().toISOString(), by: who()}); mem.set(e.id, e); keepCache();
    const d = Object.assign({}, e); if(d.px) d.px = pack(d.px); Object.keys(d).forEach(k => d[k] === undefined && delete d[k]);
    return db.collection('tgLearn').doc(e.id).set(d).catch(() => {});
  }
  function forget(id, bad){ const e = mem.get(id); if(!e || e.del) return Promise.resolve(); const d = Object.assign({}, e, {del: true, bad: !!bad}); delete d.px; return put(d); }

  /* ---------- 👗 photos ---------- */
  function keyOf(e){       // le souvenir vise un code de couleur : il suit l'article même si l'ordre des couleurs change
    const p = products.find(x => x.id === e.pid); if(!p) return null;
    if(e.ci == null) return {key: makeCartKey(p.id, null), id: p.id, ci: null, img: p.img || ''};
    const cs = p.colors || [], same = i => i >= 0 && cs[i] ? {key: makeCartKey(p.id, i), id: p.id, ci: i, img: cs[i].img || p.img || ''} : null;
    const byCode = e.code ? cs.findIndex(c => String(c.code) === e.code) : -1;
    return same(byCode) || same(cs.findIndex(c => c.img && OP().sig(c.img) === e.g));
  }
  // la photo a-t-elle déjà été corrigée ? sure = même photo ; sinon « ressemble à » (proposé en premier, jamais choisi seul)
  function photo(px, ar){
    const l = live('p').sort((a, b) => a.at < b.at ? 1 : -1).slice(0, MAXP).filter(e => e.px); if(!l.length || !OP()) return null;
    const near = l.map(e => ({e, f: OP()._cmp(px, ar, e.px, e.ar, true)})).sort((a, b) => b.f - a.f).slice(0, 6)
      .map(({e}) => ({e, sim: OP()._cmp(px, ar, e.px, e.ar, false), c: keyOf(e)})).filter(x => x.c).sort((a, b) => b.sim - a.sim);
    const a = near[0]; if(!a || a.sim < NEAR) return null;
    const other = near.find(x => x.c.key !== a.c.key);
    return {id: a.e.id, sim: a.sim, sure: a.sim >= SAME && (!other || a.sim - other.sim >= .03), cand: Object.assign({sim: a.sim}, a.c)};
  }
  async function learnPhoto(url, key){
    const {productId, colorIndex} = parseCartKey(key), p = products.find(x => x.id === productId); if(!p) return false;
    const c = colorIndex == null ? null : (p.colors || [])[colorIndex]; if(colorIndex != null && !c) return false;
    const f = await OP()._fp(url), old = live('p').filter(e => e.px).map(e => ({e, sim: OP()._cmp(f.px, f.ar, e.px, e.ar, false)})).sort((a, b) => b.sim - a.sim)[0];
    const id = old && old.sim >= SAME ? old.e.id : 'p_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);   // même photo : la nouvelle correction remplace l'ancienne
    put({id, k: 'p', px: f.px, ar: f.ar, pid: productId, ci: colorIndex, code: c ? String(c.code || '') : '', g: c && c.img ? OP().sig(c.img) : 0, name: typeof colorLabel === 'function' && c ? colorLabel(p.name, colorIndex) : p.name});
    return true;
  }
  /* quelles photos ont été corrigées ? rows = lignes préparées, items = articles enregistrés.
     On n'apprend que ce qui est certain : si deux corrections peuvent se confondre, on n'apprend rien. */
  function photoFixes(rows, items){
    const left = new Map(), out = [];
    items.forEach(i => { if(i.pack || i.packId || !i.productId) return; const k = makeCartKey(i.productId, i.colorIndex == null ? null : i.colorIndex); left.set(k, (left.get(k) || 0) + (Number(i.qty) || 1)); });
    const packs = items.some(i => i.pack || i.packId), un = [];
    rows.forEach(r => { if(r.s === 'bar' || (r.skip && !r.key)) return;
      if(r.key && left.get(r.key)){ left.set(r.key, left.get(r.key) - 1); if(r.s !== 'sure') out.push([r, r.key]); }   // choisi à la main dans la fiche
      else un.push(r); });
    if(packs) return out;
    const added = () => [...left].filter(([, n]) => n > 0).map(([k]) => k), pid = k => parseCartKey(k).productId;
    un.slice().forEach(r => { if(!r.key) return; const s = added().filter(k => pid(k) === pid(r.key)), twins = un.filter(x => x.key && pid(x.key) === pid(r.key));   // même modèle, autre couleur
      if(s.length === 1 && twins.length === 1){ out.push([r, s[0]]); left.set(s[0], left.get(s[0]) - 1); un.splice(un.indexOf(r), 1); } });
    if(un.length === 1 && added().length === 1) out.push([un[0], added()[0]]);
    return out;
  }

  /* ---------- 📍 mots des clientes ---------- */
  const canon = g => g.split(' ').map(w => P().stripAl(P().unglue(w))).join(' ');
  const PH = /(?:\+?213|0)?[\s.\-]*[5-7](?:[\s.\-]*\d){7,}/g, LBL = /^(ولايه|بلديه|دايره|wilaya|commune|daira|مكتب|بيرو|بورو|bureau|agence)$/;
  const NOISE = /(سلام|شكرا|مرحبا|عليكم|حبيت|نحب|نطلب|بغيت|مقاس|قياس|لون|كحل|ابيض|احمر|توصيل|للدار|للمنزل|domicile|taille|couleur|merci|bonjour|salam|prix|سعر|هاتف|رقم|telephone|\btel\b)/;
  function linesOf(text){
    const d = String(text || '').replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 0x660));
    return d.split(/\n+/).filter(l => !/(المجموع|مجموع|total|سعر|prix)/i.test(l)).map(l => P().N(l.replace(PH, ' '))).filter(Boolean);
  }
  function grams(text){ const out = new Map(); linesOf(text).forEach(l => { const w = l.split(' '); for(let i = 0; i < w.length; i++) for(let k = 1; k <= 4 && i + k <= w.length; k++){ const g = w.slice(i, i + k).join(' '), c = canon(g); if(c.length >= 2) out.set(c, g); } }); return out; }
  const exact = (g, list) => list.filter(x => x.keys.some(k => canon(k) === canon(g)));
  function place(text){
    const res = {used: [], doubt: []}, I = P() && P().idx(); if(!I || !live().length) return res;
    const G = grams(text), hit = k => live(k).filter(e => G.has(e.w)).sort((a, b) => b.w.length - a.w.length || (a.at < b.at ? 1 : -1));
    // wilayas écrites clairement (hors du mot appris lui-même)
    const said = w => [...new Set([...G].filter(([c]) => c !== w && !(' ' + w + ' ').includes(' ' + c + ' ')).flatMap(([, g]) => exact(g, I.wil).map(x => x.code)))];
    const one = (k, what) => {
      let l = hit(k); if(!l.length) return null;
      l = l.filter(e => e.w === l[0].w);
      { const s = said(l[0].w); if(s.length){ const f = l.filter(e => s.includes(e.code)); if(!f.length) return null; l = f; } else if(k === 'c' && !l[0].amb && exact(l[0].raw, I.com).some(c => c.code !== l[0].code)){ res.doubt.push(what + ' (' + l[0].to + ' ?)'); return null; } }
      if(l.length > 1 || l[0].amb){ res.doubt.push(what + ' (' + [...new Set(l.map(e => e.to))].join(' ou ') + ' ?)'); return null; }
      const e = l[0]; res.used.push({id: e.id, t: '« ' + e.raw + ' » → ' + e.to, k}); if(e.weak) res.doubt.push(what + ' (' + e.to + ' ?)'); return e;
    };
    const c = one('c', 'commune'), o = one('o', 'bureau'), w = c || o ? null : one('w', 'wilaya');
    if(c) res.c = c; if(o) res.o = o; if(w) res.w = w;
    return res;
  }
  // quel mot du message désigne l'endroit corrigé ? → {g, weak}
  function guess(text, keys, name, wrong, I){
    const nm = new Set(P().N(name).split(' ').filter(Boolean)), L = linesOf(text), ok = g => g.length >= 3 && !/\d/.test(g) && !NOISE.test(g) && !g.split(' ').some(w => nm.has(w) || LBL.test(w));
    for(const l of L){ const w = l.split(' '), i = w.findIndex(x => LBL.test(x) && keys.lbl.test(x)); if(i >= 0){ let r = []; for(const x of w.slice(i + 1, i + 4)){ if(LBL.test(x) || P().ADDR_RE.test(x)) break; r.push(x); } const g = r.join(' '); if(ok(g)) return {g}; } }
    const near = (ks, max) => { let b = null; L.forEach(l => { const w = l.split(' '); for(let i = 0; i < w.length; i++) for(let k = 1; k <= 3 && i + k <= w.length; k++){ const g = w.slice(i, i + k).join(' '); if(!ok(g)) continue; ks.forEach(x => { const a = canon(x), d = P().lev(canon(g), a) / Math.max(a.length, 1); if(!b || d < b.d) b = {g, d}; }); } }); return b && b.d <= max ? b : null; };
    const a = near(keys.list, .4); if(a) return {g: a.g};
    if(wrong && wrong.length){ const b = near(wrong, .3); if(b) return {g: b.g}; }                          // le mot qui avait trompé la lecture
    const c = near(keys.list, .5); if(c) return {g: c.g, weak: true};
    const rest = L.filter(l => l.split(' ').length <= 3 && ok(l) && !P().ADDR_RE.test(l) && !P().findIn(l, I.wil).length && !P().findIn(l, I.com).some(h => h.score >= 95));
    return rest.length === 1 ? {g: rest[0], weak: true} : null;
  }
  // nom officiel d'un AUTRE endroit (« Oran ») : une correction isolée ne change jamais son sens
  const official = (g, k, code, fr, I) => exact(g, I.wil).some(x => x.code !== code) || (k === 'c' && exact(g, I.com).some(x => x.code === code && x.fr !== fr));
  function putWord(k, g, code, to, fr, weak, I, used){
    const w = canon(g), id = 't_' + k + (k === 'w' ? '' : code) + '_' + encodeURIComponent(w).replace(/[%.~]/g, '_').slice(0, 200), old = mem.get(id);
    if(official(g, k, code, fr, I)) return false;
    const amb = !!(old && old.del && old.bad && old.to === to);                                               // déjà corrigé dans l'autre sens : on demandera
    const again = old && !old.del && old.to === to;
    put({id, k, w, raw: g, code, to, fr: fr || '', n: again ? (old.n || 1) + 1 : 1, weak: !!weak && !again, amb});
    return true;
  }
  /* parsed = ce que l'app avait lu, fin = ce qui a été enregistré, used = souvenirs utilisés pour lire */
  function learnText(text, parsed, fin, used){
    const I = P() && P().idx(); if(!I || !String(text || '').trim() || fin.delivery === 'main') return 0;
    const W = I.wil.find(x => x.name === fin.wilaya); if(!W) return 0;
    const desk = fin.delivery === 'stopdesk', was = desk ? parsed.office : parsed.commune, wDiff = parsed.wilaya !== fin.wilaya, cDiff = was !== fin.commune; let n = 0;
    (used || []).forEach(u => { const e = mem.get(u.id); if(!e || e.del) return;
      const right = e.k === 'w' ? e.code === W.code : e.k === 'c' ? desk || (e.code === W.code && e.fr === fin.commune) : !desk || (e.code === W.code && e.fr === fin.commune);
      if(!right){ if(!(e.k === 'c' && exact(e.raw, I.com).some(x => x.code === e.code && x.fr === e.fr))) forget(e.id, true); } else if(e.weak && (e.k === 'w' || (e.k === 'c') !== desk)) put(Object.assign({}, e, {weak: false, n: (e.n || 1) + 1})); });
    let cw = '';
    if(cDiff && fin.commune){
      const C = desk ? null : I.com.find(c => c.code === W.code && c.fr === fin.commune), base = String(fin.commune).replace(/\s*\(.*$/, '').replace(/^\s*(?:مكتب|وكالة|bureau|agence)\s+/i, '');
      if(desk || C){
        const same = desk ? (P().findIn(base, I.com.filter(c => c.code === W.code)).filter(h => h.score >= 100)[0] || {}).item : null, bad = !desk && parsed.commune ? I.com.find(c => c.fr === parsed.commune && (!parsed.wilaya || (I.wil.find(x => x.name === parsed.wilaya) || {}).code === c.code)) : null;
        const g = guess(text, {list: C ? C.keys : (same ? same.keys.concat(P().N(base)) : [P().N(base)]), lbl: desk ? /مكتب|بيرو|بورو|bureau|agence/ : /بلديه|دايره|commune|daira/}, fin.name, bad ? bad.keys : null, I);
        if(g){ cw = canon(g.g); if(putWord(desk ? 'o' : 'c', g.g, W.code, (desk ? fin.commune : fin.commune + ', ' + W.name), fin.commune, g.weak, I)) n++; }
      }
    }
    if(wDiff){
      const bad = I.wil.find(x => x.name === parsed.wilaya), g = guess(text, {list: W.keys, lbl: /ولايه|wilaya/}, fin.name, bad ? bad.keys : null, I);
      if(g && canon(g.g) !== cw && !(g.weak && cw)){ if(putWord('w', g.g, W.code, W.name, '', g.weak, I)) n++; }
    }
    return n;
  }

  /* ---------- liste des souvenirs ---------- */
  function panel(){
    let m = document.getElementById('memModal');
    if(!m){ m = document.createElement('div'); m.id = 'memModal'; document.body.appendChild(m); m.onclick = e => { if(e.target === m) m.classList.remove('show'); };
      const st = document.createElement('style'); st.textContent = `#memModal{position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,.45);display:none;align-items:flex-end;justify-content:center;} #memModal.show{display:flex;}
        .mm{background:var(--card,#fff);color:var(--plum,#222);width:100%;max-width:520px;max-height:88vh;overflow:auto;border-radius:20px 20px 0 0;padding:18px 16px 22px;box-sizing:border-box;} .mm h3{margin:0 0 4px;} .mm p{margin:0 0 12px;font-size:14px;opacity:.8;line-height:1.45;} .mm h4{margin:16px 0 4px;font-size:15px;}
        .mm-r{display:flex;align-items:center;gap:10px;padding:9px 0;border-top:1px solid rgba(128,128,128,.22);font-size:14px;} .mm-r canvas,.mm-r img{width:44px;height:58px;object-fit:cover;border-radius:8px;flex:none;} .mm-r div{flex:1;min-width:0;} .mm-r small{display:block;opacity:.7;font-size:12.5px;} .mm-r button{border:0;border-radius:10px;padding:10px 11px;font:inherit;font-size:13px;font-weight:700;background:rgba(128,128,128,.16);color:inherit;}`; document.head.appendChild(st); }
    const day = e => new Date(e.at).toLocaleDateString('fr-FR', {day: '2-digit', month: '2-digit'}) + (e.by ? ' · ' + escapeHtml(e.by) : ''), by = (a, b) => a.at < b.at ? 1 : -1;
    const ph = live('p').sort(by), tx = live().filter(e => e.k !== 'p').sort(by), K = {w: 'Wilaya', c: 'Commune', o: 'Bureau'}, ns = P() && P().nameStop ? P().nameStop() : [];
    const btn = id => `<button type="button" data-f="${escapeHtml(id)}">Oublier</button>`;
    m.innerHTML = `<div class="mm"><h3>🧠 Mémoire des corrections</h3><p>Ce que l'app a retenu de vos corrections. « Oublier » si un souvenir est faux.</p>`
      + (ph.length ? `<h4>Modèles (${ph.length})</h4>` + ph.slice(0, 60).map(e => { const c = keyOf(e); return `<div class="mm-r"><canvas data-px="${escapeHtml(e.id)}" width="48" height="48"></canvas><span>→</span>${c ? `<img src="${escapeHtml(c.img)}" alt="">` : ''}<div><b dir="auto">${escapeHtml(e.name || '')}</b><small>${c ? day(e) : 'Article supprimé du stock : plus utilisé'}</small></div>${btn(e.id)}</div>`; }).join('') : '')
      + (tx.length ? `<h4>Lieux (${tx.length})</h4>` + tx.slice(0, 150).map(e => `<div class="mm-r"><div><b><bdi>${escapeHtml(e.raw)}</bdi> → ${escapeHtml(e.to)}</b><small>${K[e.k]} · ${day(e)}${e.amb ? ' · deux sens possibles : l\'app demande' : e.weak ? ' · à confirmer encore une fois' : ''}</small></div>${btn(e.id)}</div>`).join('') : '')
      + (ns.length ? `<h4>Mots qui ne sont pas des noms (${ns.length})</h4>` + ns.map(w => `<div class="mm-r"><div><b><bdi>${escapeHtml(w)}</bdi></b></div>${btn('n:' + w)}</div>`).join('') : '')
      + (!ph.length && !tx.length && !ns.length ? '<p>Rien encore : la mémoire se remplit quand vous corrigez une commande puis l\'enregistrez.</p>' : '') + '<button type="button" class="btn-secondary" id="mm-x" style="width:100%;margin-top:14px;">Fermer</button></div>';
    m.classList.add('show'); m.querySelector('#mm-x').onclick = () => m.classList.remove('show');
    m.querySelectorAll('canvas[data-px]').forEach(c => { const e = mem.get(c.dataset.px); if(!e || !e.px) return; const x = c.getContext('2d'), d = x.createImageData(48, 48); for(let i = 0; i < 2304; i++){ d.data[i * 4] = e.px[i * 3]; d.data[i * 4 + 1] = e.px[i * 3 + 1]; d.data[i * 4 + 2] = e.px[i * 3 + 2]; d.data[i * 4 + 3] = 255; } x.putImageData(d, 0, 0); });
    m.querySelectorAll('[data-f]').forEach(b => b.onclick = async () => { const id = b.dataset.f; b.disabled = true; if(id.startsWith('n:')) P().dropName(id.slice(2)); else await forget(id); toast('Oublié'); panel(); });
  }
  setInterval(start, 3000); setTimeout(start, 500);
  window.tgLearn = {photo, place, learnPhoto, learnText, photoFixes, forget, panel, count: () => live().length, _all: () => [...mem.values()]};
})();
