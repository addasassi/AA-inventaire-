// Fabrique zr-worker/photo-scan.js à partir de order-photos.js : le relais reconnaît les photos avec EXACTEMENT la même
// comparaison que l'app. À relancer si order-photos.js change :  node tools/photo-scan.mjs
import fs from 'node:fs';
const src = fs.readFileSync(new URL('../order-photos.js', import.meta.url), 'utf8').split('\n');
const cut = (start, end) => { const i = src.findIndex(l => l.startsWith('  ' + start)); if(i < 0) throw new Error('introuvable : ' + start); if(!end) return src[i].slice(2); const j = src.findIndex((l, n) => n > i && l === '  ' + end); return src.slice(i, j + 1).map(l => l.slice(2)).join('\n'); };
const out = `/* FICHIER FABRIQUÉ par tools/photo-scan.mjs à partir de order-photos.js : ne pas modifier à la main.
   Comparaison des photos sans navigateur : im = {width, height, data (RGBA)}. */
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
// juste ce qu'il faut de « canvas » pour découper les captures ; le texte n'est pas lu ici
const document = {createElement: () => { const c = {width: 0, height: 0, data: null, toDataURL: () => ''}; c.getContext = () => ({
  drawImage(im, x, y, w, h){ if(w) c.data = scale(im, {x: 0, y: 0, w: im.width, h: im.height}, w, h); }, fillRect(){}, putImageData(){},
  getImageData(x, y, w, h){ if(!x && !y && w === c.width && h === c.height) return {data: c.data}; return crop({width: c.width, height: c.height, data: c.data}, {x, y, w, h}); }}); return c; }};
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

/* photos d'un message → [{key, sim}] : seulement les modèles reconnus à coup sûr (mêmes seuils que l'app).
   stock = Map(clé → {px, ar}) ; learned = [{px, ar, key}] : photos déjà corrigées par l'équipe */
export function scan(im, stock, learned){
  const chat = readChat(im), parts = chat ? chat.tiles.map(b => crop(im, b)) : [im], out = [];
  thumbs.clear(); stock.forEach((v, k) => thumbs.set(k, v));
  for(const p of parts){
    const box = photoBox(p), q = pixels(p, P, P, box), ar = box.w / box.h;
    const best = (list, n) => list.map(s => ({s, f: both2(q, ar, s.px, s.ar, true)})).sort((a, b) => b.f - a.f).slice(0, n).map(({s}) => ({key: s.key, sim: both2(q, ar, s.px, s.ar, false)})).sort((a, b) => b.sim - a.sim);
    const m = best([...stock].map(([key, v]) => ({key, px: v.px, ar: v.ar})), 14);
    if(chat && crossed({im: p, box}, m)){ out.push({bar: true}); continue; }
    const l = learned && learned.length ? best(learned, 6) : [], a = l[0], other = a && l.find(x => x.key !== a.key);
    if(a && a.sim >= .92 && (!other || a.sim - other.sim >= .03) && (a.sim >= .97 || !m[0] || a.sim >= m[0].sim)) out.push({...a, sure: true, mem: true});
    else out.push({...(m[0] || {key: '', sim: 0}), sure: isSure(m), next: m[1] ? m[1].sim : 0});
  }
  return out;
}
export const print = im => ({px: Uint8Array.from(pixels(im, P, P)), ar: im.width / im.height});
`;
fs.writeFileSync(new URL('../zr-worker/photo-scan.js', import.meta.url), out);
console.log('photo-scan.js', out.length);
