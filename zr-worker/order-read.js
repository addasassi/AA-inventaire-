/* FICHIER FABRIQUÉ par tools/order-read.mjs à partir des fichiers de l'app : ne pas modifier à la main. */
const ZR_OFFICES = [
  {wilaya:'Adrar',commune:'Adrar',type:'Centre de tri',ar:'مكتب أدرار'},
  {wilaya:'Chlef',commune:'Chlef',type:'Bureau',ar:'مكتب الشلف'},
  {wilaya:'Chlef',commune:'Tenes',type:'Bureau',ar:'مكتب تنس'},
  {wilaya:'Laghouat',commune:'Laghouat',type:'Centre de tri',ar:'مكتب الأغواط'},
  {wilaya:'Oum El Bouaghi',commune:'Ain Beida',type:'Bureau',ar:'مكتب عين البيضاء'},
  {wilaya:'Oum El Bouaghi',commune:'Oum El Bouaghi',type:'Centre de tri',ar:'مكتب أم بواقي'},
  {wilaya:'Batna',commune:'Batna',type:'Centre de tri',ar:'مكتب باتنة'},
  {wilaya:'Béjaïa',commune:'Akbou',type:'Bureau',ar:'مكتب أقبو'},
  {wilaya:'Béjaïa',commune:'Bejaia',type:'Bureau',ar:'مكتب بجاية'},
  {wilaya:'Béjaïa',commune:'Souk El Tenine',type:'Bureau',ar:'مكتب سوق الإثنين'},
  {wilaya:'Biskra',commune:'Biskra',type:'Bureau',ar:'مكتب بسكرة'},
  {wilaya:'Biskra',commune:'Tolga',type:'Bureau',ar:'مكتب طولقة'},
  {wilaya:'Béchar',commune:'Bechar',type:'Centre de tri',ar:'مكتب بشار'},
  {wilaya:'Blida',commune:'Blida',type:'Bureau',ar:'مكتب البليدة'},
  {wilaya:'Blida',commune:'Bougara',type:'Bureau',ar:'مكتب بوقرة'},
  {wilaya:'Blida',commune:'Mouzaia',type:'Bureau',ar:'مكتب موزاية'},
  {wilaya:'Bouira',commune:'Bouira',type:'Centre de tri',ar:'مكتب البويرة'},
  {wilaya:'Bouira',commune:'Lakhdaria',type:'Bureau',ar:'مكتب الأخضرية'},
  {wilaya:'Tamanrasset',commune:'Tamanrasset',type:'Centre de tri',ar:'مكتب تامنراست'},
  {wilaya:'Tébessa',commune:'Tebessa',type:'Centre de tri',ar:'مكتب تبسة'},
  {wilaya:'Tlemcen',commune:'Tlemcen',type:'Bureau',ar:'مكتب تلمسان'},
  {wilaya:'Tlemcen',commune:'Remchi',type:'Bureau',ar:'مكتب الرمشي'},
  {wilaya:'Tiaret',commune:'Tiaret',type:'Bureau',ar:'مكتب تيارت'},
  {wilaya:'Tizi Ouzou',commune:'Tizi-Ouzou',type:'Centre de tri',ar:'مكتب تيزي وزو'},
  {wilaya:'Alger',commune:'Baraki',type:'Bureau',ar:'مكتب براقي'},
  {wilaya:'Alger',commune:'Birkhadem',type:'Bureau',ar:'مكتب بئرخادم'},
  {wilaya:'Alger',commune:'Bir Touta',type:'Bureau',ar:'مكتب بئرتوتة'},
  {wilaya:'Alger',commune:'Bordj El Kiffan',type:'Bureau',ar:'مكتب برج الكيفان'},
  {wilaya:'Alger',commune:'Cheraga',type:'Bureau',ar:'مكتب شراقة'},
  {wilaya:'Alger',commune:'Kouba',type:'Bureau',ar:'مكتب القبة'},
  {wilaya:'Alger',commune:'Les Eucalyptus',type:'Centre de tri',ar:'مكتب الجمهورية'},
  {wilaya:'Alger',commune:'Ouled Fayet',type:'Bureau',ar:'مكتب أولاد فايت'},
  {wilaya:'Alger',commune:'Reghaia',type:'Bureau',ar:'مكتب رغاية'},
  {wilaya:'Djelfa',commune:'Djelfa',type:'Centre de tri',ar:'مكتب الجلفة'},
  {wilaya:'Jijel',commune:'Jijel',type:'Centre de tri',ar:'مكتب جيجل'},
  {wilaya:'Jijel',commune:'Taher',type:'Bureau',ar:'مكتب الطاهير'},
  {wilaya:'Sétif',commune:'El Eulma',type:'Bureau',ar:'مكتب العلمة'},
  {wilaya:'Sétif',commune:'Setif',type:'Centre de tri',ar:'مكتب سطيف'},
  {wilaya:'Saïda',commune:'Saida',type:'Centre de tri',ar:'مكتب سعيدة'},
  {wilaya:'Skikda',commune:'Skikda',type:'Bureau',ar:'مكتب سكيكدة'},
  {wilaya:'Sidi Bel Abbès',commune:'Sidi Bel-Abbes',type:'Centre de tri',ar:'مكتب سيدي بلعباس'},
  {wilaya:'Annaba',commune:'Annaba',type:'Bureau',ar:'مكتب عنابة'},
  {wilaya:'Annaba',commune:'El Bouni',type:'Bureau',ar:'مكتب البوني'},
  {wilaya:'Guelma',commune:'Guelma',type:'Centre de tri',ar:'مكتب قالمة'},
  {wilaya:'Constantine',commune:'Constantine (Centre)',type:'Centre de tri',ar:'مكتب قسنطينة'},
  {wilaya:'Constantine',commune:'Constantine (El Menzah)',type:'Bureau',ar:'مكتب المنظر الجميل'},
  {wilaya:'Constantine',commune:'Constantine (Zouaghi)',type:'Bureau',ar:'مكتب زواغي'},
  {wilaya:'Constantine',commune:'Constantine (Ville Nouvelle)',type:'Bureau',ar:'مكتب المدينة الجديدة'},
  {wilaya:'Médéa',commune:'Medea',type:'Bureau',ar:'مكتب المدية'},
  {wilaya:'Mostaganem',commune:'Mostaganem',type:'Centre de tri',ar:'مكتب مستغانم'},
  {wilaya:"M'Sila",commune:'Bou Saada',type:'Bureau',ar:'مكتب بوسعادة'},
  {wilaya:"M'Sila",commune:"M'sila",type:'Centre de tri',ar:'مكتب مسيلة'},
  {wilaya:'Mascara',commune:'Mascara',type:'Centre de tri',ar:'مكتب معسكر'},
  {wilaya:'Ouargla',commune:'Hassi Messaoud',type:'Bureau',ar:'مكتب حاسي مسعود'},
  {wilaya:'Ouargla',commune:'Ouargla',type:'Centre de tri',ar:'مكتب ورقلة'},
  {wilaya:'Oran',commune:'Oran (El Morchid)',type:'Bureau',ar:'مكتب المرشد'},
  {wilaya:'Oran',commune:'Oran (Maraval)',type:'Bureau',ar:'مكتب مارافال'},
  {wilaya:'Oran',commune:'Oran (Canastel)',type:'Bureau',ar:'مكتب كاناستال'},
  {wilaya:'El Bayadh',commune:'El Bayadh',type:'Centre de tri',ar:'مكتب البيض'},
  {wilaya:'Bordj Bou Arréridj',commune:'B. B. Arreridj',type:'Centre de tri',ar:'مكتب برج بوعريريج'},
  {wilaya:'Boumerdès',commune:'Bordj Menaiel',type:'Bureau',ar:'مكتب برج منايل'},
  {wilaya:'Boumerdès',commune:'Boumerdes',type:'Bureau',ar:'مكتب بومرداس'},
  {wilaya:'Boumerdès',commune:'Dellys',type:'Bureau',ar:'مكتب دلس'},
  {wilaya:'El Tarf',commune:'El Tarf',type:'Centre de tri',ar:'مكتب الطارف'},
  {wilaya:'Tissemsilt',commune:'Tissemsilt',type:'Centre de tri',ar:'مكتب تيسمسيلت'},
  {wilaya:'El Oued',commune:'El-Oued',type:'Centre de tri',ar:'مكتب الوادي'},
  {wilaya:'Khenchela',commune:'Khenchela',type:'Centre de tri',ar:'مكتب خنشلة'},
  {wilaya:'Souk Ahras',commune:'Souk Ahras',type:'Centre de tri',ar:'مكتب سوق أهراس'},
  {wilaya:'Tipaza',commune:'Kolea',type:'Bureau',ar:'مكتب القليعة'},
  {wilaya:'Tipaza',commune:'Tipaza',type:'Bureau',ar:'مكتب تيبازة'},
  {wilaya:'Mila',commune:'Mila',type:'Centre de tri',ar:'مكتب ميلة'},
  {wilaya:'Aïn Defla',commune:'Ain-Defla',type:'Centre de tri',ar:'مكتب عين الدفلة'},
  {wilaya:'Naâma',commune:'Mecheria',type:'Centre de tri',ar:'مكتب النعامة'},
  {wilaya:'Aïn Témouchent',commune:'Ain Temouchent',type:'Centre de tri',ar:'مكتب عين تموشنت'},
  {wilaya:'Ghardaïa',commune:'Ghardaia',type:'Centre de tri',ar:'مكتب غرداية'},
  {wilaya:'Relizane',commune:'Relizane',type:'Centre de tri',ar:'مكتب غيليزان'},
  {wilaya:'Timimoun',commune:'Timimoun',type:'Centre de tri',ar:'مكتب تيميمون'},
  {wilaya:'Ouled Djellal',commune:'Ouled Djellal',type:'Centre de tri',ar:'مكتب أولاد جلال'},
  {wilaya:'Béni Abbès',commune:'Beni-Abbes',type:'Centre de tri',ar:'مكتب بني عباس'},
  {wilaya:'In Salah',commune:'Ain Salah',type:'Centre de tri',ar:'مكتب عين صالح'},
  {wilaya:'In Guezzam',commune:'In Guezzam',type:'Bureau',ar:'مكتب عين قزام'},
  {wilaya:'Touggourt',commune:'Touggourt',type:'Centre de tri',ar:'مكتب تقرت'},
  {wilaya:"El M'Ghair",commune:'Djamaa',type:'Bureau',ar:'مكتب المغير'},
  {wilaya:'El Meniaa',commune:'El Meniaa',type:'Centre de tri',ar:'مكتب المنيعة'}
];
function normalizeWilayaName(s){
  return (s||'').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .replace(/[^a-z0-9]/g,'');
}
function officesForWilaya(name){
  const key = normalizeWilayaName(name);
  return ZR_OFFICES.filter(o=> normalizeWilayaName(o.wilaya) === key);
}
/* D = {wilayasList, wilayaArList, communesByWilaya, communeArByCode} (listes de l'app), LEARN (meta/parseLearn), words (souvenirs de lieux),
   ai(corps) → réponse de l'IA ou null */
export function makeReader(D){
  const {wilayasList, wilayaArList, communesByWilaya, communeArByCode} = D, LEARN = {aliases: (D.LEARN && D.LEARN.aliases) || [], nameStop: (D.LEARN && D.LEARN.nameStop) || []};
  const window = {phoneClean: null, tgLearn: null, zrCall: async (path, body) => { const data = await D.ai(body); return data ? {ok: true, data} : null; }};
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
  const STOP_AR = /(^|\s)(?:و|ف|ب|ل)?(?:ال|ل)?(?:مكتب|بيرو|بورو|ستوب)(?!\s+(?:ال)?بريد)(?=\s|$)|نجي نديه|نجي نجيبه|نديه من|من عندكم/;
  const STOP_LAT = /\b(?:stop ?desk|stop|bureaux?|biro|agence|point relais|nedih|njib)\b(?! de poste)/;
  const STOP_RE = {test: s => { const t = N(s); return STOP_AR.test(t) || STOP_LAT.test(t); }};
  const HOME_RE = /(للدار|للمنزل|الدار|domicile|maison|lel dar|f dar)/i;
  const ADDR_RE = /(حي|شارع|نهج|طريق|عماره|زنقه|قرب|بجانب|مقابل|cite|rue|route|lotissement|residence|quartier|en face|pres de|حومه)/i;
  var NAME_LBL = /^\s*(?:(?:انا|أنا|نا)\s+)?(?:(?:ال)?[اإأ]سم(?:ي)?|يسموني|سموني|سميتي|سمي)(?:\s+(?:و\s*)?(?:ال)?لقب(?:ي)?)?(?:\s+الكامل)?(?=[\s:：\-–])\s*[:：\-–]?\s*|^\s*(?:nom\s*(?:et|&)?\s*pr[ée]nom|pr[ée]nom\s*(?:et|&)?\s*nom|nom\s+complet|full\s*name|nom|pr[ée]nom|name)(?=[\s:：\-–])\s*[:：\-–]?\s*/i;
  function cleanName(v){
    let t = String(v || '').trim();
    for(let i = 0; i < 2; i++) t = t.replace(NAME_LBL, '').trim();   // « انا اسمي : … » ou étiquette répétée
    // mots appris qui ne sont pas des noms (corrigés par l'équipe)
    const stop = new Set((LEARN.nameStop || []).map(w => N(w)));
    if(stop.size) t = t.split(/\s+/).filter(w => !stop.has(N(w))).join(' ');
    return t.replace(/^[:：\-–\s]+/, '').trim();
  }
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
  async function parseOrderFull(text){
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
  }
  window.parseTools = {N, stripAl, unglue, lev, findIn, idx, ADDR_RE};
  window.phoneClean = (() => {
  const AR = {'٠':'0','١':'1','٢':'2','٣':'3','٤':'4','٥':'5','٦':'6','٧':'7','٨':'8','٩':'9','۰':'0','۱':'1','۲':'2','۳':'3','۴':'4','۵':'5','۶':'6','۷':'7','۸':'8','۹':'9'};
  function clean(raw){
    let s = String(raw || '').replace(/[٠-٩۰-۹]/g, c => AR[c]).trim();
    const plus = /^\s*\+/.test(s);
    s = s.replace(/\D/g, '');
    if(plus || s.startsWith('00213')) s = s.replace(/^(00)?213/, '');
    else if(s.startsWith('213') && s.length >= 12) s = s.slice(3);
    if(/^[567]\d{8}$/.test(s) || /^[234]\d{7}$/.test(s)) s = '0' + s;   // 0 oublié au début
    return s;
  }
    return clean; })();
  window.tgLearn = {place: (() => {
    const P = () => window.parseTools, live = k => (D.words || []).filter(e => !e.del && (!k || e.k === k));
  const canon = g => g.split(' ').map(w => P().stripAl(P().unglue(w))).join(' ');
  const PH = /(?:\+?213|0)?[\s.\-]*[5-7](?:[\s.\-]*\d){7,}/g, LBL = /^(ولايه|بلديه|دايره|wilaya|commune|daira|مكتب|بيرو|بورو|bureau|agence)$/;
  const NOISE = /(سلام|شكرا|مرحبا|عليكم|حبيت|نحب|نطلب|بغيت|مقاس|قياس|لون|كحل|ابيض|احمر|توصيل|للدار|للمنزل|domicile|taille|couleur|merci|bonjour|salam|prix|سعر|هاتف|رقم|telephone|\btel\b)/;
  const exact = (g, list) => list.filter(x => x.keys.some(k => canon(k) === canon(g)));
  function linesOf(text){
    const d = String(text || '').replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 0x660));
    return d.split(/\n+/).filter(l => !/(المجموع|مجموع|total|سعر|prix)/i.test(l)).map(l => P().N(l.replace(PH, ' '))).filter(Boolean);
  }
  function grams(text){ const out = new Map(); linesOf(text).forEach(l => { const w = l.split(' '); for(let i = 0; i < w.length; i++) for(let k = 1; k <= 4 && i + k <= w.length; k++){ const g = w.slice(i, i + k).join(' '), c = canon(g); if(c.length >= 2) out.set(c, g); } }); return out; }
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
    return place; })()};
  return {parse: parseOrderFull};
}
  const sig = t => { let h = t.length; const k = Math.max(1, Math.floor(t.length / 400)); for(let i = 0; i < t.length; i += k) h = (h * 31 + t.charCodeAt(i)) | 0; return h; };
  const CHATTER = /d[ée]sol[ée]|sorry|capture d.{0,2}[ée]cran|screenshot|pas de texte|aucun(e)? (texte|information|message|contenu)|no (visible )?text|recopier|extraire|pourriez-vous|voici le texte|here is the text|serais ravi|vous aider|i can.?(no)?t|je ne (peux|vois)|l.image (est|ne|montre)|لا يوجد (اي |أي )?نص|لا يوجد في الصور|آسف|عذرا/i;
const window = {};
  window.ocrClean = t => String(t || '').split(/\n+/).map(l => l.trim()).filter(l => {
    if(!l || /^\d+\s*photos?$|^\d{1,2}[:h]\d{2}\D{0,3}$/i.test(l)) return false;
    return /0[5-7](?:[\s.\-]*\d){8}/.test(l) || !CHATTER.test(l);
  }).join('\n');
export const ocrClean = window.ocrClean;
  const PHONE = /(?:\+?213|0)[\s.\-]*[5-7](?:[\s.\-]*\d){8}/g;
  const phones = t => [...new Set((String(t || '').match(PHONE) || []).map(x => x.replace(/\D/g, '').slice(-9)))];
  const isSep = m => { if(m.photo) return false; const t = String(m.text || '').trim(); if(!t || /[\p{L}\p{N}]/u.test(t.replace(/[\u20E3\uFE0F]/g, ''))) return false; return /^[-_=*.~•—\s]{3,}$/.test(t) || (t.match(/\p{Extended_Pictographic}/gu) || []).length >= 1; };
  const live = m => m.status === 'new' || (m.status === 'saving' && Date.now() - (m.savingAt || 0) > 120000);
  function group(msgs){
    const out = []; let g = null;
    const close = end => { if(g && g.msgs.length){ g.closed = !!end; out.push(g); } g = null; };
    msgs.slice().sort((a, b) => a.chat === b.chat ? a.mid - b.mid : (a.at < b.at ? -1 : 1)).forEach(m => {
      if(isSep(m)){ close(true); if(live(m)) out.push({sep: true, msgs: [m]}); return; }
      if(!live(m)){ close(); return; }                       // déjà traité : coupe entre deux commandes
      const ph = phones(m.text), prev = g && g.msgs[g.msgs.length - 1];
      if(g && !m.join && ((Date.parse(m.at) - Date.parse(prev.at) > 6 * 3600e3)
        || (ph.length && g.phones.length && ph.some(p => !g.phones.includes(p)))
        || (m.photo && g.photos.length && g.phones.length && !prev.photo))) close();
      if(!g && m.join && out.length){ // « Fusionner » demandé : on rouvre la commande du dessus
        let i = out.length - 1; while(i >= 0 && out[i].sep) i--; if(i >= 0) g = out.splice(i, 1)[0];
      }
      if(!g) g = {msgs: [], photos: [], phones: [], texts: []};
      g.msgs.push(m); if(m.photo) g.photos.push(m); if(String(m.text || '').trim()) g.texts.push(m.text.trim());
      ph.forEach(p => { if(!g.phones.includes(p)) g.phones.push(p); });
    });
    close(); return out;
  }
  const textOf = g => g.texts.filter(t => phones(t).length).concat(g.texts.filter(t => !phones(t).length)).join('\n');
  const V = 1;                                              
export {phones, isSep, live, group, textOf};
export const orderSig = g => V + '|' + sig(g.msgs.map(m => m.id + (m.text || '')).join('|'));
