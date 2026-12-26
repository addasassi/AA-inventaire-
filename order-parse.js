/* =====================================================================
   🧠 Analyse du message de la cliente (nom, téléphone, wilaya, commune…)
   1) Analyse locale renforcée : arabe / français / darija, surnoms (دزاير,
      بقاية…), numéros de wilaya, fautes de frappe, commune seule → wilaya.
   2) Si un doute reste (wilaya ou commune introuvable) : l'IA Cloudflare
      (relais ZR, route /parse) lit le message, puis on recale sur les listes
      officielles.
   3) Les champs remplis automatiquement sont surlignés : à vérifier.
   Dépend de : wilayasList, wilayaArList, communesByWilaya, communeArByCode,
   ZR_OFFICES, officesForWilaya, applyImportedOrder, toast (index.html)
   ===================================================================== */
(function(){
  const N = s => String(s || '')
    .replace(/[​-‏‪-‮﻿]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ئ/g, 'ي').replace(/ؤ/g, 'و')
    .replace(/[ً-ٰٟـ]/g, '')
    .toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/['’`\-_.,;:!?()«»"/\\|]+/g, ' ')
    .replace(/\s+/g, ' ').trim();
  const stripAl = w => w.replace(/^(ال|el |al |l )/, '');
  function lev(a, b){
    const m = a.length, n = b.length; if(!m) return n; if(!n) return m;
    let prev = Array.from({length: n + 1}, (_, j) => j);
    for(let i = 1; i <= m; i++){
      const cur = [i];
      for(let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[n];
  }

  // surnoms courants (en plus des noms officiels FR / AR)
  const ALIAS = {
    16: ['دزاير', 'الدزاير', 'العاصمه', 'الجزاير العاصمه', 'alger centre', 'algiers', 'dzair', 'dz', 'alger'],
    6: ['بقايه', 'بجايه', 'bgayet', 'bougie', 'bejaia', 'vgayet'],
    15: ['تيزي', 'تيزي وزو', 'tizi'],
    31: ['وهران', 'wahran', 'oran'],
    25: ['قسنطينه', 'ksentina', 'constantine', 'qsentina'],
    22: ['بلعباس', 'سيدي بلعباس', 'sba', 'sidi bel abbes', 'bel abbes'],
    34: ['برج', 'برج بوعريريج', 'bba', 'bordj'],
    27: ['مستغانم', 'mosta', 'mostaganem'],
    9: ['البليده', 'blida'], 35: ['بومرداس', 'boumerdes'], 39: ['الوادي', 'وادي سوف', 'el oued', 'oued souf'],
    23: ['عنابه', 'annaba'], 19: ['سطيف', 'setif', 'stif'], 13: ['تلمسان', 'tlemcen'], 26: ['المديه', 'medea'],
    44: ['عين الدفلي', 'ain defla'], 2: ['الشلف', 'chlef'], 42: ['تيبازه', 'tipaza', 'tipasa'], 48: ['غليزان', 'relizane'],
    14: ['تيارت', 'tiaret'], 29: ['معسكر', 'mascara'], 10: ['البويره', 'bouira'], 18: ['جيجل', 'jijel'], 21: ['سكيكده', 'skikda'],
    24: ['قالمه', 'guelma'], 43: ['ميله', 'mila'], 36: ['الطارف', 'el tarf'], 3: ['الاغواط', 'laghouat'], 30: ['ورقله', 'ouargla'],
    8: ['بشار', 'bechar'], 1: ['ادرار', 'adrar'], 11: ['تمنراست', 'tamanrasset'], 47: ['غردايه', 'ghardaia'], 17: ['الجلفه', 'djelfa'],
    28: ['المسيله', 'msila', 'm sila'], 4: ['ام البواقي', 'oum el bouaghi'], 40: ['خنشله', 'khenchela'], 41: ['سوق اهراس', 'souk ahras'],
    12: ['تبسه', 'tebessa'], 7: ['بسكره', 'biskra'], 5: ['باتنه', 'batna'], 20: ['سعيده', 'saida'], 45: ['النعامه', 'naama'],
    32: ['البيض', 'el bayadh'], 38: ['تيسمسيلت', 'tissemsilt'], 46: ['عين تموشنت', 'ain temouchent', 'temouchent'], 33: ['اليزي', 'illizi'],
    37: ['تندوف', 'tindouf']
  };

  /* ---------- 🧠 ce que l'app a appris des corrections (partagé avec toute l'équipe : meta/parseLearn) ---------- */
  let LEARN = {aliases: [], nameStop: []};
  try{ const c = JSON.parse(localStorage.getItem('parseLearn') || 'null'); if(c) LEARN = c; }catch(e){}
  function listenLearn(){
    try{
      if(typeof db === 'undefined' || !db) return;
      db.collection('meta').doc('parseLearn').onSnapshot(d => {
        const v = d.exists ? d.data() : {};
        LEARN = {aliases: Array.isArray(v.aliases) ? v.aliases : [], nameStop: Array.isArray(v.nameStop) ? v.nameStop : []};
        try{ localStorage.setItem('parseLearn', JSON.stringify(LEARN)); }catch(e){}
        IDX = null;   // index reconstruit avec les nouveaux alias
      }, () => {});
    }catch(e){}
  }
  async function learnPush(field, val){
    try{
      if(typeof db === 'undefined' || !db || typeof firebase === 'undefined') return;
      await db.collection('meta').doc('parseLearn').set({[field]: firebase.firestore.FieldValue.arrayUnion(val)}, {merge: true});
    }catch(e){}
  }

  /* ---------- index des lieux ---------- */
  let IDX = null;
  function buildIndex(){
    const W = (typeof wilayasList !== 'undefined' && wilayasList) || [];
    if(!W.length) return null;
    const wil = [];   // {code, name, keys:[norm]}
    W.forEach(w => {
      const keys = new Set([N(w.name)]);
      const ar = ((typeof wilayaArList !== 'undefined' && wilayaArList) || []).find(x => Number(x.code) === Number(w.code));
      if(ar && ar.ar) keys.add(N(ar.ar));
      (ALIAS[w.code] || []).forEach(a => keys.add(N(a)));
      wil.push({code: Number(w.code), name: w.name, keys: [...keys].filter(Boolean)});
    });
    const com = [];   // {code, fr, keys}
    const byCode = (typeof communesByWilaya !== 'undefined' && communesByWilaya) || {};
    const arByCode = (typeof communeArByCode !== 'undefined' && communeArByCode) || {};
    Object.keys(byCode).forEach(code => {
      (byCode[code] || []).forEach(fr => {
        const keys = new Set([N(fr)]);
        (arByCode[code] || []).filter(x => x.fr === fr && x.ar).forEach(x => keys.add(N(x.ar)));
        com.push({code: Number(code), fr, keys: [...keys].filter(k => k.length >= 3)});
      });
    });
    // alias appris (« لعلمة » → El Eulma…)
    (LEARN.aliases || []).forEach(a => {
      const c = com.find(x => x.code === Number(a.code) && x.fr === a.fr);
      if(c && a.k && a.k.length >= 3 && !c.keys.includes(a.k)) c.keys.push(a.k);
    });
    return {wil, com};
  }
  function idx(){ if(!IDX || !IDX.com.length) IDX = buildIndex(); return IDX; }

  // trouve les correspondances d'une liste de lieux dans un texte (exact puis approché)
  // mots collés en darija : فالعلمة، بالبليدة، لوهران، في العلمة…
  const unglue = s => s.split(' ').map(w => w.length > 4 ? w.replace(/^(فال|بال|وال|لل|في|ف|ب|ل)(?=..)/, m => m.length >= 3 ? 'ال' : '') : w).join(' ');
  function findIn(text, list){
    const base = N(text);
    const t = ' ' + base + ' ' + unglue(base) + ' ';
    const tc = t.replace(/\s/g, '');
    const words = t.trim().split(' ').filter(Boolean);
    const grams = [];
    for(let i = 0; i < words.length; i++) for(let k = 1; k <= 4 && i + k <= words.length; k++) grams.push(words.slice(i, i + k).join(' '));
    const hits = [];
    list.forEach(item => {
      let best = 0;
      item.keys.forEach(key => {
        if(key.length < 3) return;
        if(t.includes(' ' + key + ' ') || t.includes(' ' + stripAl(key) + ' ')) best = Math.max(best, 100 + key.length);
        else if(key.replace(/\s/g, '').length >= 6 && tc.includes(key.replace(/\s/g, ''))) best = Math.max(best, 95 + key.length);
        else if(key.length >= 5){
          const ks = stripAl(key);
          grams.forEach(g => {
            const gs = stripAl(g);
            if(Math.abs(gs.length - ks.length) > 2) return;
            const d = lev(gs, ks);
            const ok = ks.length >= 8 ? d <= 2 : d <= 1;
            if(ok) best = Math.max(best, 60 + ks.length - d * 10);
          });
        }
      });
      if(best) hits.push({item, score: best});
    });
    return hits.sort((a, b) => b.score - a.score);
  }

  // « bureau » seulement s'il est écrit en mot entier : « بوروبة » (nom), « المكتبة » (librairie) ou
  // « مكتب البريد » (repère d'adresse) ne veulent pas dire Stop Desk. Rien d'écrit → domicile.
  const STOP_AR = /(^|\s)(?:و|ف|ب|ل)?(?:ال|ل)?(?:مكتب|بيرو|بورو|ستوب)(?!\s+(?:ال)?بريد)(?=\s|$)|نجي نديه|نجي نجيبه|نديه من|من عندكم/;
  const STOP_LAT = /\b(?:stop ?desk|stop|bureaux?|biro|agence|point relais|nedih|njib)\b(?! de poste)/;
  const STOP_RE = {test: s => { const t = N(s); return STOP_AR.test(t) || STOP_LAT.test(t); }};
  const HOME_RE = /(للدار|للمنزل|الدار|domicile|maison|lel dar|f dar)/i;
  const ADDR_RE = /(حي|شارع|نهج|طريق|عماره|زنقه|قرب|بجانب|مقابل|cite|rue|route|lotissement|residence|quartier|en face|pres de|حومه)/i;

  function localParse(text){
    const I = idx();
    const raw = String(text || '').replace(/[​-‏‪-‮﻿]/g, '');
    const lines = raw.split(/\n+/).map(l => l.trim()).filter(Boolean);
    const r = {name: '', phone: '', wilaya: '', commune: '', address: '', deliveryType: 'domicile', officeOption: null, total: null, sure: {}};

    // téléphone (avec +213 / espaces / points)
    // chiffres arabes → normaux ; jusqu'à 2 numéros différents (2e = phone2)
    const rawD = raw.replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 0x6F0));
    const cands = (rawD.match(/(?:\+?213|00213|0)?[\s.\-]*[5-7](?:[\s.\-]*\d){7,9}/g) || [])
      .map(x => window.phoneClean ? window.phoneClean(x) : x.replace(/\D/g, '')).filter(Boolean);
    const good = [...new Set(cands.filter(x => /^0[5-7]\d{8}$/.test(x)))];
    if(good[0]) r.phone = good[0];
    if(good[1]) r.phone2 = good[1];
    if(!r.phone && cands[0]) r.phoneBad = cands[0];   // numéro incomplet/faux : on le montre quand même pour le corriger

    // stop desk ?
    if(STOP_RE.test(raw)) r.deliveryType = 'stopdesk';
    if(HOME_RE.test(N(raw)) && !STOP_RE.test(raw)) r.deliveryType = 'domicile';

    // lignes utiles pour les lieux (sans téléphone ni total)
    const PHONE_IN = /(\+?213|0)\s*[5-7](?:[\s.\-]*\d){8}/g;
    const placeLines = lines.filter(l => !/(المجموع|مجموع|total|سعر|prix)/i.test(l)).map(l => l.replace(PHONE_IN, ' ').trim()).filter(Boolean);
    const placeText = placeLines.join('\n');

    let W = null, C = null;
    if(I){
      // numéro de wilaya écrit seul (« 16 », « w16 », « ولاية 31 »)
      for(const l of placeLines){
        const m = N(l).match(/^(?:w|wilaya|ولايه|ولاية)?\s*(\d{1,2})$/) || N(l).match(/(?:wilaya|ولايه)\s*(\d{1,2})\b/);
        if(m && Number(m[1]) >= 1 && Number(m[1]) <= 58){ W = I.wil.find(w => w.code === Number(m[1])) || null; if(W) break; }
      }
      const wh = W ? [] : findIn(placeText, I.wil);
      if(!W && wh.length) W = wh[0].item;
      // une commune écrite exactement l'emporte sur une wilaya seulement « ressemblante » (ex. بوقرة ≠ البويرة)
      if(W && wh.length && wh[0].score < 100){
        const exactC = findIn(placeText, I.com).filter(h => h.score >= 100);
        if(exactC.length && [...new Set(exactC.filter(h => h.score === exactC[0].score).map(h => h.item.code))].length === 1){ W = null; }
      }
      const ch = findIn(placeText, W ? I.com.filter(c => c.code === W.code) : I.com);
      if(ch.length){
        if(W){
          // « Béjaïa Akbou » : la commune chef-lieu (même nom que la wilaya) passe après une autre commune citée
          const wk = new Set(W.keys.map(k => stripAl(k).replace(/\s/g, '')));
          const isCapital = h => h.item.keys.some(k => wk.has(stripAl(k).replace(/\s/g, ''))) || wk.has(N(h.item.fr).replace(/\s/g, ''));
          const other = ch.find(h => !isCapital(h));
          C = (isCapital(ch[0]) && other) ? other.item : ch[0].item;
        }
        else{
          // commune seule : on en déduit la wilaya si elle n'est pas ambiguë
          const top = ch.filter(h => h.score === ch[0].score);
          const codes = [...new Set(top.map(h => h.item.code))];
          if(codes.length === 1){ C = top[0].item; W = I.wil.find(w => w.code === C.code) || null; r.sure.inferred = true; }
        }
      }
      // la wilaya trouvée n'est peut-être que le nom de la commune chef-lieu : si une commune d'une autre wilaya colle mieux, on garde la commune
      if(W && !C){
        const all = findIn(placeText, I.com);
        if(all.length && all[0].score >= 100 && all[0].item.code !== W.code && !wh.some(h => h.item.code === W.code && h.score >= 100)){
          C = all[0].item; W = I.wil.find(w => w.code === C.code) || W;
        }
      }
    }
    // 🧠 corrections de l'équipe : elles passent avant la lecture automatique
    const M = r.mem = (window.tgLearn && I) ? window.tgLearn.place(raw) : {used: [], doubt: []};
    { const e = r.deliveryType === 'stopdesk' ? (M.o || M.c) : (M.c || M.o), code = (e || M.w || {}).code;
      if(code && (!W || W.code !== code)){ W = I.wil.find(w => w.code === code) || W; if(C && C.code !== W.code) C = null; if(!C){ const h = findIn(placeText, I.com.filter(c => c.code === W.code)); if(h.length) C = h[0].item; } }
      if(M.c) C = I.com.find(c => c.code === M.c.code && c.fr === M.c.fr) || C; }
    if(W){ r.wilaya = W.name; r.sure.wilaya = true; }
    if(C && r.deliveryType !== 'stopdesk'){ r.commune = C.fr; r.sure.commune = true; }

    // bureau stop desk
    if(r.deliveryType === 'stopdesk' && r.wilaya && typeof officesForWilaya === 'function'){
      const offices = officesForWilaya(r.wilaya) || [];
      let off = null;
      if(offices.length === 1) off = offices[0];
      else{
        const nt = ' ' + N(raw) + ' ';
        off = offices.find(o => nt.includes(' ' + N(o.commune) + ' ') || (o.ar && nt.includes(N(o.ar).replace(/^مكتب /, ''))))
          || (C && offices.find(o => N(o.commune) === N(C.fr))) || null;
      }
      if(off){ r.officeOption = off.commune + ' (' + off.type + ')'; r.sure.office = true; }
    }

    if(M.o && r.deliveryType === 'stopdesk'){ r.officeOption = M.o.fr; r.sure.office = true; }

    // nom : prénom et nom écrits sur 2 lignes (« الاسم: محمد » + « اللقب: بن علي », « Nom: … » + « Prénom: … »)
    const FIRST_RE = /^\s*(?:ال)?[اإأ]سم(?:ي)?\s*[:：\-–]\s*|^\s*pr[ée]nom\s*[:：\-–]\s*/i;
    const LAST_RE = /^\s*(?:ال)?لقب(?:ي)?\s*[:：\-–]\s*|^\s*nom(?:\s+de\s+famille)?\s*[:：\-–]\s*/i;
    const fl = lines.find(l => FIRST_RE.test(l) && !/لقب|nom\s*(et|&)/i.test(l));
    const ll = lines.find(l => LAST_RE.test(l) && !/[اإأ]سم|pr[ée]nom/i.test(l));
    const twoPart = (fl && ll && fl !== ll) ? [fl.replace(FIRST_RE, '').trim(), ll.replace(LAST_RE, '').trim()].filter(x => x && !/\d{4,}/.test(x)) : null;

    // nom : étiquette (« الاسم و اللقب », « اسم و لقب », « اسمي », « يسموني », « nom »…), sinon 1re ligne sans chiffres qui n'est pas un lieu
    const lab = lines.map(l => { const m = l.match(NAME_LBL); const rest = m ? l.slice(m[0].length).trim() : ''; return rest && !/\d{6,}/.test(rest) ? [l, rest] : null; }).find(Boolean);
    if(twoPart && twoPart.length === 2) r.name = cleanName(twoPart[1] + ' ' + twoPart[0]);   // « اللقب الاسم »
    else if(lab) r.name = cleanName(lab[1]);
    else{
      // wilaya et commune déjà trouvées : une commune d'une AUTRE wilaya est un nom de famille (« بوروبة احمد » ≠ Bourouba, Alger)
      const comPool = I ? (W && C ? I.com.filter(c => c.code === W.code) : I.com) : [];
      const HOME_ONLY = /^(توصيل )?(للدار|للمنزل|الدار|المنزل|domicile|a domicile|maison|lel dar|f dar)$/;
      const cand = lines.map(l => l.replace(PHONE_IN, ' | ').split('|')[0].trim()).find(l => l && !/\d/.test(l) && l.length <= 40 && !STOP_RE.test(l) && !HOME_ONLY.test(N(l)) && !ADDR_RE.test(N(l))
        && !(I && (findIn(l, I.wil).some(h => h.score >= 100) || findIn(l, comPool).some(h => h.score >= 100)))
        && !(I && (findIn(l, I.wil).some(h => h.score >= 95) || findIn(l, comPool).some(h => h.score >= 95)))
        && !/^(ولايه|بلديه|wilaya|commune|السلام|سلام|عسلامه|salam|slm|bonjour|bonsoir|مرحبا|راني|انا|نحب|حبيت|بغيت|من فضلك|السلعه|المنتوج)/i.test(N(l))
        && !/(حبيت|نحب|نطلب|بغيت|عليكم|commande|نشري)/i.test(N(l)));
      if(cand){
        r.name = cleanName(cand);
        // un seul mot (« Amina ») : le nom de famille est souvent sur la ligne d'à côté
        if(r.name && !/\s/.test(r.name)){
          const i = lines.findIndex(l => l.includes(cand));
          const okLine = l => l && !/\d/.test(l) && l.length <= 25 && !/\s.*\s.*\s/.test(l) && !STOP_RE.test(l) && !ADDR_RE.test(N(l))
            && !(I && (findIn(l, I.wil).some(h => h.score >= 95) || findIn(l, I.com).some(h => h.score >= 95)))
            && !/(حبيت|نحب|نطلب|بغيت|عليكم|commande|نشري|السلام|salam|bonjour|شكرا|merci)/i.test(N(l));
          const nx = lines[i + 1];
          if(i >= 0 && okLine(nx)) r.name = cleanName(cand + ' ' + nx);
        }
      }
    }
    r.sure.name = !!lab || !!twoPart;

    // adresse : ligne avec حي / شارع / cité…
    const ad = lines.map(l => l.replace(/^\s*(العنوان|عنوان|adresse|address)\s*[:：\-]\s*/i, '')).find(l => ADDR_RE.test(N(l)) && !/0[5-7]\d{8}/.test(l.replace(/\s/g, '')));
    if(ad) r.address = ad.trim();
    // « ولاية سطيف بلدية العلمة حي الشهداء » → l'adresse commence à « حي » (wilaya / commune déjà dans leurs champs)
    if(r.address && I){
      const ws = r.address.split(/\s+/);
      const k = ws.findIndex(w => ADDR_RE.test(N(w)));
      if(k > 0){
        const pre = ws.slice(0, k).join(' ');
        const rest = N(pre).replace(/\b(ولايه|بلديه|wilaya|commune|دائره|daira)\b/g, ' ').trim();
        const isPlace = !rest || findIn(rest, I.wil).some(h => h.score >= 95) || findIn(rest, I.com).some(h => h.score >= 95);
        if(isPlace){
          // on enlève wilaya / commune mais on garde le quartier écrit avant « حي » (« الحمري حي مصالي الحاج »)
          const drop = new Set(['ولايه', 'بلديه', 'دائره', 'wilaya', 'commune', 'daira']);
          [W, C].filter(Boolean).forEach(x => x.keys.forEach(key => key.split(' ').forEach(w => { drop.add(w); drop.add(stripAl(w)); })));
          const kept = (W && C) ? ws.slice(0, k).filter(w => { const n = N(w); return n && !drop.has(n) && !drop.has(stripAl(n)) && !drop.has(unglue(n)) && !drop.has(stripAl(unglue(n))); }) : [];
          r.address = kept.concat(ws.slice(k)).join(' ');
        }
      }
    }
    // le nom ne doit jamais se retrouver dans l'adresse
    if(r.address && r.name){
      let a = r.address;
      r.name.split(/\s+/).filter(w => w.length >= 3).forEach(w => { a = a.replace(new RegExp('(^|\\s)' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=\\s|$)', 'g'), ' '); });
      a = a.replace(/\s+/g, ' ').trim();
      if(a.length >= 3) r.address = a; else r.address = '';
    }

    // total (« 365 الف » = 3650 DA)
    for(const l of lines){
      if(/(المجموع|مجموع|total)/i.test(l)){
        const m = l.match(/(\d[\d\s]*\d|\d)/);
        if(m){ let n = parseFloat(m[0].replace(/\s/g, '')); if(/الف|ألف/.test(l)) n *= 10; r.total = n; }
        break;
      }
    }
    return r;
  }

  /* ---------- étiquette du nom à enlever : « اسم و لقب بودية مريم » → « بودية مريم » ---------- */
  // (le mot doit être suivi d'un espace ou de « : » : « أسماء » reste un prénom)
  var NAME_LBL = /^\s*(?:(?:انا|أنا|نا)\s+)?(?:(?:ال)?[اإأ]سم(?:ي)?|يسموني|سموني|سميتي|سمي)(?:\s+(?:و\s*)?(?:ال)?لقب(?:ي)?)?(?:\s+الكامل)?(?=[\s:：\-–])\s*[:：\-–]?\s*|^\s*(?:nom\s*(?:et|&)?\s*pr[ée]nom|pr[ée]nom\s*(?:et|&)?\s*nom|nom\s+complet|full\s*name|nom|pr[ée]nom|name)(?=[\s:：\-–])\s*[:：\-–]?\s*/i;
  function cleanName(v){
    let t = String(v || '').trim();
    for(let i = 0; i < 2; i++) t = t.replace(NAME_LBL, '').trim();   // « انا اسمي : … » ou étiquette répétée
    // mots appris qui ne sont pas des noms (corrigés par l'équipe)
    const stop = new Set((LEARN.nameStop || []).map(w => N(w)));
    if(stop.size) t = t.split(/\s+/).filter(w => !stop.has(N(w))).join(' ');
    return t.replace(/^[:：\-–\s]+/, '').trim();
  }

  /* ---------- IA (relais ZR) ---------- */
  async function aiParse(text, r){
    if(!window.zrCall) return null;
    try{
      // la wilaya trouvée + la liste officielle de ses communes : l'IA choisit dans la liste (moins d'erreurs)
      const body = {text};
      const I = idx();
      const W = I && r && r.wilaya ? I.wil.find(w => w.name === r.wilaya) : null;
      if(W){
        const fr = ((typeof communesByWilaya !== 'undefined' && communesByWilaya) || {})[W.code] || [];
        const ar = (((typeof communeArByCode !== 'undefined' && communeArByCode) || {})[W.code] || []);
        body.wilaya = W.name;
        body.communes = fr.map(c => { const a = ar.find(x => x.fr === c && x.ar); return a ? c + ' (' + a.ar + ')' : c; });
      }
      const j = await window.zrCall('/parse', body);
      return j && j.ok ? j.data : null;
    }catch(e){ return null; }
  }
  function mergeAi(r, a){
    if(!a) return r;
    const I = idx();
    if(!r.phone && a.phone){ const p = String(a.phone).replace(/\+?213/, '0').replace(/\D/g, ''); if(/^0[5-7]\d{8}$/.test(p)) r.phone = p; }
    if(!r.sure.name && a.name && cleanName(a.name).length >= 2) r.name = cleanName(a.name);
    // livraison : l'IA ne décide pas. « Bureau » non écrit dans le message → domicile (règle de la boutique)
    if(I){
      let W = null;
      if(!r.wilaya){
        if(a.wilaya_code && Number(a.wilaya_code) >= 1 && Number(a.wilaya_code) <= 58) W = I.wil.find(w => w.code === Number(a.wilaya_code));
        if(!W && a.wilaya){ const h = findIn(a.wilaya, I.wil); if(h.length) W = h[0].item; }
        if(W){ r.wilaya = W.name; r.ai = true; }
      }else W = I.wil.find(w => w.name === r.wilaya);
      if(W && r.deliveryType !== 'stopdesk' && !r.commune && a.commune){
        const h = findIn(a.commune, I.com.filter(c => c.code === W.code));
        if(h.length){ r.commune = h[0].item.fr; r.ai = true; }
      }
      if(W && r.deliveryType === 'stopdesk' && !r.officeOption && typeof officesForWilaya === 'function'){
        const offices = officesForWilaya(W.name) || [];
        const key = N(a.office || a.commune || '');
        const off = offices.length === 1 ? offices[0] : offices.find(o => key && (N(o.commune).includes(key) || key.includes(N(o.commune))));
        if(off){ r.officeOption = off.commune + ' (' + off.type + ')'; r.ai = true; }
      }
    }
    if(!r.address && a.address) r.address = String(a.address).trim();
    return r;
  }

  /* ---------- surlignage des champs remplis ---------- */
  function mark(ids){
    ['o-name', 'o-phone', 'o-wilaya', 'o-commune', 'o-address'].forEach(id => {
      const el = document.getElementById(id); if(!el) return;
      el.classList.toggle('auto-filled', ids.includes(id) && !!el.value);
      if(!el._afBound){ el._afBound = true; ['input', 'change'].forEach(ev => el.addEventListener(ev, () => el.classList.remove('auto-filled'))); }
    });
  }

  /* ---------- ✅ double vérification : ce que l'IA lit autrement que l'analyse locale ---------- */
  function aiView(a){
    const I = idx(); if(!a || !I) return {};
    const v = {};
    let W = null;
    if(a.wilaya_code && Number(a.wilaya_code) >= 1 && Number(a.wilaya_code) <= 58) W = I.wil.find(w => w.code === Number(a.wilaya_code));
    if(!W && a.wilaya){ const h = findIn(a.wilaya, I.wil); if(h.length) W = h[0].item; }
    if(W) v.wilaya = W.name;
    if(W && a.commune){ const h = findIn(a.commune, I.com.filter(c => c.code === W.code)); if(h.length) v.commune = h[0].item.fr; }
    if(a.name) v.name = cleanName(a.name);
    return v;
  }
  const sameName = (x, y) => { const a = N(x).split(' ').filter(Boolean), b = N(y).split(' ').filter(Boolean); return !a.length || !b.length || a.every(w => b.includes(w)) || b.every(w => a.includes(w)); };
  function clearHints(){ document.querySelectorAll('.af-hint').forEach(h => h.remove()); document.querySelectorAll('.af-conflict').forEach(e => e.classList.remove('af-conflict')); }
  function hint(fieldId, label, value, apply){
    const el = document.getElementById(fieldId); if(!el) return;
    el.classList.add('af-conflict');
    const h = document.createElement('div'); h.className = 'af-hint';
    h.innerHTML = '🤖 L\'IA lit ' + label + ' : <b></b> <button type="button">Utiliser</button> <button type="button" class="af-no">✕</button>';
    h.querySelector('b').textContent = value;
    h.querySelector('button').onclick = () => { apply(value); el.classList.remove('af-conflict'); h.remove(); };
    h.querySelector('.af-no').onclick = () => { el.classList.remove('af-conflict'); h.remove(); };
    el.insertAdjacentElement('afterend', h);
  }
  function setWilaya(w){
    const ws = document.getElementById('o-wilaya'); if(!ws) return;
    if(typeof setSelectValueOrCustom === 'function') setSelectValueOrCustom(ws, w); else ws.value = w;
    if(typeof refreshCommuneOrOfficeOptions === 'function') refreshCommuneOrOfficeOptions();
  }
  function setCommune(c){
    const cs = document.getElementById('o-commune'); if(!cs) return;
    cs.disabled = false;
    if(typeof setSelectValueOrCustom === 'function') setSelectValueOrCustom(cs, c); else cs.value = c;
    cs.dispatchEvent(new Event('change', {bubbles: true}));
  }

  /* ---------- analyse (bouton, collage automatique, capture d'écran) ---------- */
  let lastRun = '', running = false, lastParse = null;
  async function analyze(opts){
    opts = opts || {};
    const ta = document.getElementById('text-import');
    const btn = document.getElementById('text-import-btn');
    const statusEl = document.getElementById('text-import-status');
    const text = ta ? ta.value : '';
    if(!text.trim()){ if(!opts.auto) toast('Collez le texte du client d\'abord', true); return; }
    if(!idx()){ toast('La liste des wilayas se charge… réessayez dans 2 secondes', true); return; }
    if(running) return;
    running = true; lastRun = text;
    const label = btn ? btn.textContent : '';
    try{
      clearHints();
      let r = localParse(text); r._text = text;
      const local = {name: r.name, wilaya: r.wilaya, commune: r.commune};
      let a = null;
      if(window.zrCall){
        if(btn){ btn.disabled = true; btn.textContent = '🤖 Analyse + vérification…'; }
        a = await aiParse(text, r);   // ✅ toujours : sert de 2e avis
      }
      r = mergeAi(r, a);
      // le nom ne doit pas rester dans l'adresse (même si c'est l'IA qui l'a mis)
      if(r.address && r.name){
        const nw = new Set(N(r.name).split(' ').filter(w => w.length >= 3));
        const ad = r.address.split(/\s+/).filter(w => !nw.has(N(w))).join(' ').trim();
        r.address = ad.length >= 3 ? ad : '';
      }
      if(typeof applyImportedOrder === 'function') applyImportedOrder(r);
      { const p1 = document.getElementById('o-phone'), p2 = document.getElementById('o-phone2');
        if(p1 && !r.phone && r.phoneBad && !p1.value) p1.value = r.phoneBad;
        if(p2) p2.value = r.phone2 || ''; }
      const filled = [];
      if(r.name) filled.push('o-name'); if(r.phone) filled.push('o-phone'); if(r.wilaya) filled.push('o-wilaya');
      if(r.commune || r.officeOption) filled.push('o-commune'); if(r.address) filled.push('o-address');
      mark(filled);
      // désaccords local / IA → en rouge, avec la proposition de l'IA en un toucher
      const v = aiView(a);
      let conflicts = 0;
      if(v.wilaya && local.wilaya && v.wilaya !== local.wilaya){ conflicts++; hint('o-wilaya', 'la wilaya', v.wilaya, w => { setWilaya(w); if(v.commune) setCommune(v.commune); }); }
      else if(r.deliveryType !== 'stopdesk' && v.commune && r.commune && v.commune !== r.commune && (!v.wilaya || v.wilaya === r.wilaya)){ conflicts++; hint('o-commune', 'la commune', v.commune, setCommune); }
      { const alt = (v.name && !sameName(v.name, r.name || '')) ? v.name : (local.name && !sameName(local.name, r.name || '') ? local.name : '');
        if(alt && r.name){ conflicts++; hint('o-name', 'un autre nom', alt, n => { document.getElementById('o-name').value = n; }); } }
      lastParse = {text, name: r.name, wilaya: r.wilaya, commune: r.commune, office: r.officeOption || '', delivery: r.deliveryType, mem: r.mem ? r.mem.used : []};
      if(r.mem && r.mem.doubt.length) toast('🧠 Vérifiez : ' + r.mem.doubt.join(', '));
      const miss = [];
      if(!r.phone) miss.push(r.phoneBad ? 'téléphone (faux/incomplet)' : 'téléphone'); if(!r.wilaya) miss.push('wilaya');
      if(r.wilaya && r.deliveryType !== 'stopdesk' && !r.commune) miss.push('commune');
      if(r.wilaya && r.deliveryType === 'stopdesk' && !r.officeOption) miss.push('bureau');
      if(statusEl){
        statusEl.style.display = 'block';
        statusEl.innerHTML = (conflicts ? '🔴 <b>' + conflicts + ' désaccord' + (conflicts > 1 ? 's' : '') + '</b> avec l\'IA : vérifiez les champs en rouge. ' : '')
          + (miss.length ? '⚠️ À compléter : <b>' + miss.join(', ') + '</b>. ' : (conflicts ? '' : '✅ '))
          + 'Les champs <span class="af-key">surlignés</span> ont été remplis automatiquement' + (a ? ' et vérifiés par l\'IA 🤖' : '') + '.';
        clearTimeout(statusEl._t); statusEl._t = setTimeout(() => { statusEl.style.display = 'none'; }, conflicts ? 20000 : 9000);
      }
    }finally{
      running = false;
      if(btn){ btn.disabled = false; btn.textContent = label; }
    }
  }

  /* ---------- même lecture, sans toucher au formulaire (commandes Telegram préparées d'avance) ---------- */
  window.parseOrderFull = async function(text){
    if(!idx()) throw new Error('listes pas prêtes');
    let r = localParse(text); r._text = text;
    const local = {name: r.name, wilaya: r.wilaya, commune: r.commune};
    const a = window.zrCall ? await aiParse(text, r) : null;
    r = mergeAi(r, a);
    if(r.address && r.name){ const nw = new Set(N(r.name).split(' ').filter(w => w.length >= 3)); const ad = r.address.split(/\s+/).filter(w => !nw.has(N(w))).join(' ').trim(); r.address = ad.length >= 3 ? ad : ''; }
    const v = aiView(a), M = r.mem || {used: [], doubt: []}, doubt = M.doubt.slice();
    if(M.used.length && !doubt.length){ /* lieu appris d'une correction : l'IA ne le remet pas en question */ }
    else if(v.wilaya && local.wilaya && v.wilaya !== local.wilaya) doubt.push('wilaya (ou ' + v.wilaya + ' ?)');
    else if(r.deliveryType !== 'stopdesk' && v.commune && r.commune && v.commune !== r.commune && (!v.wilaya || v.wilaya === r.wilaya)) doubt.push('commune (ou ' + v.commune + ' ?)');
    if(v.name && r.name && !sameName(v.name, r.name)) doubt.push('nom (ou ' + v.name + ' ?)');
    return {name: r.name || '', phone: r.phone || '', phone2: r.phone2 || '', phoneBad: r.phoneBad || '', wilaya: r.wilaya || '', commune: r.commune || '', office: r.officeOption || '',
      delivery: r.deliveryType, address: r.address || '', total: r.total || null, doubt, mem: M.used};
  };

  /* ---------- 📸 capture d'écran de la conversation → texte ---------- */
  function shrink(file){
    return new Promise((ok, ko) => {
      const im = new Image(), u = URL.createObjectURL(file);
      im.onload = () => {
        const k = Math.min(1, 1400 / Math.max(im.width, im.height));
        const c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        URL.revokeObjectURL(u); ok(c.toDataURL('image/jpeg', 0.85));
      };
      im.onerror = e => { URL.revokeObjectURL(u); ko(e); };
      im.src = u;
    });
  }
  async function fromShots(files, btn){
    if(!files || !files.length) return;
    if(!window.zrCall){ toast('Relais ZR non configuré : lecture des captures impossible', true); return; }
    const old = btn.textContent; btn.disabled = true;
    try{
      const texts = [];
      for(let i = 0; i < files.length; i++){
        btn.textContent = '⏳ Lecture ' + (i + 1) + '/' + files.length + '…';
        const img = (window.chatTextImage && await window.chatTextImage(files[i])) || await shrink(files[i]);   // groupe WhatsApp : bulles vertes comprises
        let j = null;
        try{ j = await window.zrCall('/ocr', {image: img}); }catch(e){ j = {ok: false, error: e.message}; }
        if(j && j.ok && j.text){ const c = window.ocrClean ? window.ocrClean(j.text) : String(j.text).trim(); if(c) texts.push(c); }
        else toast('Capture ' + (i + 1) + ' illisible' + (j && j.error ? ' : ' + j.error : ''), true);
      }
      if(!texts.length) return;
      const ta = document.getElementById('text-import');
      ta.value = texts.join('\n');
      await analyze({auto: true});
    }finally{ btn.disabled = false; btn.textContent = old; }
  }

  /* ---------- 🧠 apprendre des corrections au moment d'enregistrer la commande ---------- */
  function learnFrom(before){
    const p = before.parse; if(!p) return;
    // bureau : son nom change quand la liste ZR se charge → on n'apprend que s'il manquait
    if(window.tgLearn) window.tgLearn.learnText(p.text, Object.assign({}, p, {office: p.office ? before.commune : ''}), {name: before.name, wilaya: before.wilaya, commune: before.commune, delivery: before.delivery}, p.mem);
    learnName(p.name, before.name);
  }
  /* nom corrigé : on retient les mots ENLEVÉS (« ماما », « الزبونة »…), jamais un nom seulement mieux écrit,
     ni un mot porté par d'autres clientes */
  function learnName(read, fin){
    if(!read || !fin || read === fin) return;
    const a = N(read).split(' ').filter(Boolean), b = N(fin).split(' ').filter(Boolean);
    if(!b.length || b.length >= a.length || !b.every(w => a.includes(w))) return;
    const used = w => ((typeof orders !== 'undefined' && orders) || []).filter(o => o.customer && N(o.customer.name).split(' ').includes(w)).length;
    a.filter(w => w.length >= 2 && !b.includes(w)).forEach(w => {
      if((LEARN.nameStop || []).includes(w) || used(w) >= 2) return;
      (LEARN.nameStop = LEARN.nameStop || []).push(w); learnPush('nameStop', w);
    });
  }
  function dropName(w){
    LEARN.nameStop = (LEARN.nameStop || []).filter(x => x !== w);
    try{ db.collection('meta').doc('parseLearn').set({nameStop: firebase.firestore.FieldValue.arrayRemove(w)}, {merge: true}); }catch(e){}
  }
  window.parseTools = {N, stripAl, unglue, lev, findIn, idx, ADDR_RE, learnName, dropName, nameStop: () => (LEARN.nameStop || []).slice()};
  function hookSave(){
    if(typeof window.saveNewOrder !== 'function' || window.saveNewOrder._learn) return;
    const orig = window.saveNewOrder;
    const wrapped = async function(){
      const val = id => { const e = document.getElementById(id); return e ? String(e.value || '').trim() : ''; };
      const before = {parse: lastParse, name: val('o-name'), wilaya: val('o-wilaya'), commune: val('o-commune'),
        delivery: typeof deliveryType !== 'undefined' ? deliveryType : (lastParse ? lastParse.delivery : 'domicile'), n: (typeof orders !== 'undefined' && orders) ? orders.length : 0};
      const res = await orig.apply(this, arguments);
      try{
        const saved = (typeof orders !== 'undefined' && orders && orders.length > before.n);
        if(saved){ if(before.parse && before.parse.text) learnFrom(before); lastParse = null; clearHints(); }
      }catch(e){}
      return res;
    };
    wrapped._learn = true;
    window.saveNewOrder = wrapped;
  }

  function install(){
    const old = document.getElementById('text-import-btn');
    if(!old || old._smart) return;
    const btn = old.cloneNode(true); btn._smart = true;
    old.replaceWith(btn);
    btn.addEventListener('click', () => analyze({}));
    // ⚡ analyse automatique dès qu'un message est collé
    const ta = document.getElementById('text-import');
    if(ta){
      ta.addEventListener('paste', () => setTimeout(() => analyze({auto: true}), 60));
      let prevLen = ta.value.length;
      ta.addEventListener('input', () => {
        const jump = ta.value.length - prevLen; prevLen = ta.value.length;
        if(jump > 15 && ta.value !== lastRun) setTimeout(() => analyze({auto: true}), 60);   // collé par le clavier
      });
    }
    // 📸 bouton « Capture d'écran »
    const shot = document.createElement('button');
    shot.type = 'button'; shot.className = 'btn-secondary'; shot.id = 'text-shot-btn';
    shot.textContent = '📸 Lire une capture d\'écran de la conversation';
    const fi = document.createElement('input'); fi.type = 'file'; fi.accept = 'image/*'; fi.multiple = true; fi.style.display = 'none';
    shot.onclick = () => fi.click();
    fi.onchange = () => { const f = [...(fi.files || [])].slice(0, 4); fi.value = ''; fromShots(f, shot); };
    btn.insertAdjacentElement('afterend', shot); shot.insertAdjacentElement('afterend', fi);
    const st = document.createElement('style');
    st.textContent = `.auto-filled{background:#fff6d6 !important;border-color:#f2c14e !important;box-shadow:0 0 0 2px rgba(242,193,78,.25);}
      html[data-theme="dark"] .auto-filled{background:#3a3218 !important;}
      .af-key{background:#fff6d6;border:1px solid #f2c14e;border-radius:6px;padding:0 5px;color:#5a4300;}
      .af-conflict{background:#ffe3e0 !important;border-color:#e0574a !important;box-shadow:0 0 0 2px rgba(224,87,74,.25) !important;}
      html[data-theme="dark"] .af-conflict{background:#4a2420 !important;}
      .af-hint{margin:6px 0 10px;padding:8px 10px;border-radius:10px;background:#fff0ee;border:1px solid #f0b4ad;font-size:13px;color:#7a2c24;display:flex;flex-wrap:wrap;align-items:center;gap:6px;}
      .af-hint b{color:#3a2632;}
      .af-hint button{border:0;border-radius:8px;padding:5px 10px;font-weight:800;font-size:12.5px;background:#e0574a;color:#fff;}
      .af-hint button.af-no{background:transparent;color:#7a2c24;padding:5px 6px;}
      #text-shot-btn{margin-top:8px;width:100%;}`;
    document.head.appendChild(st);
    listenLearn();
    hookSave();
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install); else install();
  window.smartParseOrder = localParse;
})();
