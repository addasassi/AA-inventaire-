// Fabrique zr-worker/order-read.js à partir des fichiers de l'app : le relais lit le texte d'une commande et découpe les messages
// du groupe avec EXACTEMENT les mêmes règles.  À relancer si order-parse.js, tg-orders.js, tg-learn.js, phone-check.js,
// order-photos.js ou la liste des bureaux (index.html) change :  node tools/order-read.mjs
import fs from 'node:fs';
const file = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8').split('\n');
const cutIn = (L, ind) => (start, end) => { const i = L.findIndex(l => l.startsWith(ind + start)); if(i < 0) throw new Error('introuvable : ' + start); if(end === undefined) return L[i]; const j = L.findIndex((l, n) => n > i && l === ind + end); if(j < 0) throw new Error('fin introuvable : ' + start); return L.slice(i, j + 1).join('\n'); };
const P = cutIn(file('order-parse.js'), '  '), T = cutIn(file('tg-orders.js'), '  '), M = cutIn(file('tg-learn.js'), '  '), C = cutIn(file('phone-check.js'), '  '), O = cutIn(file('order-photos.js'), '  '), H = cutIn(file('index.html'), '');
const norm = (() => { const L = file('order-parse.js'), i = L.findIndex(l => l.startsWith('  const N = s =>')), j = L.findIndex((l, n) => n >= i && /\.trim\(\);\s*$/.test(l)); return L.slice(i, j + 1).join('\n'); })();
const learnConst = (() => { const L = file('tg-learn.js'); return ['  const canon =', '  const PH = ', '  const NOISE = ', '  const exact ='].map(s => { const l = L.find(x => x.startsWith(s)); if(!l) throw new Error(s); return l; }).join('\n'); })();
const full = P('window.parseOrderFull = async function(text){', '};').replace('  window.parseOrderFull = async function(text){', '  async function parseOrderFull(text){').replace(/\};$/, '}');
const out = `/* FICHIER FABRIQUÉ par tools/order-read.mjs à partir des fichiers de l'app : ne pas modifier à la main. */
${H('const ZR_OFFICES = [', '];')}
${H('function normalizeWilayaName', '}')}
${H('function officesForWilaya', '}')}
/* D = {wilayasList, wilayaArList, communesByWilaya, communeArByCode} (listes de l'app), LEARN (meta/parseLearn), words (souvenirs de lieux),
   ai(corps) → réponse de l'IA ou null */
export function makeReader(D){
  const {wilayasList, wilayaArList, communesByWilaya, communeArByCode} = D, LEARN = {aliases: (D.LEARN && D.LEARN.aliases) || [], nameStop: (D.LEARN && D.LEARN.nameStop) || []};
  const window = {phoneClean: null, tgLearn: null, zrCall: async (path, body) => { const data = await D.ai(body); return data ? {ok: true, data} : null; }};
${norm}
${P('const stripAl')}
${P('function lev', '}')}
${P('const ALIAS = {', '};')}
${P('let IDX')}
${P('function buildIndex', '}')}
${P('function idx')}
${P('const unglue')}
${P('function findIn', '}')}
${P('const STOP_AR')}
${P('const STOP_LAT')}
${P('const STOP_RE')}
${P('const HOME_RE')}
${P('const ADDR_RE')}
${P('var NAME_LBL')}
${P('function cleanName', '}')}
${P('function localParse', '}')}
${P('async function aiParse', '}')}
${P('function mergeAi', '}')}
${P('function aiView', '}')}
${P('const sameName')}
${full}
  window.parseTools = {N, stripAl, unglue, lev, findIn, idx, ADDR_RE};
  window.phoneClean = (() => {
${C('const AR = ')}
${C('function clean', '}')}
    return clean; })();
  window.tgLearn = {place: (() => {
    const P = () => window.parseTools, live = k => (D.words || []).filter(e => !e.del && (!k || e.k === k));
${learnConst}
${M('function linesOf', '}')}
${M('function grams')}
${M('function place', '}')}
    return place; })()};
  return {parse: parseOrderFull};
}
${O('const sig = ')}
${O('const CHATTER')}
const window = {};
${O('window.ocrClean = ', '}).join(\'\\n\');')}
export const ocrClean = window.ocrClean;
${T('const PHONE = ')}
${T('const phones = ')}
${T('const isSep = ')}
${T('const live = ')}
${T('function group', '}')}
${T('const textOf = ')}
${T('const V = ').replace(/\/\/.*$/, '')}
export {phones, isSep, live, group, textOf};
export const orderSig = g => V + '|' + sig(g.msgs.map(m => m.id + (m.text || '')).join('|'));
`;
fs.writeFileSync(new URL('../zr-worker/order-read.js', import.meta.url), out);
console.log('order-read.js', out.length);
