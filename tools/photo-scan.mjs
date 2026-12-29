// Fabrique zr-worker/photo-scan.js à partir de order-photos.js : le relais reconnaît les photos avec EXACTEMENT la même
// comparaison que l'app. À relancer si order-photos.js change :  node tools/photo-scan.mjs
import fs from 'node:fs';
const src = fs.readFileSync(new URL('../order-photos.js', import.meta.url), 'utf8').split('\n');
const cut = (start, end) => { const i = src.findIndex(l => l.startsWith('  ' + start)); if(i < 0) throw new Error('introuvable : ' + start); if(!end) return src[i].slice(2); const j = src.findIndex((l, n) => n > i && l === '  ' + end); return src.slice(i, j + 1).map(l => l.slice(2)).join('\n'); };
const out = `/* FICHIER FABRIQUÉ par tools/photo-scan.mjs à partir de order-photos.js : ne pas modifier à la main.
   Comparaison des photos sans navigateur : im = {width, height, data (RGBA)}. */
import encodeJpeg from './jpeg-encode.js';
import decodeJpeg from './jpeg.js';
${cut('const G = 16')}
${cut('const SURE')}
// moyenne exacte de chaque case (réduction) ou interpolation (agrandissement)
function scale(im, b, w, h){
  const W = im.width, H = im.height, s = im.data, out = new Uint8ClampedArray(w * h * 4), kx = b.w / w, ky = b.h / h;
  const axis = (n, k, o, max) => Array.from({length: n}, (_, i) => { const l = [];
    if(k <= 1){ const f = Math.min(max - 1, Math.max(0, o + (i + .5) * k - .5)), a = Math.floor(f); l.push([a, 1 - f + a]); if(a + 1 < max) l.push([a + 1, f - a]); }
    else{ const a = o + i * k, e = a + k; for(let p = Math.max(0, Math.floor(a)); p < Math.min(max, Math.ceil(e)); p++) l.push([p, Math.min(e, p + 1) - Math.max(a, p)]); }
    if(!l.length) l.push([Math.min(max - 1, Math.max(0, Math.floor(o + i * k))), 1]);
    const t = l.reduce((x, q) => x + q[1], 0); return l.map(q => [q[0], q[1] / t]); });
  const X = axis(w, kx, b.x, W), Y = axis(h, ky, b.y, H);
  for(let y = 0; y < h; y++) for(let x = 0; x < w; x++){ let r = 0, g = 0, l = 0; for(const [v, q] of Y[y]) for(const [u, p] of X[x]){ const i = (v * W + u) * 4, k = p * q; r += s[i] * k; g += s[i + 1] * k; l += s[i + 2] * k; } const o = (y * w + x) * 4; out[o] = r; out[o + 1] = g; out[o + 2] = l; out[o + 3] = 255; }
  return out;
}
function pixels(im, w, h, b){
  const s = scale(im, b || {x: 0, y: 0, w: im.width, h: im.height}, w, h), o = new Float32Array(w * h * 3);
  for(let i = 0; i < w * h; i++){ o[i * 3] = s[i * 4]; o[i * 3 + 1] = s[i * 4 + 1]; o[i * 3 + 2] = s[i * 4 + 2]; }
  return o;
}
const crop = (im, b) => { const x = Math.max(0, Math.round(b.x)), y = Math.max(0, Math.round(b.y)), w = Math.max(1, Math.min(im.width - x, Math.round(b.w))), h = Math.max(1, Math.min(im.height - y, Math.round(b.h))), d = new Uint8ClampedArray(w * h * 4); for(let j = 0; j < h; j++) d.set(im.data.subarray(((y + j) * im.width + x) * 4, ((y + j) * im.width + x + w) * 4), j * w * 4); return {width: w, height: h, data: d}; };
// juste ce qu'il faut de « canvas » pour découper les captures et recopier leur texte
const document = {createElement: () => { const c = {width: 0, height: 0, data: null}, buf = () => c.data && c.data.length === c.width * c.height * 4 ? c.data : (c.data = new Uint8ClampedArray(c.width * c.height * 4)); let col = [0, 0, 0];
  c.toDataURL = (t, q) => jpg({width: c.width, height: c.height, data: buf()}, 1e6, Math.round((q || .9) * 100));
  const blit = (src, sw, sh, dx, dy) => { const d = buf(); for(let y = 0; y < sh; y++){ const Y = y + dy; if(Y < 0 || Y >= c.height) continue; const x0 = Math.max(0, -dx), x1 = Math.min(sw, c.width - dx); if(x1 > x0) d.set(src.subarray((y * sw + x0) * 4, (y * sw + x1) * 4), (Y * c.width + dx + x0) * 4); } };
  c.getContext = () => ({set fillStyle(v){ col = v === '#fff' ? [255, 255, 255] : (String(v).match(/\\d+/g) || [0, 0, 0]).map(Number); },
    drawImage(im, x, y, w, h){ if(w) c.data = scale(im, {x: 0, y: 0, w: im.width, h: im.height}, w, h); else blit(im.data, im.width, im.height, Math.round(x), Math.round(y)); },
    fillRect(x, y, w, h){ const d = buf(), X0 = Math.max(0, Math.round(x)), X1 = Math.min(c.width, Math.round(x + w)); for(let j = Math.max(0, Math.round(y)); j < Math.min(c.height, Math.round(y + h)); j++) for(let i = X0; i < X1; i++){ const o = (j * c.width + i) * 4; d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = 255; } },
    putImageData(im, x, y){ blit(im.data, im.width, im.height, x, y); },
    getImageData(x, y, w, h){ return !x && !y && w === c.width && h === c.height ? {data: buf(), width: w, height: h} : crop({width: c.width, height: c.height, data: buf()}, {x, y, w, h}); }}); return c; }};
${cut('function photoBox', '}')}
${cut('function gridSim', '}')}
${cut('function sample', '}')}
${cut('function inside', '}')}
const thumbs = new Map();
${cut('const hueOf')}
${cut('const hueShare')}
${cut('function inkHue', '}')}
${cut('function crossed', '}')}
${cut('const near =')}
${cut('const THEMES', '];')}
${cut('const GALLERY', '];')}
${cut('function readChat', '}')}
${cut('const both2')}
${cut('const isSure')}

/* une photo du groupe → ses morceaux (1 photo, ou chaque vignette d'une capture), avec tout ce que l'app calcule pour chacun.
   stock = Map(clé → {px, ar}) ; learned = [{id, key, px, ar}] du plus récent au plus ancien (key vide = article supprimé). */
const cropTo = (im, b, max) => { const k = Math.min(1, max / b.w), w = Math.max(1, Math.round(b.w * k)), h = Math.max(1, Math.round(b.h * k)); return {width: w, height: h, data: scale(im, b, w, h)}; };
const jpg = (im, w, q) => { const u = encodeJpeg(im.width > w ? cropTo(im, {x: 0, y: 0, w: im.width, h: im.height}, w) : im, q).data; let s = ''; for(let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return 'data:image/jpeg;base64,' + btoa(s); };
const isAlbum = ${cut('const isAlbum').replace(/^const isAlbum = /, '')}
export function readPhoto(im, stock, learned){
  const chat = readChat(im), tiles = chat ? chat.tiles : [{x: 0, y: 0, w: im.width, h: im.height}];
  thumbs.clear(); stock.forEach((v, k) => thumbs.set(k, v));
  const all = [...stock].map(([key, v]) => ({key, px: v.px, ar: v.ar}));
  const parts = tiles.map(b => {
    const c = cropTo(im, b, 700), box = photoBox(c), q = pixels(c, P, P, box), ar = box.w / box.h;
    const best = (list, n) => list.map(s => ({s, f: both2(q, ar, s.px, s.ar, true)})).sort((a, b) => b.f - a.f).slice(0, n).map(({s}) => ({id: s.id, key: s.key, sim: both2(q, ar, s.px, s.ar, false)}));
    const m = best(all, 14).sort((a, b) => b.sim - a.sim), l = learned.length ? best(learned, 6).filter(x => x.key).sort((a, b) => b.sim - a.sim) : [];
    let mm = null; if(l[0] && l[0].sim >= .82){ const o = l.find(x => x.key !== l[0].key); mm = {id: l[0].id, key: l[0].key, sim: l[0].sim, sure: l[0].sim >= .92 && (!o || l[0].sim - o.sim >= .03)}; }
    return {chat: !!chat, edge: !!b.edge, w: c.width, h: c.height, px: Uint8Array.from(pixels(c, P, P)), ar: c.width / c.height, crossed: !!chat && crossed({im: c, box}, m), m: m.slice(0, 4).map(x => ({key: x.key, sim: x.sim})), mm, t: jpg(cropTo(c, {x: 0, y: 0, w: c.width, h: c.height}, 260), 110, 65)};
  });
  return {parts, hidden: !!chat && isAlbum(chat.tiles), text: (chat && chat.text) || ''};
}
/* toutes les photos d'une commande, dans l'ordre → lignes de la fiche (mêmes règles que « scan » + « analyze » de l'app) */
export function orderRows(photos){
  const fresh = []; let hidden = false; const texts = [];
  photos.forEach((ph, file) => {
    const from = fresh.length;
    ph.parts.forEach(c => {
      const twin = c.chat && fresh.slice(0, from).find(r => r.chat && Math.max(inside(c.px, c.ar, r.px, r.ar), inside(r.px, r.ar, c.px, c.ar)) > (c.edge || r.edge ? .84 : .9));
      if(twin){ if(c.w * c.h > twin.w * twin.h) Object.assign(twin, c); return; }
      fresh.push(Object.assign({file}, c));
    });
    if(ph.hidden) hidden = true; if(ph.text) texts.push(ph.text);
  });
  const out = [];
  fresh.forEach((r, i) => {
    if(!r.crossed && isSure(r.m) && r.chat && fresh.slice(0, i).find(x => x.sure && x.file !== r.file && x.cands[0] === r.m[0].key && (x.edge || r.edge))) return;
    r.sure = !r.crossed && isSure(r.m); r.cands = r.sure ? [r.m[0].key] : r.m.filter(x => x.sim >= MAYBE).slice(0, 3).map(x => x.key);
    const mm = r.crossed ? null : r.mm; let mem = '';
    if(mm && mm.sure && (mm.sim >= .97 || !r.m[0] || mm.sim >= r.m[0].sim)){ r.sure = true; r.cands = [mm.key]; mem = mm.id; }
    else if(mm && !r.sure) r.cands = [mm.key].concat(r.cands.filter(x => x !== mm.key)).slice(0, 3);
    out.push({f: r.file, t: r.t, s: r.crossed ? 'bar' : r.sure ? 'sure' : r.cands.length ? 'ask' : 'none', key: r.sure ? r.cands[0] : '', ...(mem ? {m: mem} : {}), cands: r.cands});
  });
  return {rows: out, hidden, texts};
}
export const shrink = (url, w, q) => { const b = atob(url.slice(url.indexOf(',') + 1)), u = new Uint8Array(b.length); for(let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return jpg(decodeJpeg(u, {useTArray: true, maxMemoryUsageInMB: 90}), w, q); };
export const print = im => ({px: Uint8Array.from(pixels(im, P, P)), ar: im.width / im.height});
`;
fs.writeFileSync(new URL('../zr-worker/photo-scan.js', import.meta.url), out);
console.log('photo-scan.js', out.length);
