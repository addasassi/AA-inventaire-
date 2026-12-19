import './fs-auth.mjs';
// Diagnostic : cherche l'API d'historique d'un colis ZR (TN)
const FS = 'https://firestore.googleapis.com/v1/projects/aa-inventaire/databases/(default)/documents';
const KEY = 'AIzaSyAfMIEi1MynF82Jp1j1J1BFQM5w8182JTo';
const TN = process.env.TN;
if(TN === 'TOP'){
  const all = async col => { const docs = []; let tok = ''; do{ const r = await (await fetch(`${FS}/${col}?pageSize=300&key=${KEY}${tok ? '&pageToken=' + tok : ''}`)).json(); (r.documents || []).forEach(d => docs.push(d)); tok = r.nextPageToken; }while(tok); return docs; };
  const v = x => x == null ? null : ('stringValue' in x ? x.stringValue : 'booleanValue' in x ? x.booleanValue : 'integerValue' in x ? Number(x.integerValue) : 'doubleValue' in x ? x.doubleValue : 'mapValue' in x ? Object.fromEntries(Object.entries(x.mapValue.fields || {}).map(([k, y]) => [k, v(y)])) : 'arrayValue' in x ? (x.arrayValue.values || []).map(v) : null);
  const orders = (await all('orders')).map(d => Object.fromEntries(Object.entries(d.fields).map(([k, y]) => [k, v(y)])));
  const prods = (await all('products')).map(d => Object.fromEntries(Object.entries(d.fields).filter(([k]) => !/img/.test(k)).map(([k, y]) => [k, v(y)])));
  const byP = {}; let n = 0, ca = 0, del = 0, ret = 0, items = 0;
  orders.forEach(o => { n++; ca += o.total || 0; const st = o.zr && o.zr.stage; if(st === 'delivered') del++; if(st === 'returned') ret++;
    (o.items || []).forEach(it => { items += it.qty || 1; const k = it.productId || it.name; const x = byP[k] = byP[k] || {q: 0, orders: 0}; x.q += it.qty || 1; x.orders++; }); });
  console.log('orders', n, 'CA', ca, 'avg', Math.round(ca / n), 'items/order', (items / n).toFixed(2), 'delivered', del, 'returned', ret);
  const pm = {}; prods.forEach(p => pm[p.id] = p);
  Object.entries(byP).sort((a, b) => b[1].q - a[1].q).slice(0, 15).forEach(([k, x]) => { const p = pm[k] || {}; const stock = (p.qty || 0) + (p.colors || []).reduce((t, c) => t + ((c && c.qty) || 0), 0);
    console.log('TOP', x.q, 'pcs', x.orders, 'cmd |', p.name || k, '|', p.cat, '| prix', p.price, 'achat', p.cost, '| stock', stock, '| couleurs', (p.colors || []).length); });
  const cats = {}; prods.forEach(p => { const stock = (p.qty || 0) + (p.colors || []).reduce((t, c) => t + ((c && c.qty) || 0), 0); const c = cats[p.cat] = cats[p.cat] || {models: 0, stock: 0, prices: new Set()}; c.models++; c.stock += stock; c.prices.add(p.price); });
  Object.entries(cats).forEach(([c, x]) => console.log('CAT', c, x.models, 'modèles', x.stock, 'pièces', [...x.prices].join('/')));
  process.exit(0);
}
if(TN.startsWith('SEND:')){
  const meta = await (await fetch(`${FS}/meta/zr?key=${KEY}`)).json();
  const relay = meta.fields.url.stringValue.replace(/\/+$/, '');
  const r = await fetch(relay + '/send', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({id: TN.slice(5), force: true})});
  console.log(r.status, (await r.text()).slice(0, 800));
  process.exit(0);
}
if(TN === 'PARSE'){
  const meta = await (await fetch(`${FS}/meta/zr?key=${KEY}`)).json();
  const relay = meta.fields.url.stringValue.replace(/\/+$/, '');
  for(const t of ['راني فالعلمة ولاية سطيف\nليلى\n0555443322 نجي نديه من المكتب', 'salam khti ana f wahran hay sabah nesmi souad 0661 22 33 44']){
    const r = await fetch(relay + '/parse', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({text: t})});
    console.log(r.status, await r.text());
  }
  process.exit(0);
}
if(TN === 'GEO'){
  const fs = await import('fs');
  const t = await (await fetch('https://cdn.jsdelivr.net/npm/geoalgeria/data/ecommerce/communes.json')).text();
  fs.writeFileSync('tools/debug/communes.json', t); console.log('ok', t.length); process.exit(0);
}
if(TN === 'LIST'){
  const docs = []; let tok = '';
  do{ const r = await (await fetch(`${FS}/orders?pageSize=300&key=${KEY}${tok ? '&pageToken=' + tok : ''}`)).json(); (r.documents || []).forEach(d => docs.push(d)); tok = r.nextPageToken; }while(tok);
  const v = x => x == null ? null : ('stringValue' in x ? x.stringValue : 'booleanValue' in x ? x.booleanValue : 'integerValue' in x ? x.integerValue : 'mapValue' in x ? Object.fromEntries(Object.entries(x.mapValue.fields || {}).map(([k, y]) => [k, v(y)])) : null);
  docs.forEach(d => { const f = Object.fromEntries(Object.entries(d.fields).map(([k, y]) => [k, v(y)])); const z = f.zr || {};
    if(z.parcelId && z.stage !== 'delivered' && z.stage !== 'returned') if(!process.env.HIST) console.log('ORD', d.name.split('/').pop(), JSON.stringify({name: f.customer && f.customer.name, type: f.customer && f.customer.deliveryType, deferred: f.deferred, deferredDate: f.deferredDate, stage: z.stage, state: z.state, situation: z.situation, tn: z.tracking, upd: z.updatedAt, sitAt: z.situationAt, reportDate: z.reportDate, status: z.status, createdAt: f.createdAt}));
  });
  if(process.env.HIST){
    const meta = await (await fetch(`${FS}/meta/zr?key=${KEY}`)).json();
    const relay = meta.fields.url.stringValue.replace(/\/+$/, '');
    for(const d of docs){ const f = d.fields; const z = f.zr && f.zr.mapValue && f.zr.mapValue.fields || {};
      const st = z.stage && z.stage.stringValue; if(!(z.parcelId && z.parcelId.stringValue)) continue;
      const id = d.name.split('/').pop();
      const h = await (await fetch(relay + '/history', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({id})})).json();
      (h.events || []).filter(e => e.kind === 'sit' && String(e.at) >= '2026-10-10' && !/appel|sms/i.test(e.label)).forEach(e => console.log('EV', id, st, z.tracking && z.tracking.stringValue, (f.customer.mapValue.fields.name||{}).stringValue, e.at, e.label, e.slug, e.date, e.note));
    }
  }
  process.exit(0);
}
if(TN.startsWith('FIND:')){
  const want = TN.slice(5).toLowerCase();
  const docs = []; let tok = '';
  do{ const r = await (await fetch(`${FS}/orders?pageSize=300&key=${KEY}${tok ? '&pageToken=' + tok : ''}`)).json(); (r.documents || []).forEach(d => docs.push(d)); tok = r.nextPageToken; }while(tok);
  docs.forEach(d => { const t = JSON.stringify(d.fields).toLowerCase(); if(t.includes(want)) console.log('HIT', d.name.split('/').pop(), JSON.stringify({customer: d.fields.customer, zr: d.fields.zr})); });
  console.log('total', docs.length);
  process.exit(0);
}
const q = await fetch(`${FS}:runQuery?key=${KEY}`, {method: 'POST', headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({structuredQuery: {from: [{collectionId: 'orders'}], where: {fieldFilter: {field: {fieldPath: 'zr.tracking'}, op: 'EQUAL', value: {stringValue: TN}}}, limit: 1}})});
const rows = await q.json();
const doc = rows.find(r => r.document);
const id = doc.document.name.split('/').pop();
const meta = await (await fetch(`${FS}/meta/zr?key=${KEY}`)).json();
const relay = meta.fields.url.stringValue.replace(/\/+$/, '');
const r = await fetch(relay + '/raw', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({id, probe: ['/parcels/{id}/state-history']})});
const j = await r.json();
console.log('SITUATION', JSON.stringify(j.parcel && j.parcel.situation, null, 1));
const keys = Object.keys(j.parcel || {}).filter(k => /reason|motif|cause|comment|note|situation|attempt/i.test(k));
keys.forEach(k => console.log('KEY', k, JSON.stringify(j.parcel[k]).slice(0, 400)));
let h = []; try{ h = JSON.parse(j['/parcels/{id}/state-history']); }catch(e){}
h.forEach(e => (e.situations || []).forEach(x => console.log('HSIT', JSON.stringify(x))));
const t = await (await fetch(relay + '/track', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({id})})).json();
console.log('TRACK', JSON.stringify({situation: t.zr && t.zr.situation, situationNote: t.zr && t.zr.situationNote, reportDate: t.zr && t.zr.reportDate, reportedAt: t.zr && t.zr.reportedAt}));
