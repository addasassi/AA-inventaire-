/* =====================================================================
   Atelier Stock ⇄ ZR Express (nouvelle plateforme api.zrexpress.app)
   Cloudflare Worker — à coller dans un Worker nommé « atelier-zr ».

   Secrets à ajouter dans Cloudflare (Settings → Variables and Secrets) :
     ZR_API_KEY  = la clé API (Secret Key) de ZR Express
     ZR_TENANT   = le Tenant ID de ZR Express
   Déclencheur Cron (Settings → Triggers → Cron) : toutes les 10 minutes

   Ce que fait le Worker :
   - POST /send   {id}  → crée le colis ZR d'une commande (une seule fois)
   - POST /label  {id}  → lien PDF de l'étiquette
   - POST /track  {id}  → met à jour l'état du colis tout de suite
   - POST /test         → vérifie les identifiants ZR
   - Toutes les 10 min : envoie les commandes reportées arrivées à date,
     réessaie les envois ratés, et met à jour l'état des colis en cours.
   Les identifiants ZR restent ici : ils ne sont jamais dans l'application.
   ===================================================================== */

import decodeJpeg from './jpeg.js';
import {readPhoto, orderRows, shrink} from './photo-scan.js';
import {makeReader, ocrClean, group as tgGroup, textOf, orderSig, phones as tgPhones} from './order-read.js';

const ZR = 'https://api.zrexpress.app/api/v1';
const FS_PROJECT = 'aa-inventaire';
const FS_KEY = 'AIzaSyAfMIEi1MynF82Jp1j1J1BFQM5w8182JTo';
const FS = `https://firestore.googleapis.com/v1/projects/${FS_PROJECT}/databases/(default)/documents`;
/* 🔐 Firestore : le relais lit / écrit avec le compte de service (FCM_SA), pas en anonyme.
   Indispensable quand les règles Firestore n'acceptent plus que les utilisateurs connectés. */
const realFetch = globalThis.fetch.bind(globalThis);
/* 📊 Cloudflare (offre gratuite) : 50 appels réseau maximum par passage du cron. Au-delà, TOUS les appels
   échouent en silence (suivi ZR + notifications). On les compte pour s'arrêter avant la limite. */
let subreq = 0;
const rawFetch = (input, init) => { subreq++; return realFetch(input, init); };
/* ⛔ limite gratuite Firebase (50 000 lectures / 20 000 écritures par jour) : Firestore répond 429 jusqu'à minuit en Californie.
   On retient le dernier refus et la dernière réponse correcte, pour le dire clairement dans l'app (/quota). */
const quota = {r: {no: 0, ok: 0}, w: {no: 0, ok: 0}};
const quotaNote = (url, init, status) => {
  const k = /:(runQuery|batchGet)/.test(url) || !init || !init.method || init.method === 'GET' ? 'r' : 'w';
  if(status === 429) quota[k].no = Date.now(); else if(status < 400) quota[k].ok = Date.now();
};
// prochain minuit à Los Angeles (9:00 en Algérie l'hiver, 8:00 l'été)
function quotaReset(now = Date.now()){
  const f = new Intl.DateTimeFormat('en-GB', {timeZone: 'America/Los_Angeles', day: '2-digit', hour: '2-digit', hourCycle: 'h23'});
  const part = t => Object.fromEntries(f.formatToParts(new Date(t)).map(x => [x.type, x.value])), day = part(now).day;
  let t = Math.ceil(now / 36e5) * 36e5; for(let i = 0; i < 26 && part(t).day === day; i++) t += 36e5;
  return new Date(t).toISOString();
}
let quotaAt = 0;
async function quotaState(){
  if(Date.now() - quotaAt > 60000){ quotaAt = Date.now(); await fetch(`${FS}/meta/settings?mask.fieldPaths=none&key=${FS_KEY}`).then(r => r.body && r.body.cancel()).catch(() => {}); }   // 1 lecture par minute au plus
  const no = q => q.no > q.ok && Date.now() - q.no < 15 * 60000, r = no(quota.r), w = no(quota.w);
  return {ok: true, full: r || w, lecture: r, ecriture: w, ...(r || w ? {reset: quotaReset()} : {})};
}
globalThis.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : (input && input.url) || '', fsUrl = url.startsWith('https://firestore.googleapis.com/');
  if(fsUrl && FCM_SA){
    const a = await saAccess('https://www.googleapis.com/auth/datastore').catch(() => null);
    if(a){
      const h = Object.assign({}, (init && init.headers) || {}, {Authorization: 'Bearer ' + a.token});
      const r = await rawFetch(input, Object.assign({}, init || {}, {headers: h}));
      if(r.status !== 401 && r.status !== 403){ quotaNote(url, init, r.status); return r; }
    }
  }
  const r = await rawFetch(input, init); if(fsUrl) quotaNote(url, init, r.status); return r;
};
const TRACK_EVERY_MS = 30 * 60 * 1000;   // état des colis : toutes les 30 min
const MAX_ATTEMPTS = 5;

const WILAYAS = ["Adrar","Chlef","Laghouat","Oum El Bouaghi","Batna","Bejaia","Biskra","Bechar","Blida","Bouira",
  "Tamanrasset","Tebessa","Tlemcen","Tiaret","Tizi Ouzou","Alger","Djelfa","Jijel","Setif","Saida","Skikda",
  "Sidi Bel Abbes","Annaba","Guelma","Constantine","Medea","Mostaganem","MSila","Mascara","Ouargla","Oran",
  "El Bayadh","Illizi","Bordj Bou Arreridj","Boumerdes","El Tarf","Tindouf","Tissemsilt","El Oued","Khenchela",
  "Souk Ahras","Tipaza","Mila","Ain Defla","Naama","Ain Temouchent","Ghardaia","Relizane","El MGhair",
  "El Meniaa","Ouled Djellal","Bordj Badji Mokhtar","Beni Abbes","Timimoun","Touggourt","Djanet","In Salah","In Guezzam"];

/* ---------- États ZR → étape simple pour l'app ---------- */
const STAGES = {
  livre:'delivered', 'livre au client':'delivered', encaisse:'delivered', recouvert:'delivered',
  retour_sous_traitant:'returned', colis_recupere:'returned', attente_recuperation_fournisseur:'returned',
  reinjecte_dans_stock:'returned', recupere_par_fournisseur:'returned', remboursement_reinjecte:'returned',
  en_livraison:'out_for_delivery', sortie_en_livraison:'out_for_delivery',
  commande_recue:'created', en_traitement:'created', appel_confirmation:'created', commande_confirmee:'created',
  en_preparation:'created', pret_a_expedier:'created',
  annule:'cancelled', commande_annulee:'cancelled', supprime:'cancelled', colis_supprime:'cancelled',
  confirme_au_bureau:'in_transit', confirme_chez_partenaire:'in_transit', dispatch:'in_transit', vers_wilaya:'in_transit'
};
const strip = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/['’`]/g, '');
const norm = s => strip(s).toLowerCase().replace(/[\s_-]+/g, ' ').trim();
function stageOf(state){
  if(!state) return null;
  for(const v of [state.name, state.description]){
    if(!v) continue;
    const k = strip(v).toLowerCase().trim();
    if(STAGES[k]) return STAGES[k];
    if(STAGES[k.replace(/\s+/g, '_')]) return STAGES[k.replace(/\s+/g, '_')];
  }
  return null;
}

/* ---------- Situation de livraison (Ne répond pas 1/2/3, Commune erronée, SMS envoyé…) ----------
   ZR la donne à part de l'état. On cherche tout champ « situation » du colis
   (texte, objet {name/description/label} ou liste → la dernière). */
const isUuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.trim());
function txt(v){
  if(!v) return '';
  if(typeof v === 'string') return isUuid(v) ? '' : v;
  if(Array.isArray(v)) return v.length ? txt(v[v.length - 1]) : '';
  if(typeof v === 'object') return txt(v.description || v.label || v.title || v.name || v.situation || v.value || '');
  return '';
}
function situationOf(p){
  if(!p || typeof p !== 'object') return '';
  // ZR : situation = {id, name} ; on ignore les identifiants (situationId, UUID…)
  const keys = Object.keys(p).filter(k => /situation/i.test(k) && !/id$/i.test(k)).sort((a, b) => (a === 'situation' ? -1 : 0) - (b === 'situation' ? -1 : 0));
  for(const k of keys){ const t = txt(p[k]); if(t) return t; }
  for(const k of ['lastAttempt', 'deliveryAttempt', 'attempt', 'lastEvent']){
    if(p[k] && typeof p[k] === 'object'){ const t = situationOf(p[k]); if(t) return t; }
  }
  return '';
}
// date à laquelle le colis est reporté (champ du colis ou date écrite dans la situation / le commentaire)
function toIsoDay(v){
  if(!v || typeof v !== 'string') return '';
  let m = v.match(/(\d{4})-(\d{2})-(\d{2})/); if(m) return m[1] + '-' + m[2] + '-' + m[3];
  m = v.match(/\b(\d{1,2})[\/.-](\d{1,2})(?:[\/.-](\d{2,4}))?\b/);
  if(m){ const y = m[3] ? (m[3].length === 2 ? '20' + m[3] : m[3]) : String(new Date().getFullYear()); const d = Number(m[1]), mo = Number(m[2]); if(d >= 1 && d <= 31 && mo >= 1 && mo <= 12) return y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0'); }
  return '';
}
function reportDateOf(p, depth){
  depth = depth || 0;
  if(!p || typeof p !== 'object' || depth > 3) return '';
  for(const k of Object.keys(p)){
    if(/report|postpon|resched|deferr|schedul|planned|nextattempt|nextdelivery|newdate/i.test(k)){
      const v = p[k];
      const d = typeof v === 'string' ? toIsoDay(v) : (v && typeof v === 'object' ? reportDateOf(v, depth + 1) : '');
      if(d) return d;
    }
  }
  for(const k of Object.keys(p)){
    const v = p[k];
    if(/situation|comment|note|remark|attempt|metadata|meta$/i.test(k) || (depth > 0 && /name|description|label|title/i.test(k))){
      if(typeof v === 'string' && /report/i.test(v)){ const d = toIsoDay(v.replace(/^[^]*?report\w*/i, '')); if(d) return d; }
      if(v && typeof v === 'object'){ const d = reportDateOf(v, depth + 1); if(d) return d; }
    }
  }
  return '';
}
function noteOf(p){
  const s = p && (p.situation || p.lastSituation);
  const md = (s && typeof s === 'object' && s.metadata) || {};
  const c = s && typeof s === 'object' ? (md.comment || md.reason || s.comment || s.note || s.remark || s.observation) : '';
  return typeof c === 'string' ? c.slice(0, 200) : '';
}
const isNoSituation = t => !t || /pas de situation/i.test(strip(t));

/* ---------- Firestore (REST) ---------- */
function toFs(v){
  if(v === null || v === undefined) return {nullValue: null};
  if(typeof v === 'boolean') return {booleanValue: v};
  if(typeof v === 'number') return Number.isInteger(v) ? {integerValue: String(v)} : {doubleValue: v};
  if(Array.isArray(v)) return {arrayValue: {values: v.map(toFs)}};
  if(typeof v === 'object'){ const f = {}; for(const k in v) f[k] = toFs(v[k]); return {mapValue: {fields: f}}; }
  return {stringValue: String(v)};
}
function fromFs(v){
  if(!v) return null;
  if('stringValue' in v) return v.stringValue;
  if('integerValue' in v) return Number(v.integerValue);
  if('doubleValue' in v) return v.doubleValue;
  if('booleanValue' in v) return v.booleanValue;
  if('nullValue' in v) return null;
  if('timestampValue' in v) return v.timestampValue;
  if('mapValue' in v){ const o = {}, f = v.mapValue.fields || {}; for(const k in f) o[k] = fromFs(f[k]); return o; }
  if('arrayValue' in v) return (v.arrayValue.values || []).map(fromFs);
  return null;
}
const FIELDS = ['customer', 'total', 'zr', 'zrDesc', 'deferred', 'deferredDate', 'createdAt'];

async function getOrder(id){
  const mask = FIELDS.map(f => 'mask.fieldPaths=' + f).join('&');
  const r = await fetch(`${FS}/orders/${encodeURIComponent(id)}?${mask}&key=${FS_KEY}`);
  if(r.status === 404) return null;
  if(!r.ok) throw new Error('Firestore ' + r.status);
  const j = await r.json();
  const o = fromFs({mapValue: {fields: j.fields || {}}});
  o.id = id; o._updateTime = j.updateTime;
  return o;
}
// Écrit seulement le champ zr de la commande. Avec updateTime : échoue si quelqu'un l'a modifiée entre-temps (verrou).
async function saveZr(id, zr, updateTime){
  let url = `${FS}/orders/${encodeURIComponent(id)}?updateMask.fieldPaths=zr&key=${FS_KEY}`;
  url += updateTime ? `&currentDocument.updateTime=${encodeURIComponent(updateTime)}` : '&currentDocument.exists=true';
  const r = await fetch(url, {method: 'PATCH', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({fields: {zr: toFs(zr)}})});
  if(!r.ok) return null;
  return (await r.json()).updateTime;
}
/* inTransit = true : seulement les colis pas encore finis (en route / à envoyer). Avant, la liste « active » comptait aussi
   les colis livrés pas encore encaissés (30 jours) : au-delà de 300, des colis EN ROUTE n'étaient jamais suivis
   par le relais → « Ne répond pas / Annulée » vus seulement en ouvrant l'app. */
async function activeOrders(inTransit, limit = 300){
  return ordersWhere(inTransit
    ? {fieldFilter: {field: {fieldPath: 'zr.status'}, op: 'IN', value: {arrayValue: {values: ['queued', 'sending', 'sent', 'error'].map(v => ({stringValue: v}))}}}}
    : {fieldFilter: {field: {fieldPath: 'zr.active'}, op: 'EQUAL', value: {booleanValue: true}}}, limit);
}
async function ordersWhere(where, limit){
  const r = await fetch(`${FS}:runQuery?key=${FS_KEY}`, {method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({structuredQuery: {
      from: [{collectionId: 'orders'}],
      where,
      select: {fields: FIELDS.map(f => ({fieldPath: f}))},
      limit
    }})});
  if(!r.ok) throw new Error('Firestore query ' + r.status);
  const rows = await r.json();
  return rows.filter(x => x.document).map(x => {
    const o = fromFs({mapValue: {fields: x.document.fields || {}}});
    o.id = x.document.name.split('/').pop(); o._updateTime = x.document.updateTime;
    return o;
  });
}

/* ---------- Tenant : secret ZR_TENANT, sinon trouvé tout seul via GET /users/profile ---------- */
let tenantCache = '', tenantName = '', tenantDiag = '', authMode = 'key';
async function tenantOf(env){
  if((env.ZR_TENANT || '').trim()) return env.ZR_TENANT.trim();
  if(tenantCache) return tenantCache;
  if(!env.ZR_API_KEY) return '';
  try{
    // essaie la clé en X-Api-Key, puis en Bearer (les deux sont acceptés par l'API selon la doc)
    const key = String(env.ZR_API_KEY).trim().replace(/^"+|"+$/g, '');
    let r = await fetch(ZR + '/users/profile', {headers: {Accept: 'application/json', 'X-Api-Key': key}});
    let raw = await r.text();
    if(!r.ok){
      const r2 = await fetch(ZR + '/users/profile', {headers: {Accept: 'application/json', Authorization: 'Bearer ' + key}});
      const raw2 = await r2.text();
      if(r2.ok){ r = r2; raw = raw2; authMode = 'bearer'; }
      else{ tenantDiag = 'profile HTTP ' + r.status + ' / bearer ' + r2.status + ' — clé de ' + key.length + ' caractères'; return ''; }
    }
    let me = {}; try{ me = JSON.parse(raw); }catch(e){}
    const ms = (me && me.memberships) || [];
    const m = ms.find(x => x.isDefault && x.isActive && x.tenantId) || ms.find(x => x.isActive && x.tenantId) || ms.find(x => x.tenantId);
    if(m){ tenantCache = m.tenantId; tenantName = m.tenantName || ''; }
    else tenantDiag = 'profile OK mais aucun tenant (' + ms.length + ' membership)';
  }catch(e){ tenantDiag = 'profile erreur ' + (e.message || e); }
  return tenantCache;
}

/* ---------- ZR Express ---------- */
class ZrError extends Error { constructor(msg, permanent, status){ super(msg); this.permanent = permanent; this.status = status || 0; } }
function authHeaders(env, mode){
  const key = String(env.ZR_API_KEY || '').trim().replace(/^"+|"+$/g, '');
  return mode === 'bearer' ? {Authorization: 'Bearer ' + key} : {'X-Api-Key': key};
}
async function zr(env, path, init = {}){
  const tenant = await tenantOf(env);
  const send = mode => fetch(ZR + path, {...init, headers: {'Content-Type': 'application/json', Accept: 'application/json',
    ...authHeaders(env, mode), 'X-Tenant': tenant}});
  let r = await send(authMode);
  if(r.status === 401){                                   // l'autre façon d'envoyer la clé
    const other = authMode === 'bearer' ? 'key' : 'bearer';
    const r2 = await send(other);
    if(r2.status !== 401){ authMode = other; r = r2; }
  }
  let body = null; try{ body = await r.json(); }catch(e){}
  if(!r.ok){
    const b = body || {};
    let errs = '';
    if(Array.isArray(b.errors)) errs = b.errors.map(e => typeof e === 'string' ? e : (e.description || e.message || JSON.stringify(e))).join(' | ');
    else if(b.errors && typeof b.errors === 'object') errs = Object.entries(b.errors).map(([k, v]) => k + ': ' + [].concat(v).join(', ')).join(' | ');
    const msg = [b.title, b.detail, errs].filter(Boolean).join(' — ') || b.message || ('HTTP ' + r.status);
    throw new ZrError(msg, r.status >= 400 && r.status < 500 && r.status !== 429 && r.status !== 401 && r.status !== 403, r.status);
  }
  return body;
}
async function territories(env, keyword, extra = {}){
  const b = await zr(env, '/territories/search', {method: 'POST', body: JSON.stringify({keyword, pageSize: 50, pageNumber: 1, ...extra})});
  return (b && b.items) || [];
}
const cityCache = new Map();
async function resolveCity(env, code, name){
  if(cityCache.has(code)) return cityCache.get(code);
  const ok = t => t.code === code && t.level === 'wilaya';
  let c = (await territories(env, strip(name))).find(ok);
  if(!c) c = (await territories(env, String(code), {pageSize: 200})).find(ok);
  if(!c) throw new ZrError(`ZR ne livre pas la wilaya ${code} (${name})`, true);
  cityCache.set(code, c);
  return c;
}
// clé tolérante : accents, espaces, tirets, lettres doublées, ou/u, y/i, e muet…
// « Honaïne » = « Honnaine », « Beni-Slimane » = « Béni Slimane », « Ouled » = « Oulad »
function fuzzyKey(s){
  return strip(s).toLowerCase()
    .replace(/[^a-z]/g, '')
    .replace(/oul[ae]d/g, 'uld').replace(/ou/g, 'u').replace(/y/g, 'i')
    .replace(/(.)\1+/g, '$1')
    .replace(/e(?=[^aeiou]|$)/g, '')
    .replace(/^el|^al/, '');
}
function lev(a, b){
  const m = a.length, n = b.length; if(!m || !n) return Math.max(m, n);
  let prev = Array.from({length: n + 1}, (_, j) => j);
  for(let i = 1; i <= m; i++){
    const cur = [i];
    for(let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
let allTerr = null, allTerrAt = 0;
async function allTerritories(env){
  if(allTerr && Date.now() - allTerrAt < 6 * 3600 * 1000) return allTerr;
  const all = [];
  for(let page = 1; page <= 10; page++){
    const b = await zr(env, '/territories/search', {method: 'POST', body: JSON.stringify({pageSize: 1000, pageNumber: page})});
    const items = (b && b.items) || [];
    all.push(...items);
    if(items.length < 1000 || page >= ((b && b.totalPages) || 1)) break;
  }
  allTerr = all; allTerrAt = Date.now();
  return all;
}
async function resolveDistrict(env, commune, city, pickup){
  const items = (await territories(env, strip(commune), pickup ? {deliveryType: {value: 'pickup-point'}} : {}))
    .filter(t => t.level === 'commune');
  let d = items.find(t => t.parentId === city.id && norm(t.name) === norm(commune))
       || items.find(t => t.parentId === city.id);
  if(!d){
    // orthographe différente de celle de ZR : on compare avec toutes les communes de la wilaya
    try{
      const list = (await allTerritories(env)).filter(t => t.level === 'commune' && t.parentId === city.id);
      const k = fuzzyKey(commune);
      d = list.find(t => fuzzyKey(t.name) === k);
      if(!d && k.length >= 4){
        let best = null, bestD = 99;
        list.forEach(t => { const dd = lev(fuzzyKey(t.name), k); if(dd < bestD){ bestD = dd; best = t; } });
        if(best && bestD <= Math.max(1, Math.floor(k.length / 5))) d = best;     // 1 faute pour 5 lettres
      }
    }catch(e){}
  }
  if(!d) d = items.find(t => norm(t.name) === norm(commune) && t.parentId === city.id);
  if(!d) throw new ZrError(`Commune « ${commune} » introuvable chez ZR (wilaya ${city.name || ''})`, true);
  return d;
}
let hubCache = null, hubTime = 0;
async function hubs(env){
  if(hubCache && Date.now() - hubTime < 6 * 3600 * 1000) return hubCache;
  const out = [];
  for(let p = 1; p <= 10; p++){
    const b = await zr(env, '/hubs/search', {method: 'POST', body: JSON.stringify({pageSize: 200, pageNumber: p})});
    const items = (b && b.items) || [];
    out.push(...items);
    if(!items.length || p >= ((b && b.totalPages) || 1)) break;
  }
  hubCache = out; hubTime = Date.now();
  return out;
}
const officeName = c => String(c || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
async function resolveHub(env, city, communeRaw){
  const commune = officeName(communeRaw);
  // « Constantine (Zouaghi) (Bureau) » → on essaie d'abord « Zouaghi » (le quartier du bureau), puis « Constantine »
  const inner = [...String(communeRaw || '').matchAll(/\(([^)]+)\)/g)].map(m => m[1].trim())
    .filter(t => !/^(bureau|centre de tri|agence|point relais|hub|stop ?desk)$/i.test(t));
  const base = commune.replace(/\s*\([^)]*\)/g, '').trim();
  // anciens noms de la liste de l'app → nom actuel chez ZR (essayés juste après le quartier)
  const ALIAS = {'el menzah': 'belle vue', 'ville nouvelle': 'nouvelle ville'};
  const aliases = [...inner, commune].map(n => ALIAS[norm(n)]).filter(Boolean);
  const names = [...new Set([...inner, ...aliases, commune, base].filter(Boolean))];
  const list = (await hubs(env)).filter(h => h.isPickupPoint !== false);
  const inCity = list.filter(h => h.address && h.address.cityTerritoryId === city.id);
  let h = null;
  for(const nm of names){
    const n = norm(nm);
    if(!n) continue;
    h = inCity.find(x => norm(x.name) === n)
      || inCity.find(x => norm(x.name).split(' ').includes(n))
      || inCity.find(x => norm(x.name).includes(n))
      || (n.length >= 5 ? list.find(x => norm(x.name).includes(n)) : null);
    if(h) break;
  }
  if(!h){
    let district = null;
    try{ district = await resolveDistrict(env, inner[0] || base || commune, city, true); }catch(e){}
    h = (district && list.find(x => x.address && x.address.districtTerritoryId === district.id)) || (inCity.length === 1 ? inCity[0] : null);
  }
  if(!h) throw new ZrError(`Bureau Stop Desk « ${commune} » introuvable chez ZR (bureaux de la wilaya : ${inCity.map(x => x.name).join(', ') || 'aucun'})`, true);
  return h;
}
function phoneIntl(p){
  p = String(p || '').replace(/[^\d+]/g, '');
  if(p.startsWith('+')) return p;
  if(p.startsWith('00')) return '+' + p.slice(2);
  if(p.startsWith('0')) return '+213' + p.slice(1);
  if(p.startsWith('213')) return '+' + p;
  return '+213' + p;
}
function wilayaCodeOf(c){
  const n = Number(c.wilayaCode);
  if(n >= 1 && n <= 58) return n;
  const k = norm(c.wilaya);
  const i = WILAYAS.findIndex(w => norm(w) === k);
  return i >= 0 ? i + 1 : 0;
}

async function createParcel(env, o){
  const c = o.customer || {};
  if(!c.name || !c.phone) throw new ZrError('Nom ou téléphone manquant', true);
  const code = wilayaCodeOf(c);
  if(!code) throw new ZrError(`Wilaya « ${c.wilaya || ''} » non reconnue`, true);
  const pickup = c.deliveryType === 'stopdesk';
  if(!c.commune) throw new ZrError(pickup ? 'Bureau Stop Desk manquant' : 'Commune manquante', true);
  const phone = phoneIntl(c.phone);
  const city = await resolveCity(env, code, WILAYAS[code - 1]);
  let cityId, districtId, hubId = null;
  if(pickup){
    const h = await resolveHub(env, city, c.commune);
    hubId = h.id;
    cityId = (h.address && h.address.cityTerritoryId) || city.id;
    districtId = h.address && h.address.districtTerritoryId;
    if(!districtId) districtId = (await resolveDistrict(env, officeName(c.commune), city, true)).id;
  }else{
    cityId = city.id;
    districtId = (await resolveDistrict(env, c.commune, city, false)).id;
  }
  // 2e numéro (facultatif) → number2 ; si ZR le refuse, on renvoie sans lui
  const phone2 = c.phone2 && String(c.phone2).replace(/\D/g, '') !== String(c.phone).replace(/\D/g, '') ? phoneIntl(c.phone2) : '';
  let phones = phone2 ? {number1: phone, number2: phone2} : {number1: phone};
  let cust = await zr(env, '/customers/individual', {method: 'POST', body: JSON.stringify({name: c.name, phone: phones})}).catch(e => { if(!phone2) throw e; return null; });
  if(!cust && phone2){ phones = {number1: phone}; cust = await zr(env, '/customers/individual', {method: 'POST', body: JSON.stringify({name: c.name, phone: phones})}); }
  if(!cust || !cust.id) throw new ZrError('Création du client ZR impossible', false);
  const amount = Math.round(Number(o.total) || 0);
  const desc = 'ملابس نسائية';   // toujours ce texte sur le bordereau
  const parcelBody = ph => JSON.stringify({
    customer: {customerId: cust.id, name: c.name, phone: ph},
    deliveryAddress: {cityTerritoryId: cityId, districtTerritoryId: districtId, street: pickup ? null : (c.address || null)},
    deliveryType: pickup ? 'pickup-point' : 'home',
    amount, description: desc, externalId: o.id,
    orderedProducts: [{productName: desc, unitPrice: amount, quantity: 1, stockType: 'none'}],
    ...(hubId ? {hubId} : {})
  });
  let created;
  try{ created = await zr(env, '/parcels', {method: 'POST', body: parcelBody(phones)}); }
  catch(e){ if(!phones.number2) throw e; created = await zr(env, '/parcels', {method: 'POST', body: parcelBody({number1: phone})}); }
  if(!created || !created.id) throw new ZrError('ZR n\'a pas renvoyé de colis', false);
  let parcel = null;
  for(let i = 0; i < 3 && !(parcel && parcel.trackingNumber); i++){
    if(i) await new Promise(r => setTimeout(r, 1500));
    parcel = await zr(env, '/parcels/' + created.id).catch(() => null);
  }
  return {parcelId: created.id, tracking: (parcel && parcel.trackingNumber) || '', state: parcel && parcel.state};
}

/* 📎 Colis déjà créé à la main sur le site ZR : retrouvé par son n° de suivi ou par le téléphone de la cliente (lecture seule).
   Réservé aux comptes de l'app : la réponse contient des noms et des numéros. */
async function findParcels(env, b){
  if(typeof b.auth !== 'string' || b.auth.length < 100) return json({ok: false, error: 'Reconnectez-vous'}, 403);
  const a = await realFetch(`${FS}/orders/_acces`, {headers: {Authorization: 'Bearer ' + b.auth}});   // ce sont les règles Firestore qui décident
  if(!a.ok && a.status !== 404) return json({ok: false, error: a.status === 429 ? 'Limite Firebase du jour atteinte' : 'Reconnectez-vous'}, a.status === 429 ? 503 : 403);
  const d9 = x => String(x || '').replace(/\D/g, '').slice(-9);
  const telsOf = p => [...new Set((JSON.stringify([p.customer, p.recipient, p.phone, p.customerPhone]) || '').match(/\+?\d[\d ]{8,14}/g) || [])].map(d9).filter(x => x.length === 9);
  const view = p => { const c = p.customer || p.recipient || {}, am = [p.amount, p.totalAmount, p.codAmount].find(x => x != null && Number.isFinite(Number(x)));
    return {parcelId: p.id, tracking: p.trackingNumber || '', name: String(c.name || p.customerName || c.fullName || ''), tels: telsOf(p), amount: am == null ? null : Number(am), at: p.createdAt || '',
      state: (p.state && (p.state.description || p.state.name)) || '', stage: p.isReturn === true ? 'returned' : stageOf(p.state) || 'created', ext: String(p.externalId || '')}; };
  let l = [];
  if(b.tracking){
    const t = String(b.tracking).trim().slice(0, 60);
    if(!/^[\w-]{5,60}$/.test(t)) return json({ok: false, error: 'N° de suivi incorrect'}, 400);
    try{ const p = await zr(env, '/parcels/' + encodeURIComponent(t)); if(p && p.id) l = [p]; }catch(e){ if(e.status !== 404 && e.status !== 400) throw e; }
  }else{
    const tel = d9(b.phone); if(tel.length !== 9) return json({ok: false, error: 'Téléphone incorrect'}, 400);
    const search = async x => { const r = await zr(env, '/parcels/search', {method: 'POST', body: JSON.stringify({pageNumber: 1, orderBy: ['createdAt desc'], ...x})}); return (r && (r.items || r.data)) || []; };
    // par le numéro ; si ZR ne cherche pas dans les téléphones : dans les 200 derniers colis
    l = (await search({keyword: tel, pageSize: 20}).catch(() => [])).filter(p => telsOf(p).includes(tel));
    if(!l.length) l = (await search({pageSize: 200})).filter(p => telsOf(p).includes(tel));
    l = l.slice(0, 6);
  }
  // fiche complète (la liste de ZR peut être résumée) puis : déjà rattaché à une autre commande de l'app ?
  const out = [];
  for(const p of l){
    let v = view(p); if(!b.tracking && (v.amount == null || !v.tracking || !v.name)) v = view(await zr(env, '/parcels/' + p.id).catch(() => p));
    if(v.stage === 'cancelled') continue;
    const o = (await ordersWhere({fieldFilter: {field: {fieldPath: 'zr.parcelId'}, op: 'EQUAL', value: {stringValue: v.parcelId}}}, 1))[0];
    v.used = o ? {id: o.id, name: (o.customer || {}).name || ''} : null; out.push(v);
  }
  return json({ok: true, list: out});
}

/* ---------- Envoi d'une commande (idempotent + verrou) ---------- */
async function sendOrder(env, id, force, auto){
  const o = await getOrder(id);
  if(!o) return {ok: false, error: 'Commande introuvable'};
  const z = o.zr || {};
  if(z.parcelId) return {ok: true, zr: z};                           // déjà envoyée
  if(!force && z.status === 'error') return {ok: false, zr: z};
  if(auto && z.status !== 'queued' && z.status !== 'sending') return {ok: false, zr: z};   // annulée entre-temps dans l'app
  if(z.status === 'sending' && Date.now() - Date.parse(z.updatedAt || 0) < 3 * 60 * 1000) return {ok: true, zr: z};
  const now = new Date().toISOString();
  const lockTime = await saveZr(id, {...z, status: 'sending', active: true, updatedAt: now}, o._updateTime);
  if(!lockTime) return {ok: true, zr: z};                           // un autre envoi est en cours
  try{
    const p = await createParcel(env, o);
    const nz = {status: 'sent', active: true, parcelId: p.parcelId, tracking: p.tracking,
      state: (p.state && (p.state.description || p.state.name)) || 'Commande reçue', stage: stageOf(p.state) || 'created', situation: '',
      sentAt: now, updatedAt: new Date().toISOString(), lastCheck: Date.now(), error: '', attempts: (z.attempts || 0) + 1};
    await saveZr(id, nz);
    return {ok: true, zr: nz};
  }catch(e){
    const attempts = (z.attempts || 0) + 1;
    const permanent = e.permanent || attempts >= MAX_ATTEMPTS;
    const nz = {...z, status: permanent ? 'error' : 'queued', active: !permanent, error: e.message || String(e),
      attempts, updatedAt: new Date().toISOString()};
    await saveZr(id, nz);
    return {ok: false, zr: nz};
  }
}

/* 📅 jour d'expédition d'un colis = 1er passage à « Prêt à expédier » dans l'historique ZR
   (s'il manque : 1er état après la préparation). '' = pas encore prêt. */
const isReadyState = s => !!s && [s.name, s.description].some(v => strip(v || '').toLowerCase().trim().replace(/[\s-]+/g, '_') === 'pret_a_expedier');
function readyOf(h){
  const l = (Array.isArray(h) ? h : (h && (h.items || h.data)) || []).filter(e => e && e.createdAt && e.newState).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  const e = l.find(x => isReadyState(x.newState)) || l.find(x => { const s = stageOf(x.newState); return s && s !== 'created' && s !== 'cancelled'; });
  if(!e) return '';
  const t = String(e.createdAt).replace(/(\.\d{3})\d+/, '$1'), d = new Date(t + (/Z|[+-]\d\d:?\d\d$/.test(t) ? '' : 'Z'));
  return isNaN(d) ? '' : d.toISOString();
}
/* opt.cached : la commande vient de la liste gardée par le relais (pas relue chez Firebase) → si ZR a changé quelque chose, on relit
   la fiche AVANT d'écrire. Rien de nouveau chez ZR = aucune lecture ni écriture Firebase (avant : une écriture à chaque passage,
   relue par tous les téléphones ouverts). opt.always : écrit même sans changement (secours sans la liste). */
const zrKey = z => { const o = {}; Object.keys(z || {}).sort().forEach(k => { if(k !== 'lastCheck' && k !== 'updatedAt') o[k] = z[k]; }); return JSON.stringify(o); };
async function trackSave(env, o, nz, opt){
  const z = o.zr || {};
  if(!opt.always && zrKey(nz) === zrKey(z)) return nz;
  if(!opt.cached){ await saveZr(o.id, nz); return nz; }
  const f = await getOrder(o.id);
  if(!f) return null;                                                                    // commande supprimée
  if(zrKey(f.zr) !== zrKey(z)) return f.zr && f.zr.parcelId ? trackOrder(env, f) : null;   // modifiée entre-temps : on repart de la vraie fiche
  if(!(await saveZr(o.id, nz, f._updateTime))) throw new Error('fiche modifiée');         // réessayé au prochain passage
  return nz;
}
async function trackOrder(env, o, opt = {}){
  const z = o.zr || {};
  if(!z.parcelId) return z;
  let p;
  try{ p = await zr(env, '/parcels/' + z.parcelId); }
  catch(e){
    // 🗑️ colis supprimé dans ZR Express : on arrête de le suivre dans l'app
    if(e && (e.status === 404 || e.status === 410)){
      const nowIso = new Date().toISOString();
      const nz = {...z, stage: 'cancelled', state: 'Supprimé chez ZR', status: 'cancelled', active: false, cancelledAt: nowIso, lastCheck: Date.now(), updatedAt: nowIso};
      return trackSave(env, o, nz, opt);
    }
    throw e;
  }
  let stage = stageOf(p.state) || z.stage || 'created';
  if(p.isReturn === true) stage = 'returned';
  const final = stage === 'delivered' || stage === 'returned' || stage === 'cancelled';
  const sit = situationOf(p);
  const nowIso = new Date().toISOString();
  // dernier « reporté » (date prévue) : lu dans l'historique quand la situation change
  let rep = {}, hist = null;
  if(!final && (!z.reportScan || (sit || '') !== (z.situation || ''))){
    try{
      const h = hist = await zr(env, '/parcels/' + z.parcelId + '/state-history');
      (Array.isArray(h) ? h : []).forEach(e => (e.situations || []).forEach(x => {
        const d = x.metadata && x.metadata.scheduledDate;
        if(d && /report/i.test(x.situationSlug || x.situationName || '') && String(x.createdAt) > String(rep.at || '')) rep = {at: x.createdAt, date: toIsoDay(String(d))};
      }));
    }catch(e){}
  }
  let readyAt = z.readyFor === z.parcelId ? (z.readyAt || '') : '';
  if(!readyAt && stage !== 'cancelled' && (stage !== 'created' || isReadyState(p.state))){
    try{ readyAt = readyOf(hist || await zr(env, '/parcels/' + z.parcelId + '/state-history')); }catch(e){}
  }
  // statistiques : date de fin (livré / retour), argent encaissé par ZR, nombre max de « Ne répond pas »
  const stateKey = strip((p.state && (p.state.name || p.state.description)) || '').toLowerCase();
  const paid = !!z.paid || (stage === 'delivered' && /encaiss|recouvert|paye|virement/.test(stateKey));
  const finalAt = final ? (z.finalAt || nowIso) : '';
  const nrpM = String(sit || '').match(/r[eé]ponds?\s+pas\D*(\d+)/i);   // ZR écrit « Ne réponds pas 2 »
  const nrp = Math.max(Number(z.nrp) || 0, nrpM ? Number(nrpM[1]) : (/r[eé]ponds? pas/i.test(sit || '') ? 1 : 0));
  // un colis livré reste suivi (lentement) jusqu'à l'encaissement, 30 jours maximum
  const keep = stage === 'delivered' && !paid && Date.now() - Date.parse(finalAt) < 30 * 86400000;
  const nz = {...z, tracking: p.trackingNumber || z.tracking,
    state: (p.state && (p.state.description || p.state.name)) || z.state, stage,
    situation: isNoSituation(sit) ? '' : sit,
    deliveryPrice: Number(p.deliveryPrice) || z.deliveryPrice || 0, returnPrice: Number(p.returnPrice) || z.returnPrice || 0,
    finalAt, paid, nrp, readyAt, readyFor: readyAt ? z.parcelId : '',
    reportDate: final ? '' : (/report/i.test(sit || '') ? (reportDateOf(p) || z.reportDate || '') : (rep.date || z.reportDate || '')),
    reportedAt: final ? '' : (rep.at || z.reportedAt || ''), reportScan: 1,
    situationNote: noteOf(p) || '',
    // depuis quand l'état / la situation n'ont pas changé (pour repérer les colis bloqués)
    stateAt: ((p.state && (p.state.description || p.state.name)) || z.state) !== z.state ? nowIso : (z.stateAt || z.sentAt || nowIso),
    situationAt: (p.lastSituationUpdateAt ? new Date(String(p.lastSituationUpdateAt).replace(/(\.\d{3})\d+/, '$1') + (/Z|[+-]\d\d:?\d\d$/.test(p.lastSituationUpdateAt) ? '' : 'Z')).toISOString() : '') || ((isNoSituation(sit) ? '' : sit) !== (z.situation || '') ? nowIso : (z.situationAt || nowIso)),
    status: final ? stage : 'sent', active: !final || keep, lastCheck: Date.now(), updatedAt: nowIso};
  const kept = await trackSave(env, o, nz, opt);
  if(kept !== nz) return kept;
  // 🔔 push : passe à « Ne répond pas 2/3 » ou Annulée
  const lvNew = final ? 0 : nrpLevel(nz.situation), lvOld = nrpLevel(z.situation);
  if(lvNew >= 2 && lvNew !== lvOld){
    const c = o.customer || {};
    pushNrp.push({id: 'z-' + o.id + '-' + lvNew, title: lvNew >= 10 ? '❌ Commande annulée' : '📵 Ne répond pas ' + lvNew,
      body: (c.name || 'Cliente') + (c.wilaya ? ' (' + c.wilaya + ')' : '') + (nz.tracking ? ' · ' + nz.tracking : ''), kind: 'nrp'});
  }
  return nz;
}

let cronStat = {};
/* La liste des colis suivis est gardée dans le relais (Durable Object, table zrl). Avant : jusqu'à 300 commandes relues chez Firebase
   toutes les 10 min + 15 par minute → la limite gratuite (50 000 lectures par jour) était atteinte et tout s'arrêtait. */
async function cron(env, turn, budget){
  const today = new Date(Date.now() + 3600 * 1000).toISOString().slice(0, 10);   // heure d'Algérie
  const now = Date.now();
  const s = await scanCall(env, '/zrl/next', {turn}).catch(e => ({ok: false, err: String(e && e.message || e)}));
  if(!s.ok){ cronStat = {secours: s.err || 'liste'}; if(turn && new Date().getUTCMinutes() % 30 === 0) await cronOld(env, budget, today); return; }
  cronStat = {list: s.n, due: s.due.length, envoi: s.send.length, sync: s.sync};
  // commandes pas encore chez ZR : toutes les 10 min (l'app les envoie déjà elle-même tout de suite)
  if(turn) for(const o of s.send){
    if(subreq >= budget) break;
    const z = o.zr || {};
    if((!z.sendAfter || z.sendAfter <= today) && now - Date.parse(z.updatedAt || o.createdAt || 0) > 2 * 60 * 1000) await sendOrder(env, o.id, false, true).catch(() => {});
  }
  const done = [];
  for(const o of s.due){
    if(subreq >= budget) break;   // on garde de la place pour envoyer les notifications
    try{ const nz = await trackOrder(env, o, {cached: true}); done.push(nz ? {id: o.id, zr: nz} : {id: o.id, del: 1}); }
    catch(e){ done.push({id: o.id}); }   // ZR ou Firebase occupé : la suite de la liste passe avant, puis on réessaie
  }
  if(done.length) await scanCall(env, '/zrl/done', {done}).catch(() => {});
}
// secours si la liste du relais ne répond pas : lecture directe, toutes les 30 min
async function cronOld(env, budget, today){
  const list = await activeOrders(true), last = o => (o.zr || {}).lastCheck || 0;
  for(const o of list.sort((a, b) => last(a) - last(b))){
    if(subreq >= budget) break;
    const z = o.zr || {};
    try{ if(z.parcelId) await trackOrder(env, o, {always: true}); else if(!z.sendAfter || z.sendAfter <= today) await sendOrder(env, o.id, false, true); }catch(e){}
  }
}

/* ======================================================================
   🔔 Notifications PUSH (même quand l'app est fermée / en arrière-plan)
   Le relais regarde chaque minute : ruptures de stock, nouvelles commandes, « Ne répond pas 2/3 » / Annulée.
   Il garde les messages dans meta/pushQueue puis « réveille » les téléphones (push sans contenu, clés VAPID) ;
   le service worker de l'app lit /push/recent et affiche la notification.
   ====================================================================== */
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64uStr = str => btoa(unescape(encodeURIComponent(str))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function fsGetDoc(path){
  const r = await fetch(`${FS}/${path}?key=${FS_KEY}`);
  if(r.status === 404) return null;
  if(!r.ok) throw new Error('Firestore ' + r.status);
  return fromFs({mapValue: {fields: (await r.json()).fields || {}}});
}
async function fsSetDoc(path, obj){
  const r = await fetch(`${FS}/${path}?key=${FS_KEY}`, {method: 'PATCH', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({fields: toFs(obj).mapValue.fields})});
  if(!r.ok) throw new Error('Firestore ' + r.status);
}
let pushKeys = null;
async function getPushKeys(){
  if(pushKeys) return pushKeys;
  let k = await fsGetDoc('meta/pushKeys');
  if(!k || !k.jwk || !k.pub){   // première fois : le relais crée ses propres clés (rien de secret dans le code)
    const pair = await crypto.subtle.generateKey({name: 'ECDSA', namedCurve: 'P-256'}, true, ['sign', 'verify']);
    k = {jwk: JSON.stringify(await crypto.subtle.exportKey('jwk', pair.privateKey)), pub: b64u(await crypto.subtle.exportKey('raw', pair.publicKey)), at: new Date().toISOString()};
    await fsSetDoc('meta/pushKeys', k);
  }
  const key = await crypto.subtle.importKey('jwk', JSON.parse(k.jwk), {name: 'ECDSA', namedCurve: 'P-256'}, false, ['sign']);
  return (pushKeys = {key, pub: k.pub});
}
async function vapidHeader(endpoint){
  const {key, pub} = await getPushKeys();
  const aud = new URL(endpoint).origin;
  const unsigned = b64uStr(JSON.stringify({typ: 'JWT', alg: 'ES256'})) + '.' + b64uStr(JSON.stringify({aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://addasassi.github.io/aa-inventaire-/'}));
  const sig = await crypto.subtle.sign({name: 'ECDSA', hash: 'SHA-256'}, key, new TextEncoder().encode(unsigned));
  return `vapid t=${unsigned}.${b64u(sig)}, k=${pub}`;
}
async function pushSubs(){
  const out = []; let tok = '';
  do{
    const r = await fetch(`${FS}/pushSubs?pageSize=300&key=${FS_KEY}` + (tok ? '&pageToken=' + encodeURIComponent(tok) : ''));
    if(!r.ok) break;
    const j = await r.json();
    (j.documents || []).forEach(d => { const f = fromFs({mapValue: {fields: d.fields || {}}}); if(f.endpoint || f.fcm) out.push({id: d.name.split('/').pop(), endpoint: f.endpoint || '', fcm: f.fcm || '', user: String(f.user || ''), chan: String(f.chan || '')}); });
    tok = j.nextPageToken || '';
  } while(tok);
  return out;
}
// 📱 téléphones (APK) des admins ; si aucun nom ne correspond : ceux enregistrés sans nom d'employé connu
async function adminSubs(){
  const [users, all] = await Promise.all([authUsers(), pushSubs()]);
  const names = role => new Set(users.filter(u => u.role === role).map(u => String(u.name || '')));
  const admins = names('admin'), workers = names('worker'), fcm = all.filter(s => s.fcm);
  let subs = fcm.filter(s => admins.has(s.user));
  if(!subs.length) subs = fcm.filter(s => !workers.has(s.user));
  return {subs, all: fcm, admins};
}
async function wake(subs){
  await Promise.all(subs.map(async s => {
    try{
      const r = await fetch(s.endpoint, {method: 'POST', headers: {TTL: '3600', Urgency: 'high', Authorization: await vapidHeader(s.endpoint)}});
      if(r.status === 404 || r.status === 410) await fetch(`${FS}/pushSubs/${s.id}?key=${FS_KEY}`, {method: 'DELETE'});   // téléphone désabonné
    }catch(e){}
  }));
}
/* 📱 APK Android : Firebase Cloud Messaging (le téléphone affiche lui-même la notification, même app fermée).
   Secret Cloudflare FCM_SA = fichier JSON du « compte de service » Firebase. */
let FCM_SA = '', fcmTok = null;
const saToks = {};
async function fcmAccess(){ return saAccess('https://www.googleapis.com/auth/firebase.messaging'); }
// 🔐 jeton OAuth du compte de service Firebase (FCM_SA) pour une « portée » (notifications, Firestore…)
async function saAccess(scope){
  if(!FCM_SA) return null;
  const c = saToks[scope];
  if(c && c.exp > Date.now() + 120000) return c;
  const sa = JSON.parse(FCM_SA);
  const now = Math.floor(Date.now() / 1000);
  const unsigned = b64uStr(JSON.stringify({alg: 'RS256', typ: 'JWT'})) + '.' + b64uStr(JSON.stringify({iss: sa.client_email,
    scope, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600}));
  const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, {name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256'}, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned));
  const r = await fetch('https://oauth2.googleapis.com/token', {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'},
    body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + unsigned + '.' + b64u(sig)});
  const j = await r.json().catch(() => ({}));
  if(!j.access_token) throw new Error('FCM auth : ' + (j.error_description || j.error || r.status));
  return (saToks[scope] = {token: j.access_token, project: sa.project_id || FS_PROJECT, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000});
}
let fcmLast = {at: '', ok: 0, fail: 0, error: ''};   // dernier envoi (pour /push/diag)
let fcmItems = '';
async function fcmSaveDiag(){
  try{ await fsSetDoc('meta/pushDiag', {at: fcmLast.at, ok: fcmLast.ok, fail: fcmLast.fail, error: fcmLast.error}); }catch(e){}
  // 🔍 historique des 30 derniers envois (quoi, quand, reçu par FCM ou non) → /push/diag
  try{
    const h = await fsGetDoc('meta/pushLog'); let list = []; try{ list = JSON.parse((h && h.list) || '[]'); }catch(e){}
    list.unshift({at: fcmLast.at, what: fcmItems, ok: fcmLast.ok, fail: fcmLast.fail, err: fcmLast.error});
    await fsSetDoc('meta/pushLog', {list: JSON.stringify(list.slice(0, 30))});
  }catch(e){}
}
/* 🛒 commandes du site : catégorie Android à part (« site_son » = avec son spécial, APK ≥ 1.0.10 ; « site » = ancien APK),
   couleur verte et bannière → on les reconnaît sans ouvrir. Un téléphone sans cette catégorie reçoit sur « atelier ». */
const SITE_CHANS = ['site', 'site_son'], SITE_BANNER = 'https://addasassi.github.io/AA-inventaire-/notif-site.png';
const siteItem = (id, num, body) => ({id, kind: 'site', ttl: 24 * 3600, image: SITE_BANNER, title: '🟢🛒🟢 طلبية جديدة من الموقع' + (num ? ' ' + num : ''), body});
async function fcmSend(subs, items){
  if(!subs.length || !items.length) return;
  fcmItems = items.map(x => String(x.title || '') + ' : ' + String(x.body || '').slice(0, 40)).join(' | ').slice(0, 300);
  let authErr = '';
  const a = await fcmAccess().catch(e => { authErr = String(e && e.message || e); return null; });
  fcmLast = {at: new Date().toISOString(), ok: 0, fail: 0, error: FCM_SA ? authErr : 'FCM_SA manquant'};
  if(!a){ await fcmSaveDiag(); return; }
  await Promise.all(subs.map(async s => {
    for(const x of items){
      try{
        const r = await fetch(`https://fcm.googleapis.com/v1/projects/${a.project}/messages:send`, {method: 'POST',
          headers: {Authorization: 'Bearer ' + a.token, 'Content-Type': 'application/json'},
          body: JSON.stringify({message: {token: s.fcm,
            notification: {title: String(x.title || 'Atelier Stock'), body: String(x.body || ''), ...(x.image ? {image: x.image} : {})},
            data: {id: String(x.id || ''), kind: String(x.kind || '')},
            android: {priority: 'HIGH', ttl: (x.ttl || 3600) + 's', notification: {channel_id: x.kind === 'site' && SITE_CHANS.includes(s.chan) ? s.chan : 'atelier', tag: String(x.id || ''), sound: 'default',
              default_vibrate_timings: true, notification_priority: 'PRIORITY_MAX', visibility: 'PUBLIC', icon: 'ic_stat_notify', color: x.kind === 'site' ? '#1F8A4C' : '#BC4FA0'}}}})});
        if(r.ok) fcmLast.ok++;
        if(!r.ok){
          const t = await r.text();
          fcmLast.fail++; fcmLast.error = ('FCM ' + r.status + ' : ' + t).slice(0, 300);
          if(r.status === 404 || /UNREGISTERED|not a valid FCM registration token/i.test(t)){   // app désinstallée
            await fetch(`${FS}/pushSubs/${s.id}?key=${FS_KEY}`, {method: 'DELETE'}).catch(() => {});
            break;
          }
        }
      }catch(e){ fcmLast.fail++; fcmLast.error = String(e && e.message || e).slice(0, 300); }
    }
  }));
  await fcmSaveDiag();
}
async function pushQueue(items){
  if(!items.length) return;
  const q = (await fsGetDoc('meta/pushQueue')) || {};
  let list = []; try{ list = JSON.parse(q.items || '[]'); }catch(e){}
  const now = Date.now();
  const have = new Set(list.map(x => x.id));
  list = list.filter(x => now - Date.parse(x.at) < 30 * 60 * 1000).concat(items.filter(x => !have.has(x.id))).slice(-40);
  await fsSetDoc('meta/pushQueue', {items: JSON.stringify(list), updated: new Date().toISOString()});
}
async function pushNotify(items, subs){
  if(!items.length) return;
  const at = new Date().toISOString();
  items = items.map((x, i) => ({id: x.id || ('n' + Date.now().toString(36) + i), at, ...x}));
  await pushQueue(items);
  const all = subs || await pushSubs();
  await Promise.all([wake(all.filter(s => s.endpoint)), fcmSend(all.filter(s => s.fcm), items)]);
}
const fnvHash = str => { let h = 2166136261; for(let i = 0; i < str.length; i++){ h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
const nrpLevel = sit => { const s = String(sit || ''); if(/annul|refus/i.test(s)) return 10; const m = s.match(/r[eé]pond\w*\s+pas\D*(\d)/i); return m ? Number(m[1]) : 0; };
let pushNrp = [], pushNowAt = 0;   // rempli par trackOrder pendant le passage ZR, envoyé à la fin
async function pushTick(){
  const [light, state] = await Promise.all([fsGetDoc('meta/stockLight'), fsGetDoc('meta/pushState')]);
  const st = state || {};
  const items = [];
  // 1) ruptures : une pièce qui passe de >0 à 0
  let data = {}; try{ data = JSON.parse((light && light.data) || '{}'); }catch(e){}
  const now = {};
  Object.entries(data.items || {}).forEach(([id, it]) => (it.pieces || []).forEach(x => { now[id + '|' + x.k] = {q: Number(x.q) || 0, n: (it.n || '') + (x.c ? ' — ' + x.c : '')}; }));
  let prev = null; try{ prev = st.stock ? JSON.parse(st.stock) : null; }catch(e){}
  if(prev && Object.keys(now).length){
    const outK = Object.entries(now).filter(([k, v]) => v.q <= 0 && Number(prev[k]) > 0);
    const out = outK.map(([, v]) => v.n);
    // id fixe (mêmes pièces + même état de départ) : deux passages en même temps ne font qu'une notification
    if(out.length) items.push({id: 'r-' + fnvHash(outK.map(([k]) => k).sort().join(',') + '|' + (st.at || '')),title: out.length > 1 ? '⚠️ ' + out.length + ' ruptures de stock' : '⚠️ Rupture de stock',
      body: out.slice(0, 4).join(' • ') + (out.length > 4 ? ' +' + (out.length - 4) : '') + ' — plus de stock', kind: 'rupture'});
  }
  const stock = {}; Object.entries(now).forEach(([k, v]) => stock[k] = v.q);
  // 🌐 une quantité a changé → le site WordPress se met à jour tout de suite (sinon il le fait seul toutes les 10 min)
  if(prev && Object.keys(now).length && (Object.keys(stock).length !== Object.keys(prev).length || Object.keys(stock).some(k => stock[k] !== prev[k]))) await wooCall('/stock').catch(() => {});
  // 2) nouvelles commandes depuis le dernier passage
  let lastOrderAt = st.lastOrderAt || new Date().toISOString();
  if(st.lastOrderAt){
    const r = await fetch(`${FS}:runQuery?key=${FS_KEY}`, {method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({structuredQuery: {from: [{collectionId: 'orders'}],
        where: {fieldFilter: {field: {fieldPath: 'createdAt'}, op: 'GREATER_THAN', value: {stringValue: st.lastOrderAt}}},
        orderBy: [{field: {fieldPath: 'createdAt'}, direction: 'ASCENDING'}],
        select: {fields: ['customer', 'total', 'createdBy', 'createdAt', 'source', 'site'].map(f => ({fieldPath: f}))}, limit: 20}})});
    if(r.ok){
      const rows = (await r.json()).filter(x => x.document).map(x => ({...fromFs({mapValue: {fields: x.document.fields || {}}}), _id: x.document.name.split('/').pop()}));
      rows.forEach(o => {
        const c = o.customer || {};
        if(o.source === 'site') items.push(siteItem('o-' + o._id, (o.site && o.site.name) || '',
          (c.name || 'Cliente') + (c.wilaya ? ' (' + c.wilaya + ')' : '') + ' — ' + Math.round(Number(o.total) || 0) + ' DA · à confirmer 📞'));
        else items.push({id: 'o-' + o._id, title: o.source === 'shopify' ? '🛍️ Nouvelle commande du site' : '🛍️ Nouvelle commande',
          body: (c.name || 'Cliente') + (c.wilaya ? ' (' + c.wilaya + ')' : '') + ' — ' + Math.round(Number(o.total) || 0) + ' DA' + (o.createdBy ? ' · par ' + o.createdBy : ''), kind: 'order'});
        if(o.createdAt > lastOrderAt) lastOrderAt = o.createdAt;
      });
    }
  }
  // 3) « Ne répond pas 2/3 » / Annulée (vus pendant le suivi ZR)
  items.push(...pushNrp); pushNrp = [];
  await fsSetDoc('meta/pushState', {stock: JSON.stringify(stock), lastOrderAt, at: new Date().toISOString()});
  if(items.length) await pushNotify(items);
}

/* ---------- 📊 Résumé de la journée à 23:59 (heure d'Algérie), envoyé aux admins même app fermée ---------- */
async function ordersSince(field, iso, fields){
  const r = await fetch(`${FS}:runQuery?key=${FS_KEY}`, {method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({structuredQuery: {from: [{collectionId: 'orders'}],
      where: {fieldFilter: {field: {fieldPath: field}, op: 'GREATER_THAN_OR_EQUAL', value: {stringValue: iso}}},
      select: {fields: fields.map(f => ({fieldPath: f}))}, limit: 1000}})});
  if(!r.ok) throw new Error('Firestore query ' + r.status);
  return (await r.json()).filter(x => x.document).map(x => fromFs({mapValue: {fields: x.document.fields || {}}}));
}
async function dailySummary(force){
  // Algérie = UTC+1 (pas d'heure d'été) ; −10 min : un réessai après minuit résume bien la journée qui vient de finir
  const now = new Date(Date.now() + 3600 * 1000 - (force ? 0 : 600 * 1000));
  const day = now.toISOString().slice(0, 10);
  const start = new Date(Date.parse(day + 'T00:00:00Z') - 3600 * 1000).toISOString();   // 00:00 en Algérie
  if(!force){
    const done = await fsGetDoc('meta/dailySum').catch(() => null);
    if(done && done.day === day) return {skip: 'déjà envoyée', day};
  }
  const [made, fin, hand] = await Promise.all([
    ordersSince('createdAt', start, ['total']),
    ordersSince('zr.finalAt', start, ['zr']),
    ordersSince('handDone', start, ['handDone'])]);
  const ca = made.reduce((t, o) => t + (Number(o.total) || 0), 0);
  const del = fin.filter(o => o.zr && o.zr.stage === 'delivered').length + hand.length;
  const ret = fin.filter(o => o.zr && o.zr.stage === 'returned').length;
  const fr = n => Math.round(n).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ');
  const item = {id: 'sum-' + day, kind: 'summary', title: '📊 Résumé du jour',
    body: `${made.length} commande${made.length > 1 ? 's' : ''} ajoutée${made.length > 1 ? 's' : ''} · ${fr(ca)} DA · ${del} livrée${del > 1 ? 's' : ''} · ${ret} retour${ret > 1 ? 's' : ''}`};
  // seulement les téléphones des admins ; journée marquée « envoyée » seulement si un téléphone l'a reçue
  const {subs} = await adminSubs();
  if(subs.length) await fcmSend(subs, [item]);
  if(!force && subs.length && fcmLast.ok > 0) await fsSetDoc('meta/dailySum', {day, at: new Date().toISOString()});
  return {sent: subs.length, body: item.body, last: fcmLast};
}

/* ---------- 📸 Photos du jour (heure d'Algérie) ---------- */
const PHOTO_TIMES = ['06:00'];
const PHOTO_RETRY = 6 * 60;   // pas partie à l'heure (base ou Firebase indisponible) → réessayée chaque minute jusqu'à midi (avant : 3 min seulement)
async function dailyPhotosPush(force){
  const now = new Date(Date.now() + 3600 * 1000);
  const day = now.toISOString().slice(0, 10), hm = now.toISOString().slice(11, 16);
  const mins = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const cur = mins(hm);
  const due = PHOTO_TIMES.find(t => cur >= mins(t) && cur <= mins(t) + PHOTO_RETRY);
  if(!due && !force) return {skip: 'pas l\'heure', hm};
  const key = force ? day + ' test-' + hm : day + ' ' + due;
  const st = await fsGetDoc('meta/photoDaily');   // illisible → erreur → on réessaie la minute suivante (jamais d'envoi sans savoir)
  if(!force && st && st.last === key) return {skip: 'déjà envoyée', key};
  const {subs, all, admins} = await adminSubs();
  // réservée AVANT l'envoi : si l'écriture échoue on n'envoie pas (sinon elle sonnerait chaque minute)
  if(subs.length && !force) await fsSetDoc('meta/photoDaily', {last: key, at: new Date().toISOString(), ok: 0, error: ''});
  if(subs.length) await fcmSend(subs, [{id: 'ph-' + key.replace(/\W/g, ''), kind: 'photos', ttl: 6 * 3600, title: '📸 Photos du jour',
    body: 'Appuyez : les anciennes photos sont supprimées et les photos disponibles (avec prix) + collages sont téléchargées.'}]);
  // aucun téléphone ne l'a reçue → réservation annulée : réessai la minute suivante
  if(subs.length && !force) await fsSetDoc('meta/photoDaily', {last: fcmLast.ok > 0 ? key : '', at: new Date().toISOString(), ok: fcmLast.ok, error: fcmLast.error});
  return {sent: subs.length, phones: all.length, admins: [...admins], users: all.map(s => s.user || '(vide)'), last: fcmLast};
}

/* 📣 « Sponsor d'hier » : rappel aux admins même app fermée, à 00:30 puis chaque heure (xx:30) jusqu'à 12:30,
   tant que le montant de la veille n'est pas saisi (meta/sponsor.days). Avant, seul l'app ouverte le rappelait. */
async function sponsorPush(force){
  const now = new Date(Date.now() + 3600 * 1000);   // heure d'Algérie
  const h = now.getUTCHours(), mi = now.getUTCMinutes();
  if(!force && (h > 12 || mi < 30 || mi > 33)) return {skip: 'pas l\'heure'};
  const day = new Date(now.getTime() - 86400000).toISOString().slice(0, 10);
  const sp = await fsGetDoc('meta/sponsor').catch(() => null);
  if(sp && sp.days && sp.days[day]) return {skip: 'déjà saisi', day};
  const key = day + ' ' + h;
  const st = await fsGetDoc('meta/sponsorPush').catch(() => null);
  if(!force && st && st.last === key) return {skip: 'déjà envoyée', key};
  const {subs} = await adminSubs();
  if(subs.length) await fcmSend(subs, [{id: 'sp-' + day, kind: 'sponsor', title: '📣 Sponsor d\'hier',
    body: 'Écris combien tu as dépensé en sponsor hier (' + day.slice(8, 10) + '/' + day.slice(5, 7) + ')'}]);
  if(subs.length && fcmLast.ok > 0) await fsSetDoc('meta/sponsorPush', {last: key, at: new Date().toISOString()});
  return {sent: subs.length, day, last: fcmLast};
}

/* 📦 « Commandes à envoyer » : commandes reportées arrivées à échéance (aujourd'hui → 2 jours de retard),
   pas encore créées chez ZR. Envoyé à 9:00 (réessai jusqu'à 9:03), même app fermée. Avant : seulement app ouverte. */
async function deferredPush(force){
  const now = new Date(Date.now() + 3600 * 1000);
  const h = now.getUTCHours(), mi = now.getUTCMinutes();
  if(!force && !(h === 9 && mi <= 3)) return {skip: 'pas l\'heure'};
  const today = now.toISOString().slice(0, 10);
  const st = await fsGetDoc('meta/deferredPush').catch(() => null);
  if(!force && st && st.last === today) return {skip: 'déjà envoyée'};
  const r = await fetch(`${FS}:runQuery?key=${FS_KEY}`, {method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({structuredQuery: {from: [{collectionId: 'orders'}],
      where: {fieldFilter: {field: {fieldPath: 'deferred'}, op: 'EQUAL', value: {booleanValue: true}}},
      select: {fields: FIELDS.map(f => ({fieldPath: f}))}, limit: 300}})});
  if(!r.ok) throw new Error('Firestore query ' + r.status);
  const t0 = Date.parse(today + 'T00:00:00Z');
  const due = (await r.json()).filter(x => x.document).map(x => fromFs({mapValue: {fields: x.document.fields || {}}}))
    .filter(o => o.deferredDate && !(o.zr && o.zr.parcelId))
    .filter(o => { const late = Math.round((t0 - Date.parse(String(o.deferredDate).slice(0, 10) + 'T00:00:00Z')) / 86400000); return late >= 0 && late <= 2; });
  if(!due.length){ await fsSetDoc('meta/deferredPush', {last: today, at: new Date().toISOString()}); return {sent: 0}; }
  const names = due.slice(0, 3).map(o => (o.customer && o.customer.name) || 'Client').join(', ') + (due.length > 3 ? '…' : '');
  const pl = due.length > 1;
  await pushNotify([{id: 'def-' + today, kind: 'deferred', title: '📦 Commandes à envoyer',
    body: due.length + ' commande' + (pl ? 's' : '') + ' reportée' + (pl ? 's' : '') + ' arrive' + (pl ? 'nt' : '') + ' à échéance : ' + names}]);
  if(fcmLast.ok > 0) await fsSetDoc('meta/deferredPush', {last: today, at: new Date().toISOString()});
  return {sent: due.length, last: fcmLast};
}

/* ---------- 🔐 Connexion : vérifiée ICI (pas dans le téléphone), puis jeton Firebase signé ---------- */
const authFails = new Map();   // ip → {n, until}
let ENV = null, usersKept = '';
const authDown = e => json({ok: false, error: / 429/.test(String(e && e.message)) ? 'Limite Firebase du jour atteinte — connexion possible après ' + new Date(Date.parse(quotaReset()) + 36e5).toISOString().slice(11, 16) : 'Base de données injoignable — réessayez dans une minute'}, 503);
async function authUsers(){
  const r = await fetch(`${FS}/users?pageSize=200&key=${FS_KEY}`).catch(() => null);
  if(r && r.ok){
    const l = ((await r.json()).documents || []).map(d => ({...fromFs({mapValue: {fields: d.fields || {}}}), _doc: d.name.split('/').pop()}));
    // copie de secours dans le relais (empreintes seulement, jamais un mot de passe lisible)
    const safe = x => String(x || '').startsWith('pbkdf2$') ? x : '', j = JSON.stringify(l.map(u => ({...u, password: safe(u.password), pin: safe(u.pin)})));
    if(l.length && ENV && j !== usersKept) await scanCall(ENV, '/users/put', {j}).then(x => { if(x.ok) usersKept = j; }).catch(() => {});
    return l;
  }
  // limite Firebase ou coupure : la copie permet quand même de se connecter
  const c = ENV ? await scanCall(ENV, '/users/get').catch(() => null) : null;
  if(c && c.j) return JSON.parse(c.j);
  throw new Error('users ' + (r ? r.status : 'réseau'));
}
const obfOld = s => btoa(unescape(encodeURIComponent(s)));
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function pbkdf2(pass, salt, iter){
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter}, k, 256));
}
async function hashPass(pass){
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return 'pbkdf2$10000$' + b64(salt) + '$' + b64(await pbkdf2(pass, salt, 10000));   // 10 000 tours : limite de calcul du relais gratuit
}
async function checkPass(stored, pass){
  stored = String(stored || '');
  if(stored.startsWith('pbkdf2$')){
    const [, it, s, h] = stored.split('$');
    const got = b64(await pbkdf2(pass, unb64(s), Math.min(Number(it) || 100000, 100000)));
    return got === h;
  }
  return !!stored && stored === obfOld(pass);   // ancien format (à remplacer)
}
async function customToken(u){
  const sa = JSON.parse(FCM_SA);
  const now = Math.floor(Date.now() / 1000);
  const unsigned = b64uStr(JSON.stringify({alg: 'RS256', typ: 'JWT'})) + '.' + b64uStr(JSON.stringify({iss: sa.client_email, sub: sa.client_email,
    aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit', iat: now, exp: now + 3600,
    uid: String(u.id), claims: {role: u.role, name: String(u.name || '')}}));
  const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, {name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256'}, false, ['sign']);
  return unsigned + '.' + b64u(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned)));
}
async function authLogin(req){
  if(!FCM_SA) return json({ok: false, error: 'FCM_SA manquant'}, 500);
  const ip = req.headers.get('CF-Connecting-IP') || 'x';
  const f = authFails.get(ip) || {n: 0, until: 0};
  if(f.until > Date.now()) return json({ok: false, error: 'Trop d\'essais — réessayez dans ' + Math.ceil((f.until - Date.now()) / 60000) + ' min'}, 429);
  const b = await req.json().catch(() => ({}));
  const all = await authUsers();
  let u = null;
  if(b.email){
    const c = all.find(x => x.role === 'admin' && String(x.email || '').toLowerCase() === String(b.email).trim().toLowerCase());
    if(c && await checkPass(c.password, String(b.pass || ''))) u = c;
    // ancien mot de passe en clair-déguisé → remplacé par une empreinte sûre
    if(u && !String(u.password || '').startsWith('pbkdf2$')){
      try{ const h = await hashPass(String(b.pass)); await fetch(`${FS}/users/${u._doc}?key=${FS_KEY}&updateMask.fieldPaths=password`, {method: 'PATCH', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({fields: {password: {stringValue: h}}})}); u.password = h; }catch(e){}
    }
  }else if(b.id && /^\d{4}$/.test(String(b.pin || ''))){
    const c = all.find(x => x.role === 'worker' && x.id === b.id);
    const sp = c ? String(c.pin || '') : '';
    if(c && (sp.startsWith('pbkdf2$') ? await checkPass(sp, String(b.pin)) : sp === String(b.pin))) u = c;
    // ancien PIN en clair → remplacé par une empreinte
    if(u && !sp.startsWith('pbkdf2$')){
      try{ const h = await hashPass(String(b.pin)); await fetch(`${FS}/users/${u._doc}?key=${FS_KEY}&updateMask.fieldPaths=pin`, {method: 'PATCH', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({fields: {pin: {stringValue: h}}})}); }catch(e){}
    }
  }
  if(!u){
    f.n++; if(f.n >= 5){ f.until = Date.now() + 5 * 60000; f.n = 0; }
    authFails.set(ip, f);
    return json({ok: false, error: b.email ? 'Email ou mot de passe incorrect' : 'Code PIN incorrect'}, 401);
  }
  authFails.delete(ip);
  const {password, pin, _doc, ...safe} = u;
  return json({ok: true, token: await customToken(u), user: safe});
}

/* 🔐 Sauvegarde GitHub : le robot GitHub prouve son identité (jeton OIDC signé par GitHub), sans aucun secret stocké.
   Seul le dépôt addasassi/AA-inventaire- est accepté. */
let ghKeys = null;
async function authGithub(req){
  try{
    if(!FCM_SA) throw new Error('FCM_SA manquant');
    const {token} = await req.json();
    const [h, p, s] = String(token || '').split('.');
    const hd = JSON.parse(atob(h.replace(/-/g, '+').replace(/_/g, '/'))), pl = JSON.parse(atob(p.replace(/-/g, '+').replace(/_/g, '/')));
    if(pl.iss !== 'https://token.actions.githubusercontent.com' || pl.aud !== 'atelier-zr' || String(pl.repository).toLowerCase() !== 'addasassi/aa-inventaire-' || !(pl.exp * 1000 > Date.now())) throw new Error('jeton refusé');
    if(!ghKeys || !ghKeys.find(k => k.kid === hd.kid)) ghKeys = (await (await rawFetch('https://token.actions.githubusercontent.com/.well-known/jwks')).json()).keys;
    const jwk = ghKeys.find(k => k.kid === hd.kid); if(!jwk) throw new Error('clé inconnue');
    const key = await crypto.subtle.importKey('jwk', jwk, {name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256'}, false, ['verify']);
    const sig = Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, new TextEncoder().encode(h + '.' + p))) throw new Error('signature');
    const ct = await customToken({id: 'github-robot', role: 'service', name: 'GitHub'});
    const r = await rawFetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=' + FS_KEY, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({token: ct, returnSecureToken: true})});
    const j = await r.json(); if(!j.idToken) throw new Error('Firebase : ' + JSON.stringify(j).slice(0, 150));
    return json({ok: true, idToken: j.idToken});
  }catch(e){ return json({ok: false, error: e.message}, 403); }
}

/* ---------- 💬 Messenger (lecture) : ميطا → relais → Firestore (msgConvs) → Atelier Stock ----------
   Secrets Cloudflare : META_PAGE_TOKEN, META_APP_SECRET, META_VERIFY (mot libre choisi par l'admin).
   Le jeton de la page n'est JAMAIS envoyé à l'app : l'app lit Firestore, le relais parle à ميطا. */
const GRAPH = 'https://graph.facebook.com/v21.0';
async function metaSig(env, raw, header){
  if(!env.META_APP_SECRET || !header) return false;
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.META_APP_SECRET), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
  const mac = [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(raw)))].map(b => b.toString(16).padStart(2, '0')).join('');
  const got = String(header).replace(/^sha256=/, '');
  if(got.length !== mac.length) return false;
  let d = 0; for(let i = 0; i < mac.length; i++) d |= mac.charCodeAt(i) ^ got.charCodeAt(i);
  return d === 0;
}
async function metaProfile(env, psid){
  try{
    const r = await rawFetch(`${GRAPH}/${psid}?fields=name,first_name,last_name,profile_pic&access_token=${encodeURIComponent(env.META_PAGE_TOKEN)}`);
    if(r.ok){ const j = await r.json(); return {name: j.name || [j.first_name, j.last_name].filter(Boolean).join(' '), pic: j.profile_pic || ''}; }
  }catch(e){}
  return {name: '', pic: ''};
}
async function metaStore(env, ev){
  const m = ev.message; if(!m || !m.mid) return null;
  const echo = !!m.is_echo;
  const psid = String(echo ? ev.recipient.id : ev.sender.id);
  const at = new Date(Number(ev.timestamp) || Date.now()).toISOString();
  const att = (m.attachments || []).map(a => ({type: String(a.type || ''), url: String((a.payload && a.payload.url) || '')})).filter(a => a.url);
  const msg = {mid: m.mid, from: echo ? 'page' : 'user', text: String(m.text || ''), att, at};
  const mid = encodeURIComponent(m.mid.replace(/[^A-Za-z0-9_-]/g, '').slice(-120) || String(Date.now()));
  await fsSetDoc(`msgConvs/${psid}/msgs/${mid}`, msg);
  const conv = (await fsGetDoc(`msgConvs/${psid}`)) || {};
  const upd = {psid, last: msg.text || (att.length ? '📷 ' + att[0].type : ''), lastAt: at, lastFrom: msg.from};
  if(!echo){
    upd.lastUserAt = at;
    upd.unread = (Number(conv.unread) || 0) + 1;
    if(m.referral || ev.referral) upd.fromAd = true;
    if(!conv.name){ Object.assign(upd, await metaProfile(env, psid)); }
  }else upd.unread = 0;
  await fsSetDoc(`msgConvs/${psid}`, {...conv, ...upd});
  return echo ? null : {name: upd.name || conv.name || 'Cliente', text: upd.last};
}
async function metaWebhook(req, env, ctx){
  const u = new URL(req.url);
  if(req.method === 'GET'){   // vérification par ميطا lors du branchement
    if(env.META_VERIFY && u.searchParams.get('hub.mode') === 'subscribe' && u.searchParams.get('hub.verify_token') === env.META_VERIFY)
      return new Response(u.searchParams.get('hub.challenge') || '', {status: 200});
    return new Response('forbidden', {status: 403});
  }
  const raw = await req.text();
  if(!await metaSig(env, raw, req.headers.get('X-Hub-Signature-256'))) return new Response('bad signature', {status: 403});
  ctx.waitUntil((async () => {
    try{
      const body = JSON.parse(raw), notes = [];
      for(const e of body.entry || []) for(const ev of e.messaging || []){
        const n = await metaStore(env, ev).catch(err => { console.log('msg', err.message); return null; });
        if(n) notes.push(n);
      }
      if(notes.length){
        const subs = (await pushSubs()).filter(s => s.fcm);
        await fcmSend(subs, notes.slice(-3).map((n, i) => ({id: 'msg' + Date.now() + i, kind: 'msg', title: '💬 ' + n.name, body: n.text.slice(0, 120)})));
      }
      await fsSetDoc('meta/metaHook', {at: new Date().toISOString(), n: notes.length});
    }catch(e){ console.log('webhook', e.message); }
  })());
  return new Response('EVENT_RECEIVED', {status: 200});
}
async function metaStatus(env){   // 🔍 diagnostic sans jamais renvoyer de secret
  const out = {token: !!env.META_PAGE_TOKEN, appSecret: !!env.META_APP_SECRET, verify: !!env.META_VERIFY};
  if(env.META_PAGE_TOKEN){
    try{ const j = await (await rawFetch(`${GRAPH}/me?fields=id,name&access_token=${encodeURIComponent(env.META_PAGE_TOKEN)}`)).json(); out.page = j.name || null; out.error = j.error ? j.error.message : undefined; }catch(e){ out.error = e.message; }
  }
  try{ out.lastHook = await fsGetDoc('meta/metaHook'); }catch(e){}
  return out;
}

/* ---------- 📚 Albums de la page Facebook = stock d'Atelier Stock ----------
   Un album par catégorie (créé à la main sur la page, même nom). Chaque pièce en stock y a sa photo ;
   pièce épuisée → photo retirée ; prix ou catégorie changés → photo remplacée.
   Prudence avant tout : tout doucement (une photo à la fois, plafond par jour), et ARRÊT 24 h au premier
   signe de blocage de ميطا. Ne touche jamais une photo qu'il n'a pas mise lui-même.
   on: false → aucun appel réseau. cats: null → toutes les catégories. État : meta/fbAlb. */
const FB_ALB = {on: false, cats: ['حجابات'], gapMin: 6, perDay: 40, delPerRun: 2};
const fbNorm = s => String(s || '').replace(/\s+/g, '').toLowerCase();
async function fbCall(env, path, init){
  const u = `${GRAPH}/${path}${path.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(env.META_PAGE_TOKEN)}`;
  const j = await (await rawFetch(u, init)).json().catch(() => ({error: {message: 'réponse illisible', code: 0}}));
  if(j.error){ const e = new Error(`${String(j.error.message || '').slice(0, 160)} (code ${j.error.code})`); e.code = Number(j.error.code) || 0; throw e; }
  return j;
}
function fbWanted(light, cats){
  const ok = cats && new Set(cats.map(fbNorm)), out = new Map();
  for(const [pid, it] of Object.entries(light.items || {})){
    if(!it.cat || (ok && !ok.has(fbNorm(it.cat)))) continue;
    (it.pieces || []).forEach((x, i) => {
      const k = String(x.k || ''); if(!k || !(Number(x.q) > 0) || !(Number(x.p) > 0) || out.has(k)) return;
      out.set(k, {k, pid, i, cat: fbNorm(it.cat), name: it.n || '', color: x.c || '', price: Number(x.p), sig: Number(x.p) + '|' + fbNorm(it.cat)});
    });
  }
  return out;
}
const fbCaption = w => `${w.name}${w.color ? ' — ' + w.color : ''}\n${w.price} دج\n🔖 ${w.k}`;
async function fbImage(w){
  const p = await fsGetDoc('products/' + encodeURIComponent(w.pid)); if(!p) return null;
  const all = [p, ...(p.colors || [])];
  const o = all.find((x, i) => x && String(x.code || (w.pid + '-' + i)) === w.k); if(!o) return null;
  let img = String(o.img || '');
  if(o.imgId && o.imgTh && fnvHash(img) + img.length.toString(36) === o.imgTh){ const d = await fsGetDoc('photos/' + o.imgId).catch(() => null); if(d && d.d) img = d.d; }
  const m = img.match(/^data:(image\/[a-z+]+);base64,/); if(!m) return null;
  const bin = atob(img.slice(m[0].length)), buf = new Uint8Array(bin.length);
  for(let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return new Blob([buf], {type: m[1]});
}
async function fbAlbums(env, cfg = FB_ALB){
  if(!cfg.on) return 'off';
  if(!env.META_PAGE_TOKEN) return 'pas de jeton';
  if(subreq > 38) return 'budget';          // les commandes et notifications passent d'abord
  const [ld, sd] = await Promise.all([fsGetDoc('meta/stockLight'), fsGetDoc('meta/fbAlb')]);
  const light = JSON.parse((ld && ld.data) || '{}');
  if(!Object.keys(light.items || {}).length) return 'stock illisible';
  const st = Object.assign({items: {}, albums: {}, bad: {}}, sd && sd.data ? JSON.parse(sd.data) : {});
  const now = Date.now(), day = new Date(now + 3600e3).toISOString().slice(0, 10);
  if(st.pause > now) return 'pause : ' + st.err;
  if(st.day !== day){ st.day = day; st.n = 0; st.bad = {}; }
  const save = () => fsSetDoc('meta/fbAlb', {data: JSON.stringify(st), at: new Date().toISOString()});
  const stop = async e => { st.err = e.message; st.pause = now + ([1, 2].includes(e.code) ? 36e5 : 864e5); await save(); return 'arrêt : ' + e.message; };
  const want = fbWanted(light, cfg.cats);
  try{
    if(st.pend){                            // passage précédent coupé : la photo est-elle quand même partie ?
      const q = st.pend; st.bad[q.k] = (st.bad[q.k] || 0) + 1;
      const r = await fbCall(env, `${q.a}/photos?fields=id,name&limit=50`);
      const f = (r.data || []).find(x => String(x.name || '').includes('🔖 ' + q.k));
      if(f) st.items[q.k] = {p: f.id, a: q.a, s: q.s};
      delete st.pend; await save(); return 'repris';
    }
    const gone = Object.entries(st.items).filter(([k, r]) => !want.has(k) || want.get(k).sig !== r.s);
    // beaucoup de retraits d'un coup = donnée suspecte : on attend au lieu de vider les albums
    const lost = gone.filter(([k]) => !want.has(k)).length, total = Object.keys(st.items).length;
    if(lost > 15 && lost > total / 2) return `retrait massif bloqué (${lost}/${total})`;
    if(gone.length){
      let n = 0;
      for(const [k, r] of gone.slice(0, cfg.delPerRun)){
        try{ await fbCall(env, r.p, {method: 'DELETE'}); }catch(e){ if(e.code !== 100) throw e; }   // 100 : déjà supprimée à la main
        delete st.items[k]; n++; await save();
      }
      return {retirees: n, reste: gone.length - n};
    }
    if(st.n >= cfg.perDay || now - (st.lastUp || 0) < cfg.gapMin * 6e4 - 5e3) return 'attente';
    const todo = [...want.values()].filter(w => !st.items[w.k] && !((st.bad[w.k] || 0) >= 2));
    if(!todo.length) return 'à jour';
    if(todo.some(w => !st.albums[w.cat]) && now - (st.albAt || 0) > 6e5){
      const r = await fbCall(env, 'me/albums?fields=id,name&limit=100');
      st.albums = {}; (r.data || []).forEach(a => { st.albums[fbNorm(a.name)] = a.id; }); st.albAt = now; await save();
    }
    const w = todo.find(x => st.albums[x.cat]); if(!w) return 'album manquant : ' + todo[0].cat;
    const a = st.albums[w.cat], blob = await fbImage(w);
    if(!blob){ st.bad[w.k] = 2; await save(); return 'photo illisible ' + w.k; }
    st.pend = {k: w.k, a, s: w.sig}; st.lastUp = now; st.n = (st.n || 0) + 1; await save();   // noté AVANT l'envoi : jamais de doublon
    const fd = new FormData(); fd.append('source', blob, w.k + '.jpg'); fd.append('caption', fbCaption(w)); fd.append('no_story', 'true');
    const j = await fbCall(env, a + '/photos', {method: 'POST', body: fd});
    st.items[w.k] = {p: j.id, a, s: w.sig}; delete st.pend; delete st.err; await save();
    return {ajoutee: w.k, reste: todo.length - 1};
  }catch(e){ if(e.code === undefined) throw e; return stop(e); }
}

/* ---------- 📥 Telegram : le groupe « Les commandes » → liste « À confirmer » de l'app ----------
   Secret Cloudflare : TELEGRAM_BOT_TOKEN (donné par @BotFather). Le reste se règle tout seul :
   - GET  /tg/status  → branche le bot sur ce relais (setWebhook) et dit où on en est (jamais le jeton)
   - POST /tg/webhook → chaque message du groupe lié est rangé dans tgMsgs (photos : identifiants seulement)
   - POST /tg/file    → photo d'un message, seulement pour un téléphone connecté à l'app
   Le groupe est lié avec un code créé dans l'app : /lier CODE. Les autres discussions sont ignorées. */
const TG_HOOK = 'https://atelier-zr.mohammedsassiadda.workers.dev/tg/webhook';
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const tgSecret = async env => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('atelier-tg|' + String(env.TELEGRAM_BOT_TOKEN).trim())));
async function tg(env, method, body){
  const r = await rawFetch(`https://api.telegram.org/bot${String(env.TELEGRAM_BOT_TOKEN).trim()}/${method}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body || {})});
  const j = await r.json().catch(() => ({}));
  if(!j.ok) throw new Error('Telegram : ' + (j.description || r.status));
  return j.result;
}
// écrit seulement les champs donnés ; exists = true / false : condition sur la fiche
async function fsPatch(path, obj, exists){
  const mask = Object.keys(obj).map(k => 'updateMask.fieldPaths=' + k).join('&');
  const r = await fetch(`${FS}/${path}?${mask}&key=${FS_KEY}${exists === undefined ? '' : '&currentDocument.exists=' + exists}`,
    {method: 'PATCH', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({fields: toFs(obj).mapValue.fields})});
  if(r.ok) return true;
  if(exists !== undefined && [400, 404, 409, 412].includes(r.status)) return false;   // condition non remplie
  throw new Error('Firestore ' + r.status);
}
async function tgStatus(env){
  const out = {token: !!env.TELEGRAM_BOT_TOKEN};
  if(!out.token) return out;
  try{
    const me = await tg(env, 'getMe'); out.bot = me.username;
    const info = await tg(env, 'getWebhookInfo'), sec = (await tgSecret(env)), cfg = (await fsGetDoc('meta/tg')) || {};
    if(info.url !== TG_HOOK || cfg.hookFor !== sec.slice(0, 12)){
      await tg(env, 'setWebhook', {url: TG_HOOK, secret_token: sec, allowed_updates: ['message', 'edited_message', 'my_chat_member'], max_connections: 10});
      await fsPatch('meta/tg', {hookFor: sec.slice(0, 12)});
    }
    out.hook = true; out.linked = !!cfg.chatId; out.title = cfg.title || '';
    if(cfg.chatId){ try{ const m = await tg(env, 'getChatMember', {chat_id: cfg.chatId, user_id: me.id}); out.admin = m.status === 'administrator'; }catch(e){ out.admin = false; } }
    try{ out.scan = await scanCall(env, '/stat'); }catch(e){ out.scan = {ok: false}; }
    if(info.url === TG_HOOK && info.last_error_message && Date.now() / 1000 - info.last_error_date < 3600) out.error = info.last_error_message;
  }catch(e){ out.error = String(e && e.message || e).slice(0, 160); }
  return out;
}
const TG_PHONE = /(?:\+?213|0)[\s.\-]*[5-7](?:[\s.\-]*\d){8}/;
async function tgWebhook(req, env, ctx){
  if(req.method !== 'POST' || !env.TELEGRAM_BOT_TOKEN || req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== await tgSecret(env)) return json({ok: false}, 403);
  const up = await req.json().catch(() => null); if(!up) return json({ok: true});
  const say = (chat_id, text) => tg(env, 'sendMessage', {chat_id, text}).catch(() => {});
  const cfg = (await fsGetDoc('meta/tg')) || {};
  if(up.my_chat_member){
    const c = up.my_chat_member;
    if(String(c.chat.id) === cfg.chatId && c.new_chat_member && c.new_chat_member.status === 'administrator') await say(c.chat.id, '✅ كلش واجد. من درك أي كوموند تتحط هنا تروح لـ Atelier Stock.');
    return json({ok: true});
  }
  const m = up.message || up.edited_message;
  if(!m || !m.chat || !/group/.test(m.chat.type)) return json({ok: true});
  const chat = String(m.chat.id), text = String(m.text || m.caption || '').slice(0, 3000);
  const link = text.match(/^\/lier(?:@\w+)?\s+([a-z0-9]{8})\s*$/i);
  if(link && up.message){
    if(!cfg.code || cfg.code !== link[1].toLowerCase() || Date.now() - Number(cfg.codeAt || 0) > 30 * 60000) await say(m.chat.id, '❌ الكود غالط ولا فات وقتو. خرج كود جديد من Atelier Stock.');
    else{
      await fsPatch('meta/tg', {chatId: chat, title: String(m.chat.title || ''), code: '', linkedAt: new Date().toISOString()});
      let admin = false; try{ const me = await tg(env, 'getMe'); admin = (await tg(env, 'getChatMember', {chat_id: m.chat.id, user_id: me.id})).status === 'administrator'; }catch(e){}
      await say(m.chat.id, admin ? '✅ القروب تربط مع Atelier Stock. حط الكوموندات هنا.' : '✅ القروب تربط. بقات خطوة: رد البوت أدمين في القروب باش يقدر يقرا الكوموندات.');
    }
    return json({ok: true});
  }
  if(chat !== cfg.chatId){
    return json({ok: true});
  }
  if(m.migrate_to_chat_id){ await fsPatch('meta/tg', {chatId: String(m.migrate_to_chat_id)}); return json({ok: true}); }
  if(m.from && m.from.is_bot) return json({ok: true});
  if(/^\//.test(text)) return json({ok: true});
  const path = `tgMsgs/${chat.replace('-', 'g')}_${String(m.message_id).padStart(10, '0')}`;
  if(up.edited_message){ await fsPatch(path, {text}, true); ctx.waitUntil(scanCall(env, '/edit', {mid: m.message_id, text}).catch(() => {})); return json({ok: true}); }
  let photo = null;
  if(Array.isArray(m.photo) && m.photo.length){
    const l = m.photo.slice().sort((a, b) => a.width - b.width), th = l.find(x => x.width >= 200) || l[0], b = l[l.length - 1];
    photo = {big: b.file_id, small: th.file_id, w: b.width, h: b.height};
  }else if(m.document && /^image\/(jpeg|png|webp)$/.test(m.document.mime_type || '') && Number(m.document.file_size || 0) < 15e6)
    photo = {big: m.document.file_id, small: (m.document.thumbnail || m.document).file_id, w: 0, h: 0};
  if(!photo && !text.trim()) return json({ok: true});
  // une erreur ici renvoie 500 : Telegram renvoie le message plus tard, aucune commande perdue
  const fresh = await fsPatch(path, {id: path.split('/')[1], chat, mid: m.message_id, at: new Date(m.date * 1000).toISOString(), from: String((m.from && m.from.first_name) || ''),
    text, photo, status: 'new'}, false);
  if(fresh) ctx.waitUntil(scanCall(env, '/add', {mid: m.message_id, chat, iso: new Date(m.date * 1000).toISOString(), file: photo ? photo.big : '', text}).catch(() => {}));   // ⛔ rupture ? lue par le relais, app fermée
  // emoji seul = fin d'une commande. Si ses infos sont sur une capture (pas de numéro écrit), on prévient ici.
  if(fresh && !photo && !/[\p{L}\p{N}]/u.test(text.replace(/[\u20E3\uFE0F]/g, '')) && /\p{Extended_Pictographic}/u.test(text)) ctx.waitUntil((async () => {
    const prev = await fsGetDoc(`tgMsgs/${chat.replace('-', 'g')}_${String(m.message_id - 1).padStart(10, '0')}`);
    if(!prev || !prev.photo || TG_PHONE.test(prev.text || '')) return;
    await tg(env, 'setMessageReaction', {chat_id: m.chat.id, message_id: m.message_id, reaction: [{type: 'emoji', emoji: '👍'}]}).catch(() => {});
    await pushNotify([{id: 'tg-' + m.message_id, title: '📥 Commande à confirmer', body: 'Commande en photo (capture)', kind: 'order'}]);
  })().catch(() => {}));
  if(fresh && TG_PHONE.test(text)) ctx.waitUntil(Promise.all([
    tg(env, 'setMessageReaction', {chat_id: m.chat.id, message_id: m.message_id, reaction: [{type: 'emoji', emoji: '👍'}]}).catch(() => {}),
    pushNotify([{id: 'tg-' + m.message_id, title: '📥 Commande à confirmer', body: text.replace(/\s+/g, ' ').slice(0, 90), kind: 'order'}]).catch(() => {})]));
  return json({ok: true});
}
async function tgFile(req, env){
  const b = await req.json().catch(() => ({}));
  if(!env.TELEGRAM_BOT_TOKEN || !/^[\w-]{5,40}$/.test(b.id || '') || typeof b.auth !== 'string' || b.auth.length < 100) return json({ok: false}, 403);
  // lecture de la fiche AVEC l'identité du téléphone : ce sont les règles Firestore qui décident
  const r = await realFetch(`${FS}/tgMsgs/${b.id}`, {headers: {Authorization: 'Bearer ' + b.auth}});
  if(!r.ok) return json({ok: false}, r.status === 404 ? 404 : 403);
  const p = fromFs({mapValue: {fields: (await r.json()).fields || {}}}).photo;
  if(!p) return json({ok: false}, 404);
  const f = await tg(env, 'getFile', {file_id: b.small ? p.small : p.big});
  const g = await rawFetch(`https://api.telegram.org/file/bot${String(env.TELEGRAM_BOT_TOKEN).trim()}/${f.file_path}`);
  if(!g.ok) return json({ok: false}, 502);
  return new Response(g.body, {headers: {...CORS, 'Content-Type': /png$/i.test(f.file_path) ? 'image/png' : /webp$/i.test(f.file_path) ? 'image/webp' : 'image/jpeg', 'Cache-Control': 'private, max-age=86400'}});
}

/* 📸 texte de la cliente sur une capture (page /ocr et commandes préparées par le relais) */
async function aiOcr(env, img){
  const prompt = `C'est une capture d'écran d'une conversation (Messenger, WhatsApp, Instagram…) entre une boutique et une cliente algérienne.
Recopie EXACTEMENT, ligne par ligne, le texte écrit par la cliente qui sert à la commande : nom, prénom, téléphone, wilaya, commune, adresse, bureau / stop desk.
Les messages de la cliente sont en général à GAUCHE (bulles grises) ; ceux de la boutique à DROITE (bulles colorées) : ignore ceux de la boutique, l'heure, les réactions, les boutons et la barre du haut.
Garde la langue d'origine (arabe, darija, français), ne traduis pas, ne corrige pas les chiffres. Réponds UNIQUEMENT avec ce texte.`;
  const models = ['@cf/meta/llama-4-scout-17b-16e-instruct', '@cf/mistralai/mistral-small-3.1-24b-instruct', '@cf/google/gemma-3-12b-it'];
  let text = '', err = '';
  for(const m of models){
    try{
      const r = await env.AI.run(m, {messages: [{role: 'user', content: [{type: 'text', text: prompt}, {type: 'image_url', image_url: {url: img}}]}], max_tokens: 700, temperature: 0});
      const raw = typeof r === 'string' ? r : (r && (r.response || r.result || '')) || '';
      text = (typeof raw === 'string' ? raw : JSON.stringify(raw)).replace(/^```[a-z]*\n?|```$/g, '').trim();
      if(text.length >= 5) return {text, model: m, err: ''};
    }catch(e){ err = String(e && e.message || e).slice(0, 200); }
  }
  return {text: '', err};
}
/* 🤖 lecture d'un message de cliente par l'IA Cloudflare (page /parse et nom dans l'alerte rupture) */
async function aiRead(env, text, hintW, hintC){
  const sys = `Tu lis un message de cliente algérienne (arabe, darija, français, arabizi) pour une commande livrée par ZR Express.
Réponds UNIQUEMENT avec un objet JSON, sans texte autour :
{"name": nom et prénom ou "", "phone": numéro algérien 0XXXXXXXXX ou "", "wilaya_code": numéro de wilaya 1-58 ou null, "wilaya": nom officiel de la wilaya en français ou "", "commune": nom officiel de la commune en français ou "", "address": quartier / rue / repère ou "", "delivery": "stopdesk" si elle récupère au bureau/agence/stop desk, "domicile" si livraison à la maison, sinon null, "office": ville du bureau stop desk ou ""}
Règles : n'invente rien ; une ville/commune citée (ex. "فالعلمة" = El Eulma, "بوسعادة" = Bou Saada) va dans "commune" et permet de déduire la wilaya ; "دزاير/العاصمة"=Alger, "بقاية/بجاية"=Béjaïa, "وهران/wahran"=Oran ; "اسمي/nesmi/smiti" = "je m'appelle" (ne fait pas partie du nom).
NOM : "name" = seulement le nom de la personne (prénom ET nom de famille s'ils sont donnés, même sur deux lignes : "الاسم" = prénom, "اللقب" = nom de famille), écrit comme dans le message. Jamais de salutation, de lieu, de produit ni de mot comme "الزبونة", "ماما", "اختي". Le nom ne va JAMAIS dans "address".
ADRESSE : "address" = seulement quartier / cité / rue / repère (حي، شارع، قرب…), sans le nom de la personne, sans la wilaya ni la commune si elles sont seules.`;
  const sysFull = sys + (hintW && hintC ? `\nLa wilaya semble être "${hintW}". Si c'est bien elle, "commune" doit être EXACTEMENT un nom de cette liste (choisis le plus proche de ce qu'écrit la cliente, même avec une faute ou en arabe) : ${hintC}` : '');
  const models = ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/meta/llama-3.1-8b-instruct'];
  let out = null, err = '';
  for(const m of models){
    try{
      const r = await env.AI.run(m, {messages: [{role: 'system', content: sysFull}, {role: 'user', content: text}], max_tokens: 300, temperature: 0});
      const raw = typeof r === 'string' ? r : (r && (r.response || r.result || '')) || '';
      const obj = typeof raw === 'object' ? raw : JSON.parse((String(raw).match(/\{[\s\S]*\}/) || ['{}'])[0]);
      if(obj && typeof obj === 'object'){ out = obj; break; }
    }catch(e){ err = String(e && e.message || e).slice(0, 200); }
  }
  return {out, err};
}
/* nom de la cliente dans les messages d'une commande, mêmes règles que l'app : étiquette (« الاسم : … »), sinon l'IA, sinon la 1re ligne
   qui n'est ni un lieu ni une salutation. Un mot que la cliente n'a pas écrit n'est jamais montré. Rien de sûr → ''. */
const nameNorm = t => String(t || '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[ً-ٰٟـ]/g, '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const NAME_LBL = /^\s*(?:(?:انا|أنا|نا)\s+)?(?:(?:ال)?[اإأ]سم(?:ي)?|يسموني|سموني|سميتي|سمي)(?:\s+(?:و\s*)?(?:ال)?لقب(?:ي)?)?(?:\s+الكامل)?(?=[\s:：\-–])\s*[:：\-–]?\s*|^\s*(?:nom\s*(?:et|&)?\s*pr[ée]nom|pr[ée]nom\s*(?:et|&)?\s*nom|nom\s+complet|full\s*name|nom|pr[ée]nom|name)(?=[\s:：\-–])\s*[:：\-–]?\s*/i;
const NAME_LAST = /^\s*(?:ال)?لقب(?:ي)?\s*[:：\-–]\s*|^\s*nom(?:\s+de\s+famille)?\s*[:：\-–]\s*/i, NAME_FIRST = /^\s*(?:ال)?[اإأ]سم(?:ي)?\s*[:：\-–]\s*|^\s*pr[ée]nom\s*[:：\-–]\s*/i;
const NOT_NAME = /(^| )(حي|شارع|نهج|طريق|عماره|زنقه|قرب|بجانب|مقابل|حومه|ولايه|بلديه|دايره|دائره|مكتب|بيرو|بورو|للدار|الدار|للمنزل|المنزل|توصيل|سلام|السلام|عليكم|مرحبا|راني|نحب|حبيت|نطلب|بغيت|شكرا|المجموع|مجموع|الف|cite|rue|route|quartier|residence|lotissement|bureau|stop|desk|stopdesk|domicile|maison|wilaya|commune|total|prix|salam|slm|bonjour|bonsoir|merci|commande|taille|xl|xxl|adrar|alger|ادرار|الشلف|الاغواط|ام البواقي|باتنه|بجايه|بسكره|بشار|البليده|البويره|تمنراست|تبسه|تلمسان|تيارت|تيزي وزو|الجزاير|العاصمه|الجلفه|جيجل|سطيف|سكيكده|بلعباس|عنابه|قالمه|قسنطينه|المديه|مستغانم|المسيله|معسكر|ورقله|وهران|البيض|اليزي|برج بوعريريج|بومرداس|الطارف|تندوف|تيسمسيلت|الوادي|خنشله|سوق اهراس|تيبازه|ميله|عين الدفلي|النعامه|عين تموشنت|غردايه|غليزان)( |$)/;
async function clientName(env, texts){
  const text = texts.join('\n').slice(0, 1500), lines = text.replace(new RegExp(TG_PHONE.source, 'g'), '\n').split(/\n+/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const neat = n => String(n || '').replace(/^[\s:：\-–|.,،]+|[\s:：\-–|.,،]+$/g, '').slice(0, 40), ok = n => /\p{L}{2}/u.test(n) && !/\d/.test(n);
  const f = lines.find(l => NAME_FIRST.test(l) && !/لقب/.test(l)), g = lines.find(l => NAME_LAST.test(l) && !/[اإأ]سم/.test(l));
  if(f && g && f !== g){ const n = neat(g.replace(NAME_LAST, '') + ' ' + f.replace(NAME_FIRST, '')); if(ok(n)) return {name: n, by: 'etiquette'}; }
  for(const l of lines){ const m = l.match(NAME_LBL); if(!m) continue; const n = neat(l.slice(m[0].length)); if(ok(n)) return {name: n, by: 'etiquette'}; }
  if(!text.trim()) return {name: '', by: ''};
  if(env.AI) try{
    const r = await Promise.race([aiRead(env, text, '', ''), new Promise(z => setTimeout(() => z(null), 9000))]), n = neat(r && r.out && r.out.name), has = new Set(nameNorm(text).split(' '));
    if(n && ok(n) && nameNorm(n).split(' ').every(w => has.has(w))) return {name: n, by: 'ia'};
  }catch(e){}
  // l'IA n'a pas répondu : 1re ligne courte sans chiffres, sans lieu ni salutation
  const l = lines.find(l => !/\d/.test(l) && l.length <= 40 && /\p{L}{2}/u.test(l) && !NOT_NAME.test(nameNorm(l)) && !WILAYAS.some(w => nameNorm(w) === nameNorm(l)));
  return {name: neat(l), by: l ? 'ligne' : ''};
}
/* 📥 Commandes du groupe Telegram préparées SANS ouvrir l'app.
   Durable Object « PhotoScan » : chaque photo est comparée ici aux empreintes du stock (tgPrints), le texte est lu avec les listes de l'app
   (meta/tgLists), puis la fiche complète est rangée dans tgDrafts — exactement celle que l'app aurait faite (mêmes fonctions : photo-scan.js
   et order-read.js sont fabriqués à partir des fichiers de l'app). Rien n'est enregistré ni envoyé à ZR : « Confirmer » reste dans l'app.
   Un modèle reconnu sans stock → notification sur les téléphones + réponse du bot sous la photo.
   Pourquoi un objet à part : la lecture d'une photo prend ~0,5 s de calcul (limite d'une page du relais gratuit : 0,01 s ; ici : 30 s),
   et il traite tout dans l'ordre. En cas de doute ou d'erreur → pas de fiche, l'app la prépare comme avant. */
const scanOf = env => env.SCAN ? env.SCAN.get(env.SCAN.idFromName('tg')) : null;
const scanCall = async (env, path, body) => { const s = scanOf(env); if(!s) return {ok: false}; const r = await s.fetch('https://scan' + path, {method: 'POST', body: JSON.stringify(body || {})}); return r.json(); };
export class PhotoScan{
  constructor(ctx, env){
    this.ctx = ctx; this.env = env; this.sql = ctx.storage.sql;
    const T = q => this.sql.exec(q);
    T('CREATE TABLE IF NOT EXISTS msg(mid INTEGER PRIMARY KEY, chat TEXT, iso TEXT, at INTEGER, file TEXT, text TEXT, tries INTEGER DEFAULT 0, seen INTEGER DEFAULT 0, res TEXT, dr INTEGER DEFAULT 0)');
    T('CREATE TABLE IF NOT EXISTS said(mid INTEGER, k TEXT, at INTEGER, app INTEGER, PRIMARY KEY(mid, k))');
    T('CREATE TABLE IF NOT EXISTS prints(id TEXT PRIMARY KEY, sig INTEGER, pid TEXT, code TEXT, base INTEGER, ar REAL, px BLOB)');
    T('CREATE TABLE IF NOT EXISTS mem(id TEXT PRIMARY KEY, k TEXT, at TEXT, js TEXT, px BLOB)');      // 🧠 corrections (photos et mots)
    T('CREATE TABLE IF NOT EXISTS lu(k TEXT PRIMARY KEY, at INTEGER, js TEXT)');                       // textes déjà lus : jamais deux fois la même question à l'IA
    T('CREATE TABLE IF NOT EXISTS zrl(id TEXT PRIMARY KEY, chk INTEGER, every INTEGER, sent INTEGER, stage TEXT, js TEXT)');   // 🚚 colis suivis (voir cron)
    T('DROP TABLE IF EXISTS q'); T('DROP TABLE IF EXISTS learn');                                      // 1re version
  }
  rows(q, ...a){ return this.sql.exec(q, ...a).toArray(); }
  async fetch(req){
    if(this.env.FCM_SA) FCM_SA = this.env.FCM_SA;
    const path = new URL(req.url).pathname, b = await req.json().catch(() => ({}));
    if(path === '/add'){
      this.sql.exec('INSERT OR IGNORE INTO msg(mid, chat, iso, at, file, text, seen) VALUES(?, ?, ?, ?, ?, ?, ?)', b.mid, b.chat, b.iso || new Date().toISOString(), Date.now(), b.file || '', b.text || '', b.file ? 0 : 1);
      // on attend 6 s de calme (photos + numéro arrivent à la suite), 25 s au plus
      const first = this.rows('SELECT MIN(at) AS a FROM msg WHERE dr = 0 AND at > ?', Date.now() - 60000)[0].a || Date.now();
      await this.ctx.storage.setAlarm(Math.max(Date.now() + 500, Math.min(Date.now() + 6000, first + 25000))); return Response.json({ok: true});
    }
    if(path === '/edit'){ this.sql.exec('UPDATE msg SET text = ?, dr = 0 WHERE mid = ?', b.text || '', b.mid); await this.ctx.storage.setAlarm(Date.now() + 4000); return Response.json({ok: true}); }
    if(path === '/users/put'){ await this.ctx.storage.put('users', String(b.j || '')); return Response.json({ok: true}); }   // appelé seulement par authUsers
    if(path === '/users/get') return Response.json({ok: true, j: (await this.ctx.storage.get('users')) || ''});
    if(path === '/zrl/next') return Response.json(await this.zrNext(!!b.turn));
    if(path === '/zrl/done'){ (b.done || []).forEach(d => this.zrDone(d)); return Response.json({ok: true}); }
    // un message attend encore (limite Firebase, coupure…) et plus aucun réveil prévu : on relance la préparation
    if(path === '/wake'){ const w = this.late() && !(await this.ctx.storage.getAlarm()); if(w) await this.ctx.storage.setAlarm(Date.now() + 500); return Response.json({ok: true, wake: w}); }
    if(path === '/say') return Response.json(await this.say(b.chat, b.mids, b.on, b.items, true, b.who));
    if(path === '/stat') return Response.json({ok: true, photos: this.rows('SELECT COUNT(*) AS n FROM prints')[0].n, listes: !!(await this.ctx.storage.get('listsAt')), attente: this.rows('SELECT COUNT(*) AS n FROM msg WHERE dr = 0')[0].n, last: (await this.ctx.storage.get('last')) || null, fiche: (await this.ctx.storage.get('fiche')) || null});
    return Response.json({ok: false}, {status: 404});
  }
  late(){ return this.rows('SELECT 1 AS x FROM msg WHERE dr = 0 AND at > ? LIMIT 1', Date.now() - 864e5).length > 0; }
  /* ---------- 🚚 liste des colis suivis ---------- */
  zrPut(o, chk){
    const z = o.zr || {}, wait = z.status === 'queued' || z.status === 'sending';
    if(z.parcelId ? !(z.active || z.status === 'sent') : !wait){ this.sql.exec('DELETE FROM zrl WHERE id = ?', o.id); return; }
    const every = z.stage === 'delivered' ? 6 * 36e5 : z.stage === 'out_for_delivery' || z.situation ? 10 * 60000 : TRACK_EVERY_MS;
    const old = this.rows('SELECT chk FROM zrl WHERE id = ?', o.id)[0];
    this.sql.exec('INSERT OR REPLACE INTO zrl(id, chk, every, sent, stage, js) VALUES(?, ?, ?, ?, ?, ?)', o.id, Math.max(chk || 0, Number(z.lastCheck) || 0, old ? old.chk : 0), every, z.parcelId ? 1 : 0, z.stage || '', JSON.stringify(o));
  }
  zrDone(d){
    const r = this.rows('SELECT js FROM zrl WHERE id = ?', d.id)[0]; if(!r) return;
    if(d.del) this.sql.exec('DELETE FROM zrl WHERE id = ?', d.id);
    else if(d.zr) this.zrPut({...JSON.parse(r.js), zr: d.zr}, Date.now());
    else this.sql.exec('UPDATE zrl SET chk = ? WHERE id = ?', Date.now(), d.id);
  }
  // toutes les 10 min : seulement ce qui a changé ; toutes les 3 h : tous les colis en route ; une fois par jour : aussi les livrés pas encore encaissés
  async zrSync(){
    const S = this.ctx.storage, now = Date.now(), t = (await S.get('zrl')) || {full: 0, all: 0, cur: ''};
    const str = v => ({stringValue: v}), field = f => ({field: {fieldPath: f}});
    // une fiche qui n'est plus dans la réponse complète n'est plus à suivre (sauf si la réponse est coupée par la limite)
    const whole = (l, max, w) => { if(l.length >= max) return; const has = new Set(l.map(o => o.id)); this.rows('SELECT id FROM zrl WHERE ' + w).forEach(r => { if(!has.has(r.id)) this.sql.exec('DELETE FROM zrl WHERE id = ?', r.id); }); };
    let n = 0;
    if(now - t.all > 24 * 36e5){ const l = await activeOrders(false, 1000); l.forEach(o => this.zrPut(o)); whole(l, 1000, "stage = 'delivered'"); n += l.length; t.all = now; }
    if(now - t.full > 3 * 36e5){ const l = await activeOrders(true, 600); l.forEach(o => this.zrPut(o)); whole(l, 600, "stage <> 'delivered'"); n += l.length; t.full = now; t.cur = new Date(now - 12e4).toISOString(); }
    else{
      const [a, b] = await Promise.all([ordersWhere({fieldFilter: {...field('zr.status'), op: 'IN', value: {arrayValue: {values: ['queued', 'sending'].map(str)}}}}, 200),
        ordersWhere({fieldFilter: {...field('zr.updatedAt'), op: 'GREATER_THAN', value: str(t.cur)}}, 300)]);
      a.concat(b).forEach(o => this.zrPut(o)); n += a.length + b.length;
      if(b.length < 300) t.cur = new Date(now - 12e4).toISOString(); else t.full = 0;   // trop de changements d'un coup : relecture complète au passage suivant
    }
    await S.put('zrl', t); return n;
  }
  async zrNext(turn){
    let sync = ''; if(turn || !(await this.ctx.storage.get('zrl'))) try{ sync = await this.zrSync(); }catch(e){ sync = String(e && e.message || e).slice(0, 80); }
    const js = l => l.map(r => JSON.parse(r.js));
    return {ok: true, sync, n: this.rows('SELECT COUNT(*) AS n FROM zrl')[0].n,
      send: turn ? js(this.rows('SELECT js FROM zrl WHERE sent = 0 LIMIT 40')) : [],
      due: js(this.rows('SELECT js FROM zrl WHERE sent = 1 AND chk + every < ? ORDER BY chk LIMIT 14', Date.now()))};
  }
  // dit une seule fois par article et par commande ; réservé AVANT l'envoi (rien d'asynchrone entre la lecture et l'écriture)
  async say(chat, mids, on, items, app, who){
    const now = Date.now(), has = x => mids.some(m => this.rows('SELECT 1 AS x FROM said WHERE mid = ? AND k = ?', m, x.k).length)
      || (!app && this.rows('SELECT 1 AS x FROM said WHERE app = 1 AND k = ? AND mid BETWEEN ? AND ? AND at > ?', x.k, on - 15, on + 15, now - 9e5).length);
    const fresh = items.filter(x => !has(x)); if(!fresh.length) return {ok: true, sent: 0};
    fresh.forEach(x => this.sql.exec('INSERT OR REPLACE INTO said(mid, k, at, app) VALUES(?, ?, ?, ?)', on, x.k, now, app ? 1 : 0));
    const text = '⚠️ ' + (fresh.length > 1 ? 'هذو المودالات rupture، لازم يتبدلو' : 'هذا المودال rupture، لازم يتبدل') + ' :\n' + fresh.map(x => '• ' + x.name + (x.st > 0 ? ' (باقي ' + x.st + ' برك)' : '')).join('\n');
    try{ await tg(this.env, 'sendMessage', {chat_id: chat, text, reply_parameters: {message_id: on, allow_sending_without_reply: true}}); }
    catch(e){ if(app){ fresh.forEach(x => this.sql.exec('DELETE FROM said WHERE mid = ? AND k = ?', on, x.k)); return {ok: false}; } }   // photo lue ici : la notification part quand même
    if(app) await this.notify(on, fresh, who);
    return {ok: true, sent: fresh.length, fresh};
  }
  async notify(mid, items, who){
    const names = [...new Set(items.map(x => x.name))];
    await pushNotify([{id: 'rup-' + mid, kind: 'tgrup', ttl: 6 * 3600, title: '⛔ مودال rupture في طلبية', body: names.join('، ').slice(0, 140) + ' — لازم ' + (names.length > 1 ? 'يتبدلو' : 'يتبدل') + (who ? '\n👤 ' + who : '')}]).catch(() => {});
  }
  // empreintes du stock : on ne relit que celles qui ont changé (1 lecture si rien n'a bougé)
  async refresh(){
    const [idx, light] = await Promise.all([fsGetDoc('meta/tgPrints'), fsGetDoc('meta/stockLight')]);
    let m = {}; try{ m = JSON.parse((idx && idx.m) || '{}'); }catch(e){}
    const mine = new Map(this.rows('SELECT id, sig FROM prints').map(r => [r.id, r.sig]));
    if(Object.keys(m).length) mine.forEach((s, id) => { if(!(id in m)) this.sql.exec('DELETE FROM prints WHERE id = ?', id); });
    const todo = Object.keys(m).filter(id => mine.get(id) !== m[id]).slice(0, 1500), base = FS.replace(/^https:\/\/firestore\.googleapis\.com\/v1\//, '');
    for(let i = 0; i < todo.length; i += 100){
      const r = await fetch(`${FS}:batchGet?key=${FS_KEY}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({documents: todo.slice(i, i + 100).map(id => base + '/tgPrints/' + encodeURIComponent(id))})});
      if(!r.ok) throw new Error('empreintes ' + r.status);
      (await r.json()).filter(x => x.found).forEach(x => { const d = fromFs({mapValue: {fields: x.found.fields || {}}}), px = d.px ? unb64(d.px) : null; if(px && px.length === 6912) this.sql.exec('INSERT OR REPLACE INTO prints(id, sig, pid, code, base, ar, px) VALUES(?, ?, ?, ?, ?, ?, ?)', x.found.name.split('/').pop(), Number(d.s), String(d.pid), String(d.code), d.base ? 1 : 0, Number(d.ar), px); });
    }
    // 🧠 corrections de l'équipe : seules les nouveautés (400 par tour, la suite au passage suivant)
    const from = (await this.ctx.storage.get('memAt')) || '';
    const q = await fetch(`${FS}:runQuery?key=${FS_KEY}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({structuredQuery: {from: [{collectionId: 'tgLearn'}], where: {fieldFilter: {field: {fieldPath: 'at'}, op: 'GREATER_THAN', value: {stringValue: from}}}, orderBy: [{field: {fieldPath: 'at'}, direction: 'ASCENDING'}], limit: 400}})});
    if(q.ok){ let last = from;
      (await q.json()).filter(x => x.document).forEach(x => { const d = fromFs({mapValue: {fields: x.document.fields || {}}}), id = x.document.name.split('/').pop(), px = d.px ? unb64(d.px) : null; if(d.at > last) last = d.at; delete d.px;
        if(d.del || (d.k === 'p' && !px)) this.sql.exec('DELETE FROM mem WHERE id = ?', id); else this.sql.exec('INSERT OR REPLACE INTO mem(id, k, at, js, px) VALUES(?, ?, ?, ?, ?)', id, String(d.k), String(d.at), JSON.stringify(d), px); });
      if(last !== from) await this.ctx.storage.put('memAt', last); }
    // listes wilayas / communes de l'app : relues toutes les 6 h
    if(Date.now() - ((await this.ctx.storage.get('listsAt')) || 0) > 6 * 36e5){ const l = await fsGetDoc('meta/tgLists').catch(() => null); if(l && l.j){ this.sql.exec("INSERT OR REPLACE INTO lu(k, at, js) VALUES('listes', ?, ?)", 9e15, l.j); await this.ctx.storage.put('listsAt', Date.now()); } }
    let items = {}; try{ items = JSON.parse((light && light.data) || '{}').items || {}; }catch(e){}
    return items;
  }
  // une erreur (limite Firebase, coupure) ne perd rien : nouvel essai toutes les 5 min tant qu'une commande de moins de 24 h attend
  async alarm(){
    try{ await this.scan(); }
    catch(e){ await this.ctx.storage.put('fiche', {at: new Date().toISOString(), err: String(e && e.message || e).slice(0, 160)}); if(this.late()) await this.ctx.storage.setAlarm(Date.now() + 3e5); }
  }
  async scan(){
    if(this.env.FCM_SA) FCM_SA = this.env.FCM_SA;
    if(!this.rows('SELECT 1 AS x FROM msg WHERE dr = 0 LIMIT 1').length) return;
    const items = await this.refresh();
    // article ↔ clé de l'app (« id » ou « id::color::n »), comme dans stockLight : pièce 0 = photo de vitrine (une vraie couleur, son propre stock), pièce n = couleur n
    const at = (pid, code, base) => { const p = items[pid]; if(!p) return null; const n = base ? 0 : p.pieces.findIndex((x, i) => i && x.k === code); if(n < 0) return null; return {key: n ? pid + '::color::' + (n - 1) : pid, name: p.n + (n ? '#' + n : ''), q: Number(p.pieces[n].q) || 0}; };
    const info = new Map(), stock = new Map(), byG = new Map();
    this.rows('SELECT pid, code, base, sig, ar, px FROM prints').forEach(r => { const a = at(r.pid, r.code, r.base); if(a){ a.g = r.sig; info.set(a.key, a); stock.set(a.key, {px: new Uint8Array(r.px), ar: r.ar}); if(!r.base) byG.set(r.pid + '|' + r.sig, a.key); } });
    const wait = this.rows('SELECT * FROM msg WHERE seen = 0 ORDER BY mid LIMIT 6');
    if(wait.length){
      const learned = this.rows("SELECT id, js, px FROM mem WHERE k = 'p' ORDER BY at DESC LIMIT 400").map(r => { const e = JSON.parse(r.js), a = e.ci == null ? at(String(e.pid), '', true) : (e.code ? at(String(e.pid), String(e.code), false) : null); return {id: r.id, key: a ? a.key : (e.ci != null && byG.get(e.pid + '|' + e.g)) || '', px: new Uint8Array(r.px), ar: Number(e.ar)}; });
      for(const m of wait){
        let res = null, err = '';
        try{
          if(!stock.size) throw new Error('empreintes absentes');
          const f = await tg(this.env, 'getFile', {file_id: m.file}), g = await rawFetch(`https://api.telegram.org/file/bot${String(this.env.TELEGRAM_BOT_TOKEN).trim()}/${f.file_path}`);
          if(!g.ok) throw new Error('photo ' + g.status);
          const u = new Uint8Array(await g.arrayBuffer());
          if(u[0] !== 0xFF || u[1] !== 0xD8) throw new Error('format');
          res = readPhoto(decodeJpeg(u, {useTArray: true, maxMemoryUsageInMB: 90, maxResolutionInMP: 12}), stock, learned);
          res.parts.forEach(p => { p.px = b64(p.px); });
        }catch(e){ err = String(e && e.message || e).slice(0, 120); }
        this.sql.exec('UPDATE msg SET tries = tries + 1, seen = ?, res = ? WHERE mid = ?', err && m.tries < 2 && err !== 'format' ? 0 : 1, res ? JSON.stringify(res) : null, m.mid);
        const sure = res ? orderRows([this.photo(res)]).rows.filter(r => r.key).map(r => info.get(r.key)).filter(Boolean) : [];
        await this.ctx.storage.put('last', {at: new Date().toISOString(), vues: res ? res.parts.length : 0, sures: sure.length, rupture: sure.filter(a => !(a.q > 0)).length, modeles: sure.slice(0, 8).map(a => a.name + ' : ' + a.q), err});
      }
      if(this.rows('SELECT 1 AS x FROM msg WHERE seen = 0 LIMIT 1').length){ await this.ctx.storage.setAlarm(Date.now() + 1500); return; }
    }
    await this.prepare(info);
    const old = Date.now() - 3 * 864e5; for(const t of ['msg', 'said', 'lu']) this.sql.exec('DELETE FROM ' + t + ' WHERE at < ?', old);
  }
  photo(r){ return {...r, parts: r.parts.map(p => ({...p, px: unb64(p.px)}))}; }
  // toutes les photos sont lues : commandes découpées comme dans l'app, puis pour chacune la fiche, et l'alerte si un article manque
  async prepare(info){
    const base = FS.replace(/^https:\/\/firestore\.googleapis\.com\/v1\//, ''), idOf = m => m.chat.replace('-', 'g') + '_' + String(m.mid).padStart(10, '0');
    const rows = this.rows('SELECT mid, chat, iso, at, file, text, dr FROM msg WHERE at > ? ORDER BY mid DESC LIMIT 40', Date.now() - 864e5).reverse(); if(!rows.length) return;
    // état réel des messages (déjà confirmés, ignorés, fusionnés…) : il change le découpage
    const st = new Map(), r = await fetch(`${FS}:batchGet?key=${FS_KEY}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({documents: rows.map(m => base + '/tgMsgs/' + idOf(m)), mask: {fieldPaths: ['status', 'savingAt', 'join', 'text']}})});
    if(!r.ok) throw new Error('messages ' + r.status);
    (await r.json()).filter(x => x.found).forEach(x => st.set(x.found.name.split('/').pop(), fromFs({mapValue: {fields: x.found.fields || {}}})));
    const all = rows.map(m => { const id = idOf(m), s = st.get(id) || {status: 'ignored'}; return {id, chat: m.chat, mid: m.mid, at: m.iso, got: m.at, dr: m.dr, photo: m.file ? {} : null, text: s.text === undefined ? m.text : s.text, status: s.status, savingAt: s.savingAt, join: !!s.join}; });
    const groups = tgGroup(all).filter(g => !g.sep), inLive = new Set(groups.flatMap(g => g.msgs.map(m => m.mid)));
    const fin = l => l.forEach(m => this.sql.exec('UPDATE msg SET dr = 1 WHERE mid = ?', m.mid));
    fin(all.filter(m => !m.dr && !inLive.has(m.mid)));
    let later = 0, n = 0;
    for(const g of groups){
      if(!g.msgs.some(m => !m.dr)) continue;
      // numéro pas encore écrit : on lui laisse 25 s
      if(!g.phones.length && !g.closed && Date.now() - g.msgs[g.msgs.length - 1].got < 25000){ later = 25500 - (Date.now() - g.msgs[g.msgs.length - 1].got); continue; }
      if(++n > 4){ later = later || 1500; break; }                                                                  // le reste au prochain passage
      const why = await this.one(g, info).catch(async e => { const err = String(e && e.message || e).slice(0, 160); await this.ctx.storage.put('fiche', {at: new Date().toISOString(), err}); return err; });
      if(/ 429/.test(why)) throw new Error('limite Firebase : ' + why);                                              // réessayé plus tard, la commande reste en attente
      fin(g.msgs);
    }
    if(later) await this.ctx.storage.setAlarm(Date.now() + later);
  }
  async one(g, info){
    const mids = g.msgs.map(m => m.mid), ph = g.photos.map(m => { const x = this.rows('SELECT res FROM msg WHERE mid = ?', m.mid)[0]; return x && x.res ? this.photo(JSON.parse(x.res)) : null; });
    const whole = ph.every(Boolean), a = orderRows(ph.slice(0, 20).map(x => x || {parts: []}));
    // texte : les messages, ou la capture s'il n'y a pas de numéro écrit
    let shotText = '', ocrFail = false, shot = '';
    if(!g.phones.length && a.texts.length){
      const seen = new Set(), l = []; let bad = false;
      for(const img of a.texts.slice(0, 5)){ const t = await this.cached('ocr' + this.hash(img), async () => (await aiOcr(this.env, img)).text || null); if(!t){ bad = true; continue; } ocrClean(t).split('\n').forEach(x => { const k = x.replace(/\s+/g, ' '); if(k && !seen.has(k)){ seen.add(k); l.push(x); } }); }
      shotText = l.join('\n'); ocrFail = !shotText && bad; if(shotText) shot = shrink(a.texts[a.texts.length - 1], 560, 60);
    }
    const text = g.phones.length ? textOf(g) : [shotText, textOf(g)].filter(Boolean).join('\n'), lists = this.rows("SELECT js FROM lu WHERE k = 'listes'")[0];
    let i = null, why = '';
    if(!whole) why = 'photo non lue'; else if(!lists) why = 'listes absentes'; else if(ocrFail) why = 'capture illisible';
    else if(!text.trim()) i = {doubt: []};
    else{
      const L = (await fsGetDoc('meta/parseLearn').catch(() => null)) || {}, words = this.rows("SELECT js FROM mem WHERE k <> 'p'").map(x => JSON.parse(x.js));
      const R = makeReader({...JSON.parse(lists.js), LEARN: L, words, ai: b => this.cached('ai' + this.hash(JSON.stringify(b)), async () => Promise.race([aiRead(this.env, String(b.text || '').slice(0, 2000), String(b.wilaya || '').slice(0, 60), Array.isArray(b.communes) ? b.communes.slice(0, 160).map(x => String(x).slice(0, 60)).join(' | ') : '').then(x => x.out), new Promise(z => setTimeout(() => z(null), 25000))]))});
      i = await R.parse(text);
    }
    const lines = a.rows.map(r => ({...r, cands: r.cands.filter(k => info.has(k)).map(k => ({key: k, g: info.get(k).g}))})).map(r => r.key && !info.has(r.key) ? {...r, key: '', s: r.cands.length ? 'ask' : 'none'} : r);
    // 1) la fiche (jamais par-dessus une fiche identique : elle a peut-être déjà été complétée dans l'app)
    let wrote = 0;
    if(!why) try{
      const id = g.msgs[0].id, sg = orderSig(g), url = `${FS}/tgDrafts/${id}`, o = await fetch(`${url}?key=${FS_KEY}`), old = o.ok ? await o.json() : null;
      if(!o.ok && o.status !== 404) throw new Error('fiche ' + o.status);
      if(!old || fromFs({mapValue: {fields: old.fields || {}}}).sig !== sg){
        const d = {id, sig: sg, at: new Date().toISOString(), by: 'relais', rows: lines.map(({f, ...r}) => r), info: i, text, ocr: !g.phones.length && !!shotText, shot, hidden: a.hidden,
          note: (g.phones.length ? g.texts.filter(t => !tgPhones(t).length).join(' · ') : textOf(g)).slice(0, 300)};
        const w = await fetch(`${url}?key=${FS_KEY}&currentDocument.${old ? 'updateTime=' + encodeURIComponent(old.updateTime) : 'exists=false'}`, {method: 'PATCH', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({fields: toFs(d).mapValue.fields})});
        if(w.ok) wrote = 1; else if(![400, 409, 412].includes(w.status)) why = 'écriture ' + w.status;               // l'app vient de l'écrire : on garde la sienne
      }
    }catch(e){ why = String(e && e.message || e).slice(0, 120); }   // l'alerte part quand même ; l'app préparera la fiche
    // 2) articles sans stock
    const need = new Map(); lines.forEach(r => { if(r.key){ const x = need.get(r.key) || {n: 0}; x.n++; x.mid = g.photos[r.f].mid; need.set(r.key, x); } });
    const low = [...need].map(([k, x]) => ({k, name: info.get(k).name, st: Math.max(0, info.get(k).q), n: x.n, mid: x.mid})).filter(x => x.st < x.n), out = []; let by = '';
    for(const mid of [...new Set(low.map(x => x.mid))]){ const s = await this.say(g.msgs[0].chat, mids, mid, low.filter(x => x.mid === mid), false); (s.fresh || []).forEach(x => out.push(x)); }
    if(out.length){
      let name = i && i.name || '', tel = i && (i.phone || i.phoneBad) || (g.phones[0] ? '0' + g.phones[0] : ''); by = name ? 'fiche' : '';
      if(!name && !i){ const c = await clientName({}, [textOf(g)]).catch(() => ({name: '', by: ''})); name = c.name; by = c.by; }
      await this.notify(out[0].mid, out, [name, tel].filter(Boolean).join(' · '));
    }
    await this.ctx.storage.put('fiche', {at: new Date().toISOString(), ecrite: wrote, photos: ph.length, lignes: lines.length, sures: lines.filter(r => r.s === 'sure').length, complete: !!(i && i.name && i.phone && i.wilaya && (i.commune || i.office)), alerte: out.length, nom: by, err: why});   // jamais de donnée de cliente ici (page publique)
    return why;
  }
  hash(t){ let a = 5381, b = 52711; for(let i = 0; i < t.length; i++){ const c = t.charCodeAt(i); a = (a * 33) ^ c; b = (b * 31 + c) | 0; } return (a >>> 0).toString(36) + (b >>> 0).toString(36) + t.length; }
  async cached(k, f){ const o = this.rows('SELECT js FROM lu WHERE k = ?', k)[0]; if(o) return JSON.parse(o.js); const v = await f(); if(v !== null && v !== undefined) this.sql.exec('INSERT OR REPLACE INTO lu(k, at, js) VALUES(?, ?, ?)', k, Date.now(), JSON.stringify(v)); return v; }
}
/* l'app (ouverte) a trouvé une rupture que le relais n'a pas vue (modèle choisi à la main, stock vendu entre-temps…).
   Le message est lu avec l'identité du téléphone : ce sont les règles Firestore qui décident. */
async function tgRupture(req, env){
  const b = await req.json().catch(() => ({})), ID = /^[\w-]{5,40}$/, num = x => Number(String(x).split('_').pop());
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 12).map(x => ({k: String((x && x.k) || '').slice(0, 120), name: String((x && x.name) || '').replace(/\s+/g, ' ').slice(0, 80), st: Math.max(0, Number(x && x.st) || 0)})).filter(x => x.k && x.name);
  if(!env.TELEGRAM_BOT_TOKEN || !ID.test(b.id || '') || !items.length || typeof b.auth !== 'string' || b.auth.length < 100) return json({ok: false}, 403);
  const r = await realFetch(`${FS}/tgMsgs/${b.id}`, {headers: {Authorization: 'Bearer ' + b.auth}});
  if(!r.ok) return json({ok: false}, r.status === 404 ? 404 : 403);
  const m = fromFs({mapValue: {fields: (await r.json()).fields || {}}}), cfg = (await fsGetDoc('meta/tg')) || {};
  if(!m.chat || m.chat !== cfg.chatId || (m.status !== 'new' && m.status !== 'saving')) return json({ok: true, sent: 0});
  const pre = m.chat.replace('-', 'g') + '_', mids = [b.id].concat(Array.isArray(b.ids) ? b.ids.slice(0, 60) : []).filter(x => ID.test(x) && String(x).startsWith(pre)).map(num);
  const s = await scanCall(env, '/say', {chat: m.chat, mids: [...new Set(mids)], on: mids.includes(num(b.on)) ? num(b.on) : num(b.id), items, who: String(b.who || '').replace(/\s+/g, ' ').slice(0, 70)});
  return json({ok: !!s.ok, sent: s.sent || 0}, s.ok ? 200 : 502);
}

/* ---------- HTTP ---------- */
const CORS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization'};
const json = (b, s = 200) => new Response(JSON.stringify(b), {status: s, headers: {...CORS, 'Content-Type': 'application/json'}});

/* ---------- Chatbot Messenger (SendPulse) : modèles en stock depuis le catalogue ---------- */
const SITE = 'https://aa-vetements.github.io/';
const U = s => /^https?:/.test(String(s || '')) ? s : SITE + s;   // photo du site, ou photo servie en direct par /img
const BOT_CATS = {pyjama: 'بيجامات', fond: 'فوندغوب', robe: 'روبات', nuisette: 'نويزات', bra: 'براسيار جيب', short: 'بيستي شورت', hijab: 'حجابات'};
const cut = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
/* stock en direct : même petit document que le catalogue du site (meta/stockLight, écrit par l'app à chaque changement).
   Une pièce vendue (qty 0) n'est plus proposée par le bot, même si catalog.json a des heures de retard. */
let stockCache = null, stockItems = null, stockAt = 0; const priceMap = new Map();
async function liveStock(d, origin){
  try{
    if(!stockCache || Date.now() - stockAt > 15000){
      const r = await fetch(`${FS}/meta/stockLight?key=${FS_KEY}`);
      if(!r.ok) throw new Error('Firestore ' + r.status);
      const doc = fromFs({mapValue: {fields: (await r.json()).fields || {}}});
      const light = JSON.parse((doc && doc.data) || '{}');
      if(!light.items || !Object.keys(light.items).length) return;
      const map = new Map(); priceMap.clear();
      for(const [id, it] of Object.entries(light.items)){
        const q = new Map(); (it.pieces || []).forEach(x => q.set(String(x.k), Number(x.q) || 0));
        (it.pieces || []).forEach(x => { if(Number(x.p) > 0) priceMap.set(String(id) + '|' + String(x.k), Number(x.p)); });
        map.set(String(id), q);
      }
      stockCache = map; stockItems = light.items; stockAt = Date.now();
    }
    (d.models || []).forEach(m => {
      const q = stockCache.get(String(m.id));
      if(!q){ m.pieces = []; return; }                       // produit supprimé
      m.pieces = (m.pieces || []).filter(x => { const k = String(x.code || (m.id + '-0')); return !q.has(k) || q.get(k) > 0; });
      m.pieces.forEach(x => { const pr = priceMap.get(String(m.id) + '|' + String(x.code || (m.id + '-0'))); if(pr) x.price = pr; });   // prix à jour
    });
    // nouveaux modèles / nouvelles couleurs pas encore dans catalog.json : photo servie en direct par /img
    if(origin && stockItems){
      const byId = new Map((d.models || []).map(m => [String(m.id), m]));
      for(const [id, it] of Object.entries(stockItems)){
        const inStock = (it.pieces || []).filter(x => Number(x.q) > 0);
        if(!inStock.length) continue;
        let m = byId.get(String(id));
        const known = new Set(m ? m.pieces.map(x => String(x.code || (m.id + '-0'))) : []);
        const add = inStock.filter(x => !known.has(String(x.k))).map((x, i) => {
          const src = origin + '/img?id=' + encodeURIComponent(id) + '&k=' + encodeURIComponent(x.k);
          return {q: src, t: src, f: src, code: String(x.k), qty: Number(x.q), price: Number(x.p) || 0, color: x.c || ''};
        });
        if(!add.length) continue;
        if(!m){ m = {id, cat: it.cat || '', order: it.o || 0, name: it.n || '', pieces: [], bundle: it.b ? {n: it.b.n, p: it.b.p} : null}; (d.models = d.models || []).push(m); byId.set(String(id), m); }
        m.pieces = m.pieces.concat(add);
      }
    }
  }catch(e){ /* Firestore injoignable : on garde le catalogue tel quel */ }
}
/* photo d'une pièce lue directement dans Atelier Stock (pour un modèle pas encore dans catalog.json) */
async function liveImage(req, ctx){
  const cache = caches.default, hit = await cache.match(req);
  if(hit) return hit;
  const u = new URL(req.url), id = u.searchParams.get('id') || '', k = u.searchParams.get('k') || '';
  const r = await fetch(`${FS}/products/${encodeURIComponent(id)}?key=${FS_KEY}`);
  if(!r.ok) return new Response('not found', {status: 404});
  const f = (await r.json()).fields || {}, p = {}; for(const x in f) p[x] = fromFs(f[x]);
  let src = String(p.code || (id + '-0')) === k ? p : null;
  (p.colors || []).forEach((c, i) => { if(!src && c && String(c.code || (id + '-' + (i + 1))) === k) src = c; });
  if(!src) return new Response('not found', {status: 404});
  let data = src.img || '';
  if(src.imgId){   // la vraie photo (grande) est dans photos/{imgId}, le produit ne garde qu'une miniature
    try{ const pr = await fetch(`${FS}/photos/${encodeURIComponent(src.imgId)}?key=${FS_KEY}`); if(pr.ok){ const pf = (await pr.json()).fields || {}; const dd = fromFs(pf.d); if(dd) data = dd; } }catch(e){}
  }
  const m = String(data).match(/^data:(image\/[a-z+]+);base64,(.*)$/s);
  if(!m) return new Response('no image', {status: 404});
  const bin = atob(m[2]), buf = new Uint8Array(bin.length);
  for(let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  const res = new Response(buf, {headers: {'content-type': m[1], 'cache-control': 'public, max-age=86400', 'access-control-allow-origin': '*'}});
  if(ctx && ctx.waitUntil) ctx.waitUntil(cache.put(req, res.clone()));
  return res;
}
async function botCatalog(req){
  const u = new URL(req.url);
  const key = u.searchParams.get('c') || '';
  const cat = BOT_CATS[key] || key;
  const per = Math.min(10, Math.max(1, Number(u.searchParams.get('n')) || 10));
  const page = Math.max(1, Number(u.searchParams.get('p')) || 1);
  const r = await fetch(SITE + 'catalog.json', {cf: {cacheTtl: 60, cacheEverything: true}});
  const d = await r.json();
  await liveStock(d, u.origin);   // le catalogue du site peut avoir des heures de retard : on retire ce qui est en rupture MAINTENANT
  const all = (d.models || []).filter(m => (!cat || m.cat === cat) && m.pieces && m.pieces.length)
    .sort((a, b) => (b.order || 0) - (a.order || 0));   // nouveaux modèles d'abord
  // format « bloc dynamique » (Botcake / ManyChat) : TOUS les modèles en une réponse, 10 cartes par message
  if(u.searchParams.get('f') === 'v2'){
    const card = m => {
      const ps = m.pieces, prices = ps.map(x => Number(x.price) || 0), min = Math.min(...prices), max = Math.max(...prices);
      return {title: cut(m.name + ' — ' + (min === max ? '' : 'من ') + min + ' دج', 80),
        subtitle: cut('🎨 ' + (ps.length > 1 ? ps.length + ' ألوان: ' + ps.map(x => x.color).join('، ') : ps[0].color) + (m.bundle ? ' · 🎁 ' + m.bundle.n + ' بـ ' + m.bundle.p + ' دج' : ''), 80),
        image_url: U(ps[0].q || ps[0].m || ps[0].t),
        action_url: U(ps[0].f || ps[0].t),
        // Messenger n'agrandit pas l'image d'une carte : bouton qui ouvre la photo HD (zoom avec les doigts)
        buttons: [{type: 'url', caption: '🔍 كبّري الصورة', title: '🔍 كبّري الصورة', url: U(ps[0].f || ps[0].t)}]
          .concat(ps.length > 1 ? [{type: 'url', caption: '🎨 شوفي ' + ps.length + ' ألوان', title: '🎨 شوفي ' + ps.length + ' ألوان', url: SITE + '?m=' + encodeURIComponent(m.id)}] : [])};
    };
    // carte d'UNE couleur d'un modèle
    const colorCard = (m, x, k) => {
      // titre = modèle, sous-titre TOUJOURS présent (prix) : une carte sans sous-titre faisait sauter le message
      const n = m.pieces.length;
      const sub = (Number(x.price) || 0) + ' دج' + (n > 1 ? '  (' + (k + 1) + '/' + n + ')' : '') + (m.bundle ? ' · 🎁 ' + m.bundle.n + ' بـ ' + m.bundle.p + ' دج' : '');
      return {title: cut(m.name, 80), subtitle: cut(sub, 80),
        image_url: U(x.q || x.m || x.t),
        action_url: U(x.f || x.t),
        // petit bouton 🔍 : sans bouton, Botcake n'active pas le toucher sur la photo
        buttons: [{type: 'url', caption: '🔍', title: '🔍', url: U(x.f || x.t)}]};
    };
    const messages = [];
    if(!all.length) messages.push({type: 'text', text: 'ما بقاش ' + cat + ' متوفر دروك 😔'});
    let lastPage = true;
    if(u.searchParams.get('v') === '2'){
      // TEST : vraies photos Messenger (on touche → plein écran + zoom), 9 modèles par page
      const pp = Math.max(1, Number(u.searchParams.get('p')) || 1), pages = Math.max(1, Math.ceil(all.length / 9));
      if(pp > pages) return json({version: 'v2', content: {messages: []}, messages: []});
      all.slice((pp - 1) * 9, pp * 9).forEach(m => messages.push({type: 'image', url: U(m.pieces[0].q || m.pieces[0].t)}));
      lastPage = false;
    } else if(u.searchParams.get('v') === '1'){
      // affichage vertical : une carte seule par message, modèle après modèle (pas de défilement horizontal).
      // Les plateformes acceptent ~10 messages par réponse → 9 cartes par page (?p=1, 2, 3…), 404 après la dernière.
      const pp = Math.max(1, Number(u.searchParams.get('p')) || 1), pages = Math.max(1, Math.ceil(all.length / 9));
      // page vide : réponse valide sans message (un 404 arrêtait la suite du flow dans Botcake)
      if(pp > pages) return json({version: 'v2', content: {messages: []}, messages: []});
      // une ligne par modèle : ses couleurs côte à côte (on glisse pour voir les couleurs, on descend pour les modèles)
      all.slice((pp - 1) * 9, pp * 9).forEach(m => messages.push({type: 'cards', image_aspect_ratio: 'square',
        elements: m.pieces.slice(0, 10).map((x, k) => colorCard(m, x, k))}));
      lastPage = pp === pages;
    } else {
      for(let i = 0; i < all.length; i += 10) messages.push({type: 'cards', image_aspect_ratio: 'square', elements: all.slice(i, i + 10).map(card)});
    }
    if(all.length && lastPage && !u.searchParams.get('v')) messages.push({type: 'text', text: 'عجبك موديل؟ ابعثيلنا اسمو ولا الصورة 💕'});
    // même contenu au format Messenger « natif » (style Chatfuel) : chaque plateforme lit la clé qu'elle connaît
    const fb = messages.map(m => m.type === 'cards'
      ? {attachment: {type: 'template', payload: {template_type: 'generic', image_aspect_ratio: 'square',
          elements: m.elements.map(e => ({title: e.title, subtitle: e.subtitle, image_url: e.image_url,
            default_action: {type: 'web_url', url: e.action_url},
            ...(e.buttons ? {buttons: e.buttons.map(b => ({type: 'web_url', url: b.url, title: b.caption}))} : {})}))}}}
      : m.type === 'image' ? {attachment: {type: 'image', payload: {url: m.url}}}
      : {text: m.text});
    return json({version: 'v2', content: {messages}, messages: fb});
  }
  const pages = Math.max(1, Math.ceil(all.length / per));
  // page vide → 404 : dans SendPulse la chaîne p=1 → p=2 → p=3… s'arrête d'elle-même (branche « Erreur »)
  if(page > 1 && page > pages) return json({ok: false, cat, total: all.length, page, pages, more: 0, items: []}, 404);
  const items = all.slice((page - 1) * per, page * per).map(m => {
    const ps = m.pieces, prices = ps.map(x => Number(x.price) || 0);
    const min = Math.min(...prices), max = Math.max(...prices);
    const price = (min === max ? '' : 'من ') + min + ' دج';
    const colors = ps.length > 1 ? ps.length + ' ألوان: ' + ps.map(x => x.color).join('، ') : ps[0].color;
    const offer = m.bundle ? ' · 🎁 ' + m.bundle.n + ' بـ ' + m.bundle.p + ' دج' : '';
    return {
      id: m.id,
      image: U(ps[0].q || ps[0].m || ps[0].t),
      title: cut(m.name + ' — ' + price, 80),
      description: cut('🎨 ' + colors + offer, 80),
      url: SITE + '?m=' + encodeURIComponent(m.id),
      price: min, colors: ps.length
    };
  });
  return json({ok: true, cat, total: all.length, page, pages, more: page < pages ? 1 : 0, next: page < pages ? page + 1 : page,
    text: all.length ? ('عندنا ' + all.length + ' موديل ' + cat + ' متوفر' + (pages > 1 ? ' (صفحة ' + page + ' من ' + pages + ')' : '')) : 'ما بقاش ' + cat + ' متوفر دروك 😔',
    catalog: SITE + (key ? '?c=' + encodeURIComponent(key) : ''), items});
}

/* ======================================================================
   🌐 Site WordPress (aavetements.com) ⇄ Atelier Stock
   - Le site annonce une commande : POST /woo/order {id, tok}. On ne croit PAS ce message : le relais va lire
     la commande sur le site lui-même (tok = jeton secret propre à chaque commande), donc aucun mot de passe à garder.
   - Commande active → commande « Site web — à confirmer » ici + stock retiré, en une seule transaction (jamais deux fois).
   - Commande annulée sur le site → stock remis et commande retirée, sauf si le colis est déjà chez ZR.
   - Le stock change ici → le site est prévenu tout de suite (POST /stock).
   ====================================================================== */
const WOO_API = 'https://aavetements.com/wp-json/aa/v1';
const FS_BASE = FS.replace(/^https:\/\/firestore\.googleapis\.com\/v1\//, '');
async function wooCall(path, body){
  const r = await rawFetch(WOO_API + path, {method: 'POST', headers: {'Content-Type': 'application/json', 'User-Agent': 'AtelierStock/1.0'}, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(25000)});
  let j = null; try{ j = await r.json(); }catch(e){}
  return {ok: r.ok, status: r.status, j: j || {}};
}
async function fsTx(method, body){
  const r = await fetch(`${FS}:${method}?key=${FS_KEY}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  if(!r.ok){ const e = new Error('Firestore ' + method + ' ' + r.status); e.status = r.status; throw e; }
  return r.json();
}
// une photo de travail de la transaction : documents bruts (types Firestore gardés tels quels)
async function fsTxRead(tx, paths){
  const rows = paths.length ? await fsTx('batchGet', {documents: paths.map(p => FS_BASE + '/' + p), transaction: tx}) : [];
  const out = {}; rows.forEach(x => { if(x.found) out[x.found.name.slice(FS_BASE.length + 1)] = x.found.fields || {}; });
  return out;
}
const fsNum = v => Number(fromFs(v)) || 0;
// pièces d'un produit : vitrine (ci = null) + couleurs ; k = même clé que stockLight et que le catalogue
function wooPieces(pid, f){
  const mk = (x, ci) => ({ci, f: x, k: String(fromFs(x.code) || (pid + '-' + (ci === null ? 0 : ci + 1))), qty: fsNum(x.qty)});
  const cols = (f.colors && f.colors.arrayValue && f.colors.arrayValue.values) || [];
  return [mk(f, null), ...cols.map((c, i) => c && c.mapValue ? mk(c.mapValue.fields || (c.mapValue.fields = {}), i) : null).filter(Boolean)];
}
function wooMove(piece, d){   // d < 0 : vendu ; d > 0 : remis
  const n = Math.max(0, piece.qty + d);
  piece.f.qty = {integerValue: String(Math.round(n))};
  if(n <= 0 && piece.qty > 0){ piece.f.outAt = {integerValue: String(Date.now())}; piece.f.outBy = {stringValue: 'Site web'}; }
  if(n > 0){ delete piece.f.outAt; delete piece.f.outBy; }
  piece.qty = n;
}
// les 11 nouvelles wilayas : ZR et l'app rangent encore leurs communes dans l'ancienne
const WOO_NEW_W = {59: 3, 60: 5, 61: 7, 62: 12, 63: 13, 64: 14, 65: 17, 66: 17, 67: 26, 68: 28, 69: 32};

async function wooApply(o){
  const recPath = 'wooOrders/' + o.id;
  const tx = (await fsTx('beginTransaction', {options: {readWrite: {}}})).transaction;
  let done = false;
  try{
    const lines = Array.isArray(o.lines) ? o.lines : [];
    const r0 = await fsTxRead(tx, [recPath]), rec = fromFs({mapValue: {fields: r0[recPath] || {}}});
    // n° de commande impossible à deviner (il sert de clé pour /label, /send…) ; gardé tant que la commande vit
    const id = rec.orderId || 'w' + o.id + '-' + [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join(''), ordPath = 'orders/' + id;
    const base = await fsTxRead(tx, [ordPath, 'meta/stockLight', ...(lines.some(l => l.pack) ? ['meta/packs'] : [])]);
    const order = base[ordPath] ? fromFs({mapValue: {fields: base[ordPath]}}) : null;
    const writes = [], set = (path, fields, mask) => writes.push({update: {name: FS_BASE + '/' + path, fields}, ...(mask ? {updateMask: {fieldPaths: mask}} : {})});
    const setRec = state => set(recPath, toFs({state, orderId: state === 'out' ? '' : id, at: new Date().toISOString()}).mapValue.fields);
    const docs = {}, moved = new Map();
    const load = async ids => { const need = [...new Set(ids)].filter(x => x && /^[\w-]{1,80}$/.test(x) && !(x in docs)); const got = await fsTxRead(tx, need.map(x => 'products/' + x)); need.forEach(x => { docs[x] = got['products/' + x] || null; }); };
    const move = (pid, piece, d) => { wooMove(piece, d); const m = moved.get(pid) || {main: false, col: false, q: {}}; m[piece.ci === null ? 'main' : 'col'] = true; m.q[piece.k] = piece.qty; moved.set(pid, m); };
    const flush = () => {   // produits touchés + stockLight (le site et le catalogue lisent ce document)
      const light = base['meta/stockLight']; let data = null; try{ data = JSON.parse(fromFs(light.data)); }catch(e){}
      moved.forEach((m, pid) => {
        const f = docs[pid], out = {}, mask = [];
        if(m.main) ['qty', 'outAt', 'outBy'].forEach(k => { mask.push(k); if(f[k]) out[k] = f[k]; });
        if(m.col){ mask.push('colors'); out.colors = f.colors; }
        set('products/' + pid, out, mask);
        const it = data && data.items && data.items[pid]; if(it) (it.pieces || []).forEach(x => { if(String(x.k) in m.q) x.q = m.q[String(x.k)]; });
      });
      if(moved.size && data) set('meta/stockLight', toFs({data: JSON.stringify(data), updated: Date.now()}).mapValue.fields, ['data', 'updated']);
    };
    const commit = async state => { await fsTx('commit', {writes, transaction: tx}); done = true; return {state, changed: moved.size > 0}; };

    if(!o.active){
      if(rec.state !== 'in' && rec.state !== 'zr') { setRec('out'); return await commit('out'); }
      if(order && order.zr && order.zr.parcelId){   // déjà chez ZR : on ne touche à rien, on le signale seulement
        set(ordPath, toFs({siteCancelled: true}).mapValue.fields, ['siteCancelled']); setRec('zr'); return await commit('zr');
      }
      if(order){   // absente = déjà supprimée dans l'app, qui a remis le stock elle-même
        await load((order.items || []).map(i => i.productId));
        (order.items || []).forEach(it => {
          const f = docs[it.productId]; if(!f) return;
          const ps = wooPieces(it.productId, f), ci = it.colorIndex === undefined ? null : it.colorIndex;
          const p = ps.find(x => it.code && x.k === String(it.code)) || ps.find(x => x.ci === ci);
          if(p) move(it.productId, p, Number(it.qty) || 0);
        });
        flush(); writes.push({delete: FS_BASE + '/' + ordPath});
      }
      setRec('out'); return await commit('out');
    }

    if(rec.state === 'in' || rec.state === 'zr') return {state: 'in', changed: false};
    const packs = base['meta/packs'] ? (fromFs({mapValue: {fields: base['meta/packs']}}).list || []) : [];
    const packIds = l => { const pk = packs.find(x => x && x.id === l.aa); return pk ? [...new Set((pk.items || []).map(i => i && i.productId).filter(Boolean))] : []; };
    await load(lines.flatMap(l => l.pack ? packIds(l) : [l.aa]));
    const items = [], notes = [], size = String(o.size || '').slice(0, 20), sfx = size ? ' — ' + size : '';
    if(size) notes.push('Taille : ' + size);
    if(o.note) notes.push(String(o.note).slice(0, 300));
    const add = (pid, piece, qty, price, extra) => {
      const f = docs[pid], c = piece.ci === null ? null : piece.f, name = String(fromFs(f.name) || '');
      const cost = c && c.cost && fromFs(c.cost) !== null && fromFs(c.cost) !== '' ? fsNum(c.cost) : fsNum(f.cost);
      const label = name + (piece.ci === null ? '' : '#' + (piece.ci + 1));
      if(piece.qty < qty) notes.push('⚠️ ' + label + ' : il restait ' + piece.qty + ' en stock pour ' + qty + ' commandée(s)');
      move(pid, piece, -qty);
      items.push({productId: pid, ...(piece.ci === null ? {} : {colorIndex: piece.ci}), code: piece.k, name: label + sfx, price, cost, qty, img: String(fromFs(piece.f.img) || fromFs(f.img) || ''), ...extra});
    };
    for(const l of lines){
      const qty = Math.max(1, Math.round(Number(l.qty) || 1)), total = Number(l.total) || 0;
      if(l.pack){
        const ids = packIds(l).filter(x => docs[x]);
        if(ids.length){
          const each = Math.round(total / qty / ids.length);
          ids.forEach((pid, i) => {   // couleur pas encore choisie par la cliente : celle qui a le plus de stock, à corriger à l'appel
            const p = wooPieces(pid, docs[pid]).reduce((a, b) => b.qty > a.qty ? b : a);
            add(pid, p, qty, i === ids.length - 1 ? Math.round(total / qty) - each * (ids.length - 1) : each, {pack: String(l.name || 'Pack'), packId: String(l.aa)});
          });
          notes.push('📦 ' + String(l.name || 'Pack') + ' : couleurs mises automatiquement, à demander à la cliente puis corriger avec « Modifier »');
          continue;
        }
      }else if(docs[l.aa]){
        const p = wooPieces(l.aa, docs[l.aa]).find(x => x.k === String(l.code));
        if(p){ add(l.aa, p, qty, Math.round(total / qty), {}); continue; }
      }
      notes.push('⚠️ ' + String(l.name || 'Article') + ' : introuvable dans le stock, à retirer à la main');
      items.push({productId: '', code: String(l.code || ''), name: String(l.name || 'Article') + sfx, price: Math.round(total / qty), cost: 0, qty, img: ''});
    }
    if(o.dup) notes.push('⚠️ Même numéro déjà utilisé pour une commande récente du site');
    if(o.risky) notes.push('⚠️ Ce numéro a déjà refusé des colis');
    const w = Number(o.wilaya) || 0, parent = WOO_NEW_W[w], costTotal = items.reduce((t, i) => t + i.cost * i.qty, 0), now = new Date().toISOString(), total = Math.round(Number(o.total) || 0);
    flush();
    set(ordPath, toFs({
      id, customer: {name: String(o.name || 'Cliente site').slice(0, 120), phone: String(o.phone || ''), phone2: String(o.phone2 || ''), wilaya: parent ? WILAYAS[parent - 1] : String(o.wilayaName || ''), wilayaCode: parent || w,
        commune: String(o.commune || ''), address: String(o.address || '').slice(0, 300), deliveryType: o.type === 'desk' ? 'stopdesk' : 'domicile'},
      items, total, costTotal, profit: total - costTotal, createdAt: now, createdBy: 'Site web', deferred: false, deferredDate: '',
      ...(notes.length ? {note: notes.join('\n'), noteBy: 'Site web', noteAt: now} : {}),
      source: 'site', toConfirm: true, site: {id: Number(o.id), name: '#' + o.number, total, shipping: Math.round(Number(o.shipping) || 0)}
    }).mapValue.fields);
    setRec('in');
    return await commit('in');
  }finally{ if(!done) await fsTx('rollback', {transaction: tx}).catch(() => {}); }
}
async function wooSync(id, tok){
  const r = await wooCall('/order', {id, tok});
  if(!r.ok || !r.j.order || Number(r.j.order.id) !== id) throw new Error('commande illisible (' + r.status + ')');
  let res = null;
  for(let i = 0; !res; i++){
    try{ res = await wooApply(r.j.order); }
    catch(e){ if(i >= 4 || ![409, 429, 500, 503].includes(e.status)) throw e; await new Promise(z => setTimeout(z, 300 * (i + 1) + Math.random() * 300)); }
  }
  await wooCall('/ack', {id, tok, state: res.state});
  if(res.changed) await pushTick();   // 🔔 téléphones prévenus tout de suite
  return res;
}
/* ↩️ L'app annule (ou remet) une commande du site → le site est prévenu et fait pareil (extension « A&A Annulation »).
   Le site vient lire l'état ici (/woo/state). Stock : déjà remis par l'app ; l'annulation qui revient du site ne trouve
   plus la commande et ne touche donc à rien (wooApply). */
async function wooFind(col, id){
  const r = await fetch(`${FS}:runQuery?key=${FS_KEY}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({structuredQuery: {
    from: [{collectionId: col}], where: {fieldFilter: {field: {fieldPath: 'site.id'}, op: 'EQUAL', value: {integerValue: String(id)}}}, select: {fields: [{fieldPath: 'site'}]}, limit: 1}})});
  if(!r.ok) throw new Error('Firestore query ' + r.status);
  const d = (await r.json()).find(x => x.document); return d ? d.document.name.split('/').pop() : '';
}
async function wooState(id){
  const live = await wooFind('orders', id); if(live) return {state: 'active', oid: live};
  const off = await wooFind('siteCancelled', id); return off ? {state: 'cancelled', oid: off} : {state: '', oid: ''};
}
async function wooPush(id){
  const s = await wooState(id); if(!s.state) return {ok: false, error: 'commande inconnue'};
  if(s.state === 'active'){   // remise : le registre doit la connaître AVANT que le site la réactive, sinon elle serait créée une 2e fois
    const rec = await fsGetDoc('wooOrders/' + id);
    if(rec && rec.state === 'out') await fsSetDoc('wooOrders/' + id, {...rec, state: 'in', orderId: s.oid, at: new Date().toISOString()});
  }
  const r = await rawFetch(WOO_API.replace('/aa/v1', '/aa-annulation/v1') + '/check', {method: 'POST', headers: {'Content-Type': 'application/json', 'User-Agent': 'AtelierStock/1.0'}, body: JSON.stringify({id}), signal: AbortSignal.timeout(25000)});
  const j = await r.json().catch(() => ({})), ok = r.ok && j.ok === true;
  if(ok && s.state === 'cancelled') await fetch(`${FS}/siteCancelled/${encodeURIComponent(s.oid)}?updateMask.fieldPaths=siteSync&currentDocument.exists=true&key=${FS_KEY}`, {method: 'PATCH', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({fields: {siteSync: {stringValue: 'ok'}}})});
  return {ok, status: j.status || '', error: ok ? '' : r.status === 404 ? 'extension absente' : (j.error || 'site ' + r.status)};
}
async function wooPushLate(){   // site injoignable au moment de l'annulation : réessayé toutes les 10 min, 3 jours
  const r = await fetch(`${FS}:runQuery?key=${FS_KEY}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({structuredQuery: {
    from: [{collectionId: 'siteCancelled'}], where: {fieldFilter: {field: {fieldPath: 'siteSync'}, op: 'EQUAL', value: {stringValue: 'wait'}}}, select: {fields: [{fieldPath: 'site'}, {fieldPath: 'cancelledAt'}]}, limit: 20}})});
  if(!r.ok) throw new Error('Firestore query ' + r.status);
  const l = (await r.json()).filter(x => x.document).map(x => fromFs({mapValue: {fields: x.document.fields || {}}})).filter(o => o.site && o.site.id && Date.now() - Date.parse(o.cancelledAt || 0) < 3 * 86400000).slice(0, 3);
  let n = 0; for(const o of l) if((await wooPush(Number(o.site.id)).catch(() => ({}))).ok) n++;
  return l.length + '/' + n;
}
/* 🔒 pages réservées à l'équipe : jeton de connexion Firebase (Authorization: Bearer …). Ce sont les règles Firestore
   qui décident : meta/pushLog n'est lisible que par un admin / employé / service connecté. */
async function staff(req){
  const a = req.headers.get('Authorization') || '';
  if(!/^Bearer [\w.-]{100,}$/.test(a)) return false;
  const r = await realFetch(`${FS}/meta/pushLog`, {headers: {Authorization: a}}).catch(() => null);
  return !!r && r.ok;
}
const STAFF_ONLY = ['/push/zrstat', '/push/test-nrp', '/push/summary-test', '/push/deferred-now', '/push/sponsor-now', '/push/photos-now', '/raw'];
async function wooOrder(req, ctx){
  const b = await req.json().catch(() => ({})), id = Number(b.id);
  if(!Number.isInteger(id) || id <= 0 || !/^[A-Za-z0-9]{24,64}$/.test(b.tok || '')) return json({ok: false}, 400);
  ctx.waitUntil(wooSync(id, b.tok).catch(e => console.log('woo', id, e.message)));   // si ça rate, le site réessaie toutes les 10 min
  return json({ok: true}, 202);
}

export default {
  async fetch(req, env, ctx){
    ENV = env;
    if(env.FCM_SA) FCM_SA = env.FCM_SA;
    if(req.method === 'OPTIONS') return new Response(null, {headers: CORS});
    const path = new URL(req.url).pathname.replace(/\/+$/, '') || '/';
    if(STAFF_ONLY.includes(path) && !(await staff(req))) return json({ok: false, error: 'Réservé à l\'équipe'}, 403);
    if(path === '/quota') return json(await quotaState());   // ⛔ limite Firebase du jour atteinte ?
    if(path === '/bot') return botCatalog(req);
    if(path === '/img') return liveImage(req, ctx);
    if(path === '/dl'){   // photo du catalogue en « pièce jointe » : le navigateur de Messenger la télécharge directement
      const u = new URL(req.url), src = u.searchParams.get('src') || '', name = (u.searchParams.get('name') || 'photo').slice(0, 80);
      if(!/^img\/[\w.-]+\.(jpg|jpeg|png|webp)$/i.test(src)) return new Response('bad', {status: 400});
      const r = await fetch(SITE + src, {cf: {cacheTtl: 86400, cacheEverything: true}});
      if(!r.ok) return new Response('not found', {status: 404});
      const ext = src.split('.').pop().toLowerCase(), file = name.replace(/[\\/:*?"<>|]+/g, '_') + '.' + ext;
      return new Response(r.body, {headers: {'Content-Type': ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg',
        'Content-Disposition': "attachment; filename=\"photo." + ext + "\"; filename*=UTF-8''" + encodeURIComponent(file),
        'Cache-Control': 'public, max-age=86400', 'Access-Control-Allow-Origin': '*'}});
    }
    if(path === '/push/now'){   // l'app ouverte a vu une rupture / commande : on prévient les autres téléphones tout de suite
      // jamais ignoré : deux passages en même temps ne doublent pas (id fixe + le téléphone ne montre qu'une fois)
      pushNowAt = Date.now(); ctx.waitUntil(pushTick().catch(() => {}));
      return json({ok: true});
    }
    if(path === '/auth/people'){   // écran de connexion : noms des employés (sans code)
      let all; try{ all = await authUsers(); }catch(e){ return authDown(e); }
      return json({ok: true, people: all.filter(u => u.role === 'worker').map(u => ({id: u.id, name: u.name})), hasAdmin: all.some(u => u.role === 'admin')});
    }
    if(path === '/auth/login' && req.method === 'POST'){ try{ return await authLogin(req); }catch(e){ return authDown(e); } }
    if(path === '/auth/github' && req.method === 'POST'){ return authGithub(req); }
    if(path === '/woo/order' && req.method === 'POST') return wooOrder(req, ctx);
    if((path === '/woo/state' || path === '/woo/push') && req.method === 'POST'){
      const id = Number((await req.json().catch(() => ({}))).id);
      if(!Number.isSafeInteger(id) || id <= 0) return json({ok: false}, 400);
      try{ return json(path === '/woo/state' ? {ok: true, state: (await wooState(id)).state} : await wooPush(id)); }
      catch(e){ return json({ok: false, error: 'réessayez'}, 502); }
    }
    if(path === '/tg/status') return json(await tgStatus(env));
    if(path === '/tg/webhook'){ try{ return await tgWebhook(req, env, ctx); }catch(e){ return json({ok: false}, 500); } }
    if(path === '/tg/rupture' && req.method === 'POST'){ try{ return await tgRupture(req, env); }catch(e){ return json({ok: false}, 502); } }
    if(path === '/tg/file' && req.method === 'POST'){ try{ return await tgFile(req, env); }catch(e){ return json({ok: false, error: 'photo indisponible'}, 502); } }
    if(path === '/meta/webhook') return metaWebhook(req, env, ctx);
    if(path === '/meta/status') return json(await metaStatus(env));
    if(path === '/push/test-nrp'){   // 🔍 essai : même chemin qu'une vraie alerte « Ne répond pas » (pushNotify → tous les téléphones)
      await pushNotify([{id: 'test-nrp-' + Date.now(), kind: 'nrp', title: '📵 Ne répond pas 2 (essai)', body: 'Essai de notification — app fermée'}]);
      return json({last: fcmLast});
    }
    if(path === '/push/zrstat'){   // 🔍 colis suivis par le relais (statuts) — lecture seule
      const l = await activeOrders(false), h = {};
      l.forEach(o => { const z = o.zr || {}; const k = (z.status || '-') + ' / ' + (z.stage || '-') + (z.parcelId ? '' : ' (pas envoyé)'); h[k] = (h[k] || 0) + 1; });
      const ago = l.filter(o => (o.zr || {}).parcelId && !['delivered', 'returned', 'cancelled'].includes((o.zr || {}).stage)).map(o => Math.round((Date.now() - ((o.zr || {}).lastCheck || 0)) / 60000)).sort((a, b) => b - a);
      const det = l.filter(o => (o.zr || {}).situation).map(o => ({c: ((o.customer || {}).name || '').slice(0, 12), sit: o.zr.situation, at: o.zr.situationAt, check: new Date(o.zr.lastCheck || 0).toISOString(), nrp: o.zr.nrp}));
      return json({total: l.length, h, enRouteMinutesDepuisVerif: ago.slice(0, 40), det});
    }
    if(path === '/push/diag'){   // 🔍 pourquoi les notifications n'arrivent pas app fermée ?
      const u = new URL(req.url), tok = u.searchParams.get('fcm') || '';
      const out = {fcmKey: !!FCM_SA, auth: '', subs: 0, thisPhone: null, last: null, cron: null};
      if(FCM_SA){ try{ await fcmAccess(); out.auth = 'ok'; }catch(e){ out.auth = String(e && e.message || e).slice(0, 200); } }
      try{ const all = await pushSubs(); out.subs = all.filter(x => x.fcm).length;
        if(tok){ out.thisPhone = all.some(x => x.fcm === tok); } }catch(e){}
      try{ out.last = await fsGetDoc('meta/pushDiag'); }catch(e){}
      try{ const st = await fsGetDoc('meta/pushState'); out.cron = st && st.at || null; }catch(e){}
      try{ const p = await fsGetDoc('meta/photoDaily'); out.photos = p && {last: p.last || '', at: p.at || ''}; }catch(e){}
      // sans connexion : seulement l'état technique, jamais de nom, de téléphone ni de texte de notification
      if(!(await staff(req))) return new Response(JSON.stringify(out), {headers: {...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store'}});
      try{ const h = await fsGetDoc('meta/pushLog'); out.sends = JSON.parse((h && h.list) || '[]'); }catch(e){}
      try{ const r = await fetch(`${FS}/cronLog?pageSize=60&key=${FS_KEY}`); const j = await r.json();
        out.runs = (j.documents || []).map(d => { try{ return JSON.parse(d.fields.log.stringValue); }catch(e){ return null; } }).filter(Boolean)
          .sort((a, b) => a.at < b.at ? 1 : -1).filter(x => u.searchParams.get('all') || Object.values(x.steps).some(v => !v.ok || (v.r && !/pas l.heure|déjà/.test(v.r) && v.r !== '""'))).slice(0, 25);
        out.lastRun = ((j.documents || []).map(d => { try{ return JSON.parse(d.fields.log.stringValue); }catch(e){ return null; } }).filter(Boolean).sort((a, b) => a.at < b.at ? 1 : -1)[0]) || null;
      }catch(e){ out.runs = String(e); }
      return new Response(JSON.stringify(out), {headers: {...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store'}});
    }
    if(path === '/push/summary-test'){ return json(await dailySummary(true)); }   // aperçu du résumé (envoie aux admins)
    if(path === '/push/deferred-now'){ return json(await deferredPush(true)); }
    if(path === '/push/sponsor-now'){ return json(await sponsorPush(true)); }   // 📣 essai immédiat
    if(path === '/push/photos-now'){ return json(await dailyPhotosPush(true)); }   // 📸 essai immédiat (ouvrir le lien)
    if(path === '/push/key'){ const k = await getPushKeys(); return json({key: k.pub}); }
    if(path === '/push/recent'){
      const q = (await fsGetDoc('meta/pushQueue')) || {};
      let list = []; try{ list = JSON.parse(q.items || '[]'); }catch(e){}
      // texte complet seulement pour un navigateur abonné (son adresse d'abonnement est secrète) ; sinon titre sans détails
      const b = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
      const known = typeof b.endpoint === 'string' && /^https:\/\//.test(b.endpoint) && !!(await fsGetDoc('pushSubs/' + b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(b.endpoint))).slice(0, 32)).catch(() => null));
      if(!known) list = list.map(x => ({id: x.id, at: x.at, kind: x.kind, title: x.kind === 'rupture' ? x.title : 'Atelier Stock', body: 'Nouvelle activité : ouvrez l\'app'}));
      return new Response(JSON.stringify({items: list.filter(x => Date.now() - Date.parse(x.at) < 30 * 60 * 1000)}), {headers: {...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store'}});
    }
    if(path === '/push/sub' && req.method === 'POST'){
      const b = await req.json().catch(() => ({}));
      if(b.fcm && typeof b.fcm === 'string' && b.fcm.length > 20 && b.fcm.length < 4096){   // 📱 APK Android
        const id = 'f' + b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(b.fcm))).slice(0, 31);
        const chan = SITE_CHANS.includes(b.chan) ? b.chan : '';
        await fsSetDoc('pushSubs/' + id, {fcm: b.fcm, user: String(b.user || ''), chan, at: new Date().toISOString()});
        // 10 s de retard : le temps de fermer l'app (Android ne charge la bannière que si l'app est fermée)
        if(chan && b.siteTest) ctx.waitUntil(new Promise(z => setTimeout(z, 10000)).then(() => fcmSend([{id, fcm: b.fcm, chan}], [siteItem('ex-' + Date.now(), '', 'Exemple : voilà à quoi ressemblera une commande du site.')])));
        if(b.test) ctx.waitUntil(pushNotify([{title: '✅ Notifications activées', body: 'Vous recevrez les ruptures, nouvelles commandes et « Ne répond pas » même app fermée.', kind: 'test'}], [{id, fcm: b.fcm}]));
        return json({ok: true, fcm: !!FCM_SA});
      }
      if(!b.endpoint || !/^https:\/\//.test(b.endpoint)) return json({ok: false}, 400);
      const id = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(b.endpoint))).slice(0, 32);
      await fsSetDoc('pushSubs/' + id, {endpoint: b.endpoint, user: String(b.user || ''), at: new Date().toISOString()});
      if(b.test) ctx.waitUntil(pushNotify([{title: '✅ Notifications activées', body: 'Vous recevrez les ruptures, nouvelles commandes et « Ne répond pas » même app fermée.', kind: 'test'}], [{id, endpoint: b.endpoint}]));
      return json({ok: true});
    }
    if(path === '/' ){
      const t = await tenantOf(env);
      // liste complète des wilayas / communes livrées par ZR (pour compléter les listes de l'app)
      if(new URL(req.url).searchParams.get('territories') && t){
        const all = [];
        for(let page = 1; page <= 10; page++){
          const b = await zr(env, '/territories/search', {method: 'POST', body: JSON.stringify({pageSize: 1000, pageNumber: page})});
          const items = (b && b.items) || [];
          all.push(...items);
          if(items.length < 1000 || page >= ((b && b.totalPages) || 1)) break;
        }
        const wil = all.filter(x => x.level === 'wilaya');
        const byId = {}; wil.forEach(w => byId[w.id] = w);
        const communes = {};
        all.filter(x => x.level === 'commune' && byId[x.parentId]).forEach(c => {
          const code = String(Number(byId[c.parentId].code));
          (communes[code] = communes[code] || []).push(c.name);
        });
        return json({ok: true, total: all.length, wilayas: wil.map(w => ({code: Number(w.code), name: w.name})).sort((a, b) => a.code - b.code), communes});
      }
      const hq = new URL(req.url).searchParams.get('hubs');
      if(hq && t){
        const all = await hubs(env);
        const q = norm(hq);
        return json({ok: true, total: all.length, hubs: all.filter(h => !q || norm(JSON.stringify([h.name, h.address])).includes(q))
          .slice(0, 30).map(h => ({name: h.name, pickup: h.isPickupPoint, city: h.address && h.address.cityTerritoryId, district: h.address && h.address.districtTerritoryId}))});
      }
      if(new URL(req.url).searchParams.get('test') && t){
        try{ const x = await territories(env, 'alger'); return json({ok: true, test: 'connexion ZR OK', territoires: x.length, auth: authMode}); }
        catch(e){ return json({ok: false, test: 'échec', error: e.message, auth: authMode}); }
      }
      return json({ok: true, service: 'atelier-zr', version: 11, configured: !!env.ZR_API_KEY, tenant: t ? 'ok' : 'manquant',
        boutique: tenantName || undefined, info: t ? undefined : (tenantDiag || undefined)});
    }
    // GET /pdf?u=… : renvoie le PDF de ZR avec CORS → l'app peut l'afficher et l'imprimer elle-même
    if(path === '/pdf'){
      let u; try{ u = new URL(new URL(req.url).searchParams.get('u') || ''); }catch(e){}
      if(!u || u.protocol !== 'https:') return json({ok: false, error: 'lien invalide'}, 400);
      const r = await fetch(u.toString());
      const buf = await r.arrayBuffer();
      const head = new TextDecoder().decode(new Uint8Array(buf.slice(0, 5)));
      if(!r.ok || head !== '%PDF-') return json({ok: false, error: 'PDF introuvable (' + r.status + ')'}, 502);
      return new Response(buf, {headers: {...CORS, 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store'}});
    }
    if(req.method !== 'POST') return json({error: 'POST attendu'}, 405);
    if(!env.ZR_API_KEY) return json({ok: false, error: 'Secret ZR_API_KEY manquant dans Cloudflare'}, 500);
    if(!(await tenantOf(env))) return json({ok: false, error: 'Tenant ID introuvable : ajoutez le secret ZR_TENANT'}, 500);
    let body = {}; try{ body = await req.json(); }catch(e){}
    const id = String(body.id || '').trim();
    try{
      if(path === '/parse'){   // 🤖 lecture d'un message client (IA Cloudflare)
        const text = String(body.text || '').slice(0, 2000);
        if(!text.trim()) return json({ok: false, error: 'texte vide'}, 400);
        if(!env.AI) return json({ok: false, error: 'IA non activée'}, 501);
        const hintW = String(body.wilaya || '').slice(0, 60);
        const hintC = Array.isArray(body.communes) ? body.communes.slice(0, 160).map(x => String(x).slice(0, 60)).join(' | ') : '';
        const {out, err} = await aiRead(env, text, hintW, hintC);
        return out ? json({ok: true, data: out}) : json({ok: false, error: err || 'réponse IA illisible'}, 502);
      }
      if(path === '/ocr'){   // 📸 capture d'écran d'une conversation → texte des messages de la cliente
        if(!env.AI) return json({ok: false, error: 'IA non activée'}, 501);
        const img = String(body.image || '');
        if(!/^data:image\/(jpeg|png|webp);base64,/.test(img) || img.length > 4_000_000) return json({ok: false, error: 'image invalide'}, 400);
        const {text, model, err} = await aiOcr(env, img);
        if(text) return json({ok: true, text, model});
        return json({ok: false, error: err || 'texte introuvable sur la capture'}, 502);
      }
      if(path === '/ready'){   // 📅 date « Prêt à expédier » des colis d'avant (statistiques par jour), 12 par appel
        const ids = Array.isArray(body.ids) ? body.ids.map(String).slice(0, 12) : [], out = {};
        const base = FS.replace(/^https:\/\/firestore\.googleapis\.com\/v1\//, '');
        const r = ids.length ? await fetch(`${FS}:batchGet?key=${FS_KEY}`, {method: 'POST', headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({documents: ids.map(x => base + '/orders/' + encodeURIComponent(x)), mask: {fieldPaths: ['zr']}})}) : null;
        if(r && !r.ok) throw new Error('Firestore batchGet ' + r.status);
        const docs = r ? (await r.json()).filter(x => x.found) : [];
        await Promise.all([0, 1, 2, 3].map(async k => { for(let i = k; i < docs.length; i += 4){
          const oid = docs[i].found.name.split('/').pop(), z = fromFs({mapValue: {fields: docs[i].found.fields || {}}}).zr || {};
          if(!z.parcelId) continue;
          if(z.readyAt && z.readyFor === z.parcelId){ out[oid] = {readyAt: z.readyAt, readyFor: z.parcelId}; continue; }
          let at = '', est = false;
          try{ at = readyOf(await zr(env, '/parcels/' + z.parcelId + '/state-history')); }
          catch(e){ if(!(e && (e.status === 404 || e.status === 410))) continue; }          // ZR occupé : on réessaiera
          if(!at){ if(z.stage === 'created' || z.stage === 'cancelled' || !z.stage) continue; at = z.sentAt || ''; est = true; }   // ZR n'a plus l'historique
          if(!at) continue;
          // seuls ces champs sont écrits : le suivi en cours n'est jamais écrasé
          const w = await fetch(`${FS}/orders/${encodeURIComponent(oid)}?updateMask.fieldPaths=zr.readyAt&updateMask.fieldPaths=zr.readyFor&updateMask.fieldPaths=zr.readyEst&currentDocument.exists=true&key=${FS_KEY}`, {method: 'PATCH', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({fields: {zr: toFs({readyAt: at, readyFor: z.parcelId, readyEst: est})}})});
          if(w.ok) out[oid] = {readyAt: at, readyFor: z.parcelId, readyEst: est};
        } }));
        return json({ok: true, ready: out});
      }
      if(path === '/hubs'){   // bureaux Stop Desk de ZR pour une wilaya (liste officielle, pour le formulaire)
        const code = Number(body.wilayaCode);
        if(!(code >= 1 && code <= 58)) return json({ok: false, error: 'wilaya invalide'}, 400);
        const city = await resolveCity(env, code, WILAYAS[code - 1]);
        const list = (await hubs(env)).filter(h => h.isPickupPoint !== false && h.address && h.address.cityTerritoryId === city.id);
        return json({ok: true, hubs: list.map(h => ({id: h.id, name: h.name})).sort((x, y) => x.name.localeCompare(y.name))});
      }
      if(path === '/test'){
        const t = await territories(env, 'alger');
        return json({ok: true, message: 'Connexion ZR Express OK', sample: t.length});
      }
      if(path === '/labels'){
        const ids = Array.isArray(body.ids) ? body.ids.map(String).slice(0, 250) : [];
        if(!ids.length) return json({ok: false, error: 'Aucune commande'}, 400);
        const format = body.format === 'a4' ? 'a4' : 'a6';
        const list = [];
        for(let k = 0; k < ids.length; k += 10){                      // lecture par paquets de 10
          const part = await Promise.all(ids.slice(k, k + 10).map(x => getOrder(x).catch(() => null)));
          list.push(...part);
        }
        const trackings = list.map(o => o && o.zr && o.zr.tracking).filter(Boolean);   // même ordre que l'app
        if(!trackings.length) return json({ok: false, error: 'Aucune de ces commandes n\'a encore de numéro ZR'}, 400);
        // A6 : une étiquette par colis, remises dans NOTRE ordre (ZR peut réordonner le PDF groupé)
        if(format === 'a6'){
          try{
            const bi = await zr(env, '/parcels/labels/individual/pdf', {method: 'POST', body: JSON.stringify({trackingNumbers: trackings, format: 'a6'})});
            const files = (bi && bi.parcelLabelFiles) || [];
            const tnOf = f => String(f.trackingNumber || f.tracking || f.parcelTrackingNumber || (f.parcel && f.parcel.trackingNumber) || '');
            let urls;
            if(files.length && files.every(f => tnOf(f))){
              const by = {}; files.forEach(f => { by[tnOf(f)] = f.fileUrl; });
              urls = trackings.map(t => by[t]).filter(Boolean);
            }else urls = files.map(f => f.fileUrl).filter(Boolean);   // même ordre que la demande
            if(urls.length) return json({ok: true, urls, url: urls[0], count: urls.length, failed: (bi && bi.failedTrackingNumbers) || []});
          }catch(e){ /* repli : PDF groupé */ }
        }
        const b = await zr(env, '/parcels/labels/multiple/pdf', {method: 'POST', body: JSON.stringify({trackingNumbers: trackings, format})});
        if(!b || !b.fileUrl) return json({ok: false, error: 'ZR n\'a pas généré le PDF'}, 502);
        return json({ok: true, url: b.fileUrl, count: trackings.length, failed: b.failedTrackingNumbers || []});
      }
      if(path === '/find') return await findParcels(env, body);
      if(!id) return json({ok: false, error: 'id manquant'}, 400);
      if(path === '/send') return json(await sendOrder(env, id, !!body.force));
      if(path === '/track'){
        const o = await getOrder(id);
        if(!o) return json({ok: false, error: 'Commande introuvable'}, 404);
        const nz = await trackOrder(env, o);
        // 🔔 « Ne répond pas / Annulée » trouvé en actualisant depuis l'app : prévenir tout de suite les autres téléphones
        if(pushNrp.length){ const it = pushNrp; pushNrp = []; ctx.waitUntil(pushNotify(it).catch(() => {})); }
        return json({ok: true, zr: nz});
      }
      if(path === '/history'){   // historique du colis (états + situations), du plus récent au plus ancien
        const o = await getOrder(id);
        const pid = o && o.zr && o.zr.parcelId;
        if(!pid) return json({ok: false, error: 'Pas encore de colis ZR'}, 400);
        const h = await zr(env, '/parcels/' + pid + '/state-history');
        const ev = [];
        (Array.isArray(h) ? h : (h && (h.items || h.data)) || []).forEach(e => {
          const st = e.newState || {};
          const loc = e.location || {};
          const note = typeof e.comment === 'string' && e.comment && !/^confirmed_in|^scann/i.test(e.comment) ? e.comment : '';
          ev.push({at: e.createdAt, kind: 'state', label: st.description || st.name || '', color: st.color ? '#' + st.color : '', hub: loc.hubName || '', note});
          (e.situations || []).forEach(x => {
            const md = x.metadata || {};
            ev.push({at: x.createdAt || e.createdAt, kind: 'sit', label: x.situationDescription || x.situationName || '', slug: x.situationSlug || '',
              date: md.scheduledDate ? toIsoDay(String(md.scheduledDate)) : '', note: String(md.comment || md.reason || (typeof x.comment === 'string' ? x.comment : '') || '').replace(/\.$/, '')});
          });
        });
        ev.sort((a, b) => String(b.at).localeCompare(String(a.at)));
        return json({ok: true, events: ev});
      }
      if(path === '/raw'){   // diagnostic : colis brut renvoyé par ZR
        const o = await getOrder(id);
        const pid = o && o.zr && o.zr.parcelId;
        if(!pid) return json({ok: false, error: 'pas de colis'}, 400);
        const out = {parcel: await zr(env, '/parcels/' + pid)};
        const probes = Array.isArray(body.probe) ? body.probe.slice(0, 40) : [];
        for(const pr of probes){
          const u = String(pr).replace(/^POST /, '').replace('{id}', pid).replace('{tn}', encodeURIComponent((o.zr && o.zr.tracking) || ''));
          try{ const r = await zr(env, u, pr.startsWith('POST ') ? {method: 'POST', body: JSON.stringify({parcelId: pid, pageNumber: 1, pageSize: 50})} : {}); out[pr] = JSON.stringify(r).slice(0, 30000); }
          catch(e){ out[pr] = 'ERR ' + String(e && e.message || e).slice(0, 100); }
        }
        return json(out);
      }
      if(path === '/label'){
        const o = await getOrder(id);
        const t = o && o.zr && o.zr.tracking;
        if(!t) return json({ok: false, error: 'Pas encore de numéro de suivi'}, 400);
        const b = await zr(env, '/parcels/labels/individual/pdf', {method: 'POST', body: JSON.stringify({trackingNumbers: [t], format: 'a6'})});
        const url = b && b.parcelLabelFiles && b.parcelLabelFiles[0] && b.parcelLabelFiles[0].fileUrl;
        return url ? json({ok: true, url}) : json({ok: false, error: 'Étiquette indisponible'}, 502);
      }
      if(path === '/update'){
        // commande modifiée dans l'app → le colis ZR est remplacé (tant que ZR ne l'a pas encore pris en charge)
        const o = await getOrder(id);
        if(!o) return json({ok: false, error: 'Commande introuvable'}, 404);
        const z = o.zr || {};
        if(!z.parcelId) return json(await sendOrder(env, id, true));
        const live = await zr(env, '/parcels/' + z.parcelId).catch(() => null);
        const st = (live && stageOf(live.state)) || z.stage || 'created';
        if(st !== 'created'){
          const lbl = (live && live.state && (live.state.description || live.state.name)) || st;
          return json({ok: false, locked: true, error: `Colis déjà pris en charge par ZR (${lbl}) : modification impossible depuis l'app, contactez ZR.`});
        }
        const delOld = async () => { try{ if(z.tracking) await zr(env, '/parcels/bulk/by-tracking-number', {method: 'DELETE', body: JSON.stringify({trackingNumbers: [z.tracking]})}); }catch(e){ if(!/not found/i.test(e.message)) throw e; } };
        let np = null;
        try{ np = await createParcel(env, o); await delOld(); }
        catch(e){
          if(e.permanent && !/exist|duplic|externalid|already/i.test(e.message || '')) return json({ok: false, error: e.message || String(e)});
          await delOld();
          try{ np = await createParcel(env, o); }
          catch(e2){
            const nz = {...z, parcelId: '', tracking: '', status: 'queued', active: true, stage: '', error: e2.message || String(e2), previousTracking: z.tracking || '', updatedAt: new Date().toISOString()};
            await saveZr(id, nz);
            return json({ok: false, zr: nz, error: 'Ancien colis annulé, nouveau colis pas encore créé (nouvel essai automatique) : ' + (e2.message || e2)});
          }
        }
        const now = new Date().toISOString();
        const nz = {...z, status: 'sent', active: true, parcelId: np.parcelId, tracking: np.tracking,
          state: (np.state && (np.state.description || np.state.name)) || 'Commande reçue', stage: stageOf(np.state) || 'created', situation: '',
          error: '', previousTracking: z.tracking || '', updatedAt: now, lastCheck: Date.now(), editedAt: now};
        await saveZr(id, nz);
        return json({ok: true, replaced: true, zr: nz});
      }
      if(path === '/cancel'){
        const o = await getOrder(id);
        const t = o && o.zr && o.zr.tracking;
        if(!t) return json({ok: true, cancelled: false});
        try{
          await zr(env, '/parcels/bulk/by-tracking-number', {method: 'DELETE', body: JSON.stringify({trackingNumbers: [t]})});
        }catch(e){ if(!/not found/i.test(e.message)) throw e; }
        return json({ok: true, cancelled: true});
      }
      return json({error: 'Route inconnue'}, 404);
    }catch(e){
      return json({ok: false, error: e.message || String(e)}, 502);
    }
  },
  async scheduled(event, env, ctx){
    ENV = env;
    if(env.FCM_SA) FCM_SA = env.FCM_SA;
    // chaque minute : notifications push ; toutes les 10 minutes : suivi ZR (comme avant)
    const st = new Date(event.scheduledTime || Date.now());
    const zrTurn = st.getUTCMinutes() % 10 === 0;
    const summary = (st.getUTCHours() === 22 && st.getUTCMinutes() >= 59) || (st.getUTCHours() === 23 && st.getUTCMinutes() <= 4);   // 23:59, réessai jusqu'à 00:04
    subreq = 0;
    // 🔍 journal de chaque passage (cronLog/mMM, 60 dernières minutes) : visible dans /push/diag
    const log = {at: new Date().toISOString(), steps: {}};
    const step = async (name, fn) => {
      const a = subreq, t0 = Date.now();
      try{ const r = await fn(); log.steps[name] = {ok: 1, n: subreq - a, ms: Date.now() - t0, r: r === undefined ? '' : JSON.stringify(r).slice(0, 300)}; }
      catch(e){ log.steps[name] = {ok: 0, n: subreq - a, ms: Date.now() - t0, err: String(e && e.message || e).slice(0, 300)}; }
    };
    ctx.waitUntil((async () => {
      // 📸 « Photos du jour » EN PREMIER (avant, le suivi ZR de 6:00 épuisait la limite et elle ne partait jamais)
      await step('photos', () => dailyPhotosPush());
      await step('sponsor', () => sponsorPush());
      await step('deferred', () => deferredPush());
      // suivi ZR chaque minute, par petits lots, sans dépasser la limite (le reste du budget sert aux notifications)
      if(env.ZR_API_KEY) await step('zr', async () => { const t = await tenantOf(env); if(!t) return 'pas de tenant ' + tenantDiag; cronStat = {}; await cron(env, zrTurn, summary ? 12 : Math.max(subreq + 10, 26)); return {nrp: pushNrp.length, ...cronStat}; });
      await step('push', async () => { const n = pushNrp.length; await pushTick(); return {nrp: n, fcm: fcmLast}; });
      if(zrTurn) await step('telegram', () => scanCall(env, '/wake'));   // commandes restées en attente : préparées sans ouvrir l'app
      if(st.getUTCMinutes() === 10) await step('comptes', async () => (await authUsers()).length);   // copie de secours des comptes, une fois par heure
      if(zrTurn) await step('annulations', () => wooPushLate());
      if(zrTurn) await step('site', async () => (await wooCall('/stock')).status);   // réveille aussi les tâches du site (pas besoin de visiteurs)
      // 23:59 en Algérie = 22:59 UTC
      if(summary) await step('summary', () => dailySummary(false));
      if(FB_ALB.on) await step('albums', () => fbAlbums(env));   // en dernier : ne gêne jamais ZR ni les notifications
      log.subreq = subreq;
      try{ await realFetch(`${FS}/cronLog/m${String(st.getUTCMinutes()).padStart(2, '0')}?key=${FS_KEY}`, {method: 'PATCH',
        headers: {'Content-Type': 'application/json', ...(saToks['https://www.googleapis.com/auth/datastore'] ? {Authorization: 'Bearer ' + saToks['https://www.googleapis.com/auth/datastore'].token} : {})},
        body: JSON.stringify({fields: {log: {stringValue: JSON.stringify(log)}}})}); }catch(e){}
    })());
  }
};

// ======================================================================
// Fin du code. Les lignes ci-dessous servent seulement de marge :
// si le copier-coller sur téléphone coupe la fin, il ne coupe que ces lignes.
// ----------------------------------------------------------------------
// ----------------------------------------------------------------------
// ----------------------------------------------------------------------
// ----------------------------------------------------------------------
// ----------------------------------------------------------------------
// ----------------------------------------------------------------------
// ----------------------------------------------------------------------
// ----------------------------------------------------------------------
// ======================================================================
