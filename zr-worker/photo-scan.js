/* FICHIER FABRIQUÉ par tools/photo-scan.mjs à partir de order-photos.js : ne pas modifier à la main.
   Comparaison des photos sans navigateur : im = {width, height, data (RGBA)}. */
import encodeJpeg from './jpeg-encode.js';
import decodeJpeg from './jpeg.js';
const G = 16, P = 48;                       // grille de comparaison / taille des vignettes du stock
const SURE = 0.86, GAP = 0.05, MAYBE = 0.6; // sûr / écart avec le 2e / à proposer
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
  c.getContext = () => ({set fillStyle(v){ col = v === '#fff' ? [255, 255, 255] : (String(v).match(/\d+/g) || [0, 0, 0]).map(Number); },
    drawImage(im, x, y, w, h){ if(w) c.data = scale(im, {x: 0, y: 0, w: im.width, h: im.height}, w, h); else blit(im.data, im.width, im.height, Math.round(x), Math.round(y)); },
    fillRect(x, y, w, h){ const d = buf(), X0 = Math.max(0, Math.round(x)), X1 = Math.min(c.width, Math.round(x + w)); for(let j = Math.max(0, Math.round(y)); j < Math.min(c.height, Math.round(y + h)); j++) for(let i = X0; i < X1; i++){ const o = (j * c.width + i) * 4; d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = 255; } },
    putImageData(im, x, y){ blit(im.data, im.width, im.height, x, y); },
    getImageData(x, y, w, h){ return !x && !y && w === c.width && h === c.height ? {data: buf(), width: w, height: h} : crop({width: c.width, height: c.height, data: buf()}, {x, y, w, h}); }}); return c; }};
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
const thumbs = new Map();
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
const near = (a, i, c, t) => Math.abs(a[i] - c[0]) + Math.abs(a[i + 1] - c[1]) + Math.abs(a[i + 2] - c[2]) < t;
const THEMES = [
  {bubble: [[217, 253, 211], [255, 255, 255]], own: [217, 253, 211], bg: [[245, 241, 235], [239, 234, 226], [232, 222, 208]], t: 34},
  {bubble: [[0, 92, 75], [20, 77, 55], [32, 44, 51], [36, 38, 38]], own: null, bg: [[11, 20, 26], [18, 27, 33], [22, 23, 23]], t: 22}
];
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
const both2 = (a, aAr, b, bAr, fast) => Math.max(inside(a, aAr, b, bAr, fast), inside(b, bAr, a, aAr, fast));
const isSure = m => { const a = m[0] ? m[0].sim : 0, g = a - (m[1] ? m[1].sim : 0); return (a >= SURE && g >= GAP) || (a >= .8 && g >= .12); };

/* une photo du groupe → ses morceaux (1 photo, ou chaque vignette d'une capture), avec tout ce que l'app calcule pour chacun.
   stock = Map(clé → {px, ar}) ; learned = [{id, key, px, ar}] du plus récent au plus ancien (key vide = article supprimé). */
const cropTo = (im, b, max) => { const k = Math.min(1, max / b.w), w = Math.max(1, Math.round(b.w * k)), h = Math.max(1, Math.round(b.h * k)); return {width: w, height: h, data: scale(im, b, w, h)}; };
const jpg = (im, w, q) => { const u = encodeJpeg(im.width > w ? cropTo(im, {x: 0, y: 0, w: im.width, h: im.height}, w) : im, q).data; let s = ''; for(let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return 'data:image/jpeg;base64,' + btoa(s); };
const isAlbum = t => t.some((a, i) => { const b = t[i + 1], c = t[i + 2], d = t[i + 3]; const eq = (x, y) => Math.abs(x - y) < a.w * .08; return d && eq(a.y, b.y) && eq(c.y, d.y) && eq(a.x, c.x) && eq(b.x, d.x) && Math.abs(c.y - a.y - a.h) < a.h * .08; });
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
