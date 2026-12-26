/* =====================================================================
   📱 Application Android (Capacitor) — rien ne change dans le navigateur.
   Dans l'APK, la WebView n'a pas : service worker, notifications web, partage, téléchargement,
   impression. Ce fichier les remplace par les fonctions natives du téléphone, pour que le reste
   de l'app marche sans modification. Doit être chargé AVANT les autres scripts.
   ===================================================================== */
(function(){
  const C = window.Capacitor;
  if(!C || !C.isNativePlatform || !C.isNativePlatform()) return;
  window.isNativeApp = true;
  const P = C.Plugins || {};
  const LN = P.LocalNotifications, PN = P.PushNotifications;
  document.documentElement.classList.add('native-app');

  /* ---------- ⚡ mise à jour de l'app SANS réinstaller l'APK ----------
     Les fichiers de l'app sont DANS l'APK (démarrage instantané, même sans Internet).
     En arrière-plan on regarde s'il y a une version plus récente (page Releases « web ») :
     on la télécharge, et elle s'applique à la prochaine ouverture (ou tout de suite avec « Mettre à jour »). */
  const UPD = P.CapacitorUpdater;
  const WEB_JSON = 'https://github.com/addasassi/AA-inventaire-/releases/download/web/web.json';
  window.isBundledApp = !!UPD && location.hostname === 'localhost';
  window.appUpdInfo = () => 'Version ' + (window.APP_WEB_VERSION || '?') + ' · ' + location.hostname + (UPD ? '' : ' · module de mise à jour absent');
  if(!UPD) window.checkAppUpdate = async () => ({msg: location.hostname === 'localhost' ? '❌ Module de mise à jour absent : installez la dernière APK' : 'ℹ️ Ancienne application (chargée depuis Internet) : installez la nouvelle APK depuis le lien'});
  if(UPD){
    try{ UPD.notifyAppReady().catch(() => {}); }catch(e){}   // « cette version démarre bien » (sinon retour à l'ancienne)
    let busy = false, lastCheck = 0, ready = null;
    window.appUpdState = {msg: 'Pas encore vérifié'};
    const banner = () => {
      if(document.getElementById('app-update') || !ready) return;
      const st = document.createElement('style');
      st.textContent = `#app-update{position:fixed;left:12px;right:12px;bottom:calc(14px + env(safe-area-inset-bottom));z-index:99999;display:flex;align-items:center;gap:10px;padding:12px 12px 12px 16px;border-radius:16px;background:#2b1a24;color:#fff;box-shadow:0 10px 30px rgba(0,0,0,.35);font-family:inherit;}
        #app-update .au-t{flex:1;font-size:14px;font-weight:700;line-height:1.3;}#app-update .au-t small{display:block;font-weight:500;font-size:12px;opacity:.75;}
        #app-update button{border:none;border-radius:12px;font-weight:800;font-size:14px;font-family:inherit;}
        #app-update .au-go{background:#3ecf8e;color:#0f2a1c;padding:11px 16px;white-space:nowrap;}#app-update .au-x{background:transparent;color:#fff;opacity:.6;font-size:18px;padding:6px 8px;}`;
      document.head.appendChild(st);
      const bar = document.createElement('div'); bar.id = 'app-update';
      bar.innerHTML = '<div class="au-t">🔄 Nouvelle mise à jour<small>Prête — appuyez pour l\'appliquer</small></div><button class="au-go">Mettre à jour</button><button class="au-x">✕</button>';
      (document.body || document.documentElement).appendChild(bar);
      bar.querySelector('.au-go').onclick = () => { bar.querySelector('.au-go').textContent = '⏳'; UPD.set({id: ready.id}).catch(() => location.reload()); };
      bar.querySelector('.au-x').onclick = () => bar.remove();
    };
    async function checkUpdate(force){
      if(busy || (!force && Date.now() - lastCheck < 5 * 60 * 1000)) return;
      busy = true; lastCheck = Date.now();
      try{
        const H = P.CapacitorHttp;
        let j = null;
        window.appUpdState = {msg: '⏳ Lecture de la dernière version…'};
        if(H){
          const r = await H.get({url: WEB_JSON + '?t=' + Date.now(), responseType: 'text'});
          if(r.status && r.status >= 400) throw new Error('web.json HTTP ' + r.status);
          j = typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
        } else {
          j = await (await fetch(WEB_JSON + '?t=' + Date.now(), {cache: 'no-store'})).json();
        }
        const cur = window.APP_WEB_VERSION || '';
        if(!j || !j.version) throw new Error('liste des versions illisible');
        if(j.version === cur) window.appUpdState = {msg: '✅ Application à jour', ok: true};
        else if(ready && ready.version === j.version){ window.appUpdState = {msg: '🔄 Mise à jour prête', ok: true}; banner(); }
        if(j && j.version && j.url && j.version !== cur && (!ready || ready.version !== j.version)){
          window.appUpdState = {msg: '⏳ Téléchargement de la mise à jour…'};
          const list = await UPD.list().catch(() => ({bundles: []}));
          let b = (list.bundles || []).find(x => x.version === j.version && x.status === 'success');
          if(!b){
            window.appUpdState = {msg: '⏳ Téléchargement de la mise à jour (' + j.version + ')…'};
            try{ b = await UPD.download({url: j.url, version: j.version, checksum: j.checksum || ''}); }
            catch(e){ throw new Error('téléchargement : ' + (e && e.message || e)); }
          }
          await UPD.next({id: b.id});      // utilisée à la prochaine ouverture
          ready = b; banner();
          window.appUpdState = {msg: '🔄 Mise à jour prête', ok: true};
        }
      }catch(e){ window.appUpdState = {msg: '❌ ' + String(e && e.message || e).slice(0, 220)}; }
      busy = false;
    }
    try{ UPD.addListener('downloadFailed', e => { window.appUpdState = {msg: '❌ Téléchargement échoué (' + (e && e.version || '') + ')'}; }); }catch(e){}
    try{ UPD.addListener('updateFailed', e => { window.appUpdState = {msg: '❌ La mise à jour n\'a pas démarré — retour à la version précédente'}; }); }catch(e){}
    window.checkAppUpdate = async () => {
      await checkUpdate(true);
      if(ready) UPD.set({id: ready.id}).catch(() => location.reload());   // appliquer tout de suite
      return window.appUpdState;
    };
    setTimeout(() => checkUpdate(true), 3000);
    document.addEventListener('visibilitychange', () => { if(!document.hidden) checkUpdate(false); });
  }
  try{ if(localStorage.getItem('notifPref') === null) localStorage.setItem('notifPref', 'on'); }catch(e){}

  // canal « Atelier Stock » : son + vibration + bandeau en haut de l'écran
  const CH = {id: 'atelier', name: 'Atelier Stock', description: 'Commandes, ruptures, Ne répond pas', importance: 5, visibility: 1, vibration: true, lights: true, lightColor: '#BC4FA0'};
  try{ (PN || LN).createChannel(CH).catch(() => {}); }catch(e){}
  // 🛒 commandes du site : catégorie à part, avec son spécial si l'APK contient le fichier (≥ 1.0.10)
  window.siteChannel = (async () => {
    try{
      let build = 0; try{ build = Number((await P.App.getInfo()).build) || 0; }catch(e){}
      const son = build >= 110, id = son ? 'site_son' : 'site';
      await (PN || LN).createChannel({id, name: '🛒 Commandes du site', description: 'Nouvelles commandes passées sur aavetements.com', importance: 5, visibility: 1, vibration: true, lights: true, lightColor: '#1F8A4C', ...(son ? {sound: 'site_commande.wav'} : {})});
      if(son) (PN || LN).deleteChannel({id: 'site'}).catch(() => {});   // l'ancienne catégorie sans son spécial
      return id;
    }catch(e){ return ''; }
  })();

  /* ---------- nouvelle version de l'APK (code Android) : proposer de l'installer ---------- */
  setTimeout(async () => {
    try{
      if(!P.App || !P.CapacitorHttp) return;
      const info = await P.App.getInfo();
      const r = await P.CapacitorHttp.get({url: 'https://github.com/addasassi/AA-inventaire-/releases/download/apk/v.json?t=' + Date.now(), responseType: 'json'});
      const j = typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
      const mine = Number(info.build) || 0;
      if(!j || !(Number(j.build) > mine)) return;
      const k = 'apkAsk' + j.build;
      if(Date.now() - Number(localStorage.getItem(k) || 0) < 12 * 3600 * 1000) return;
      localStorage.setItem(k, String(Date.now()));
      const bar = document.createElement('div');
      bar.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(14px + env(safe-area-inset-bottom));z-index:99998;display:flex;align-items:center;gap:10px;padding:12px 12px 12px 16px;border-radius:16px;background:linear-gradient(135deg,#7b2ff7,#f107a3);color:#fff;box-shadow:0 10px 30px rgba(0,0,0,.35);font-family:inherit;';
      bar.innerHTML = '<div style="flex:1;font-size:14px;font-weight:800;line-height:1.3">📲 Nouvelle version de l\'application<small style="display:block;font-weight:600;font-size:12px;opacity:.9">Version ' + (j.version || '') + ' — plus rapide, notifications améliorées</small></div>'
        + '<button style="border:0;border-radius:12px;background:#fff;color:#7b2ff7;font-weight:800;font-size:14px;padding:11px 14px;font-family:inherit">Installer</button><button style="border:0;background:transparent;color:#fff;font-size:18px;opacity:.7">✕</button>';
      document.body.appendChild(bar);
      const [go, x] = bar.querySelectorAll('button');
      go.onclick = () => { window.open('https://github.com/addasassi/AA-inventaire-/releases/download/apk/AtelierStock.apk', '_system'); bar.remove(); };
      x.onclick = () => bar.remove();
    }catch(e){}
  }, 6000);

  /* ---------- notifications locales (remplacent new Notification / reg.showNotification) ---------- */
  const idOf = s => { let h = 2166136261; s = String(s); for(let i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 1) || 1; };
  function localNotify(title, o){
    o = o || {};
    if(!LN) return Promise.resolve();
    // 🔔 le relais envoie déjà ces alertes à ce téléphone (même app ouverte) → une seule notification, pas de doublon
    if(window.pushOn && /^(rupture-|order-|nrp$|sponsor-)/.test(String(o.tag || ''))) return Promise.resolve();
    return LN.schedule({notifications: [{id: idOf(o.tag || (title + Date.now())), title: String(title || 'Atelier Stock'), body: String(o.body || ''),
      channelId: 'atelier', smallIcon: 'ic_stat_notify', iconColor: '#BC4FA0', extra: {tag: o.tag || ''}}]}).catch(() => {});
  }
  let perm = 'default';
  const map = s => s === 'granted' ? 'granted' : s === 'denied' ? 'denied' : 'default';
  if(LN) LN.checkPermissions().then(r => { perm = map(r.display); }).catch(() => {});
  function NativeNotification(title, opts){ localNotify(title, opts); this.close = () => {}; this.addEventListener = () => {}; }
  Object.defineProperty(NativeNotification, 'permission', {get: () => perm});
  NativeNotification.requestPermission = async (cb) => {
    try{ if(LN) perm = map((await LN.requestPermissions()).display); }catch(e){}
    if(typeof cb === 'function') cb(perm);
    return perm;
  };
  window.Notification = NativeNotification;

  /* ---------- pas de service worker dans l'APK (les fichiers viennent directement du site) ---------- */
  const fakeReg = {showNotification: localNotify, getNotifications: () => Promise.resolve([]), update: () => Promise.resolve(), unregister: () => Promise.resolve(true), active: null, pushManager: null};
  try{ const real = navigator.serviceWorker; if(real && real.getRegistrations) real.getRegistrations().then(rs => rs.forEach(r => r.unregister())).catch(() => {}); }catch(e){}
  try{
    Object.defineProperty(navigator, 'serviceWorker', {configurable: true, value: {
      register: () => Promise.resolve(fakeReg), ready: Promise.resolve(fakeReg), getRegistration: () => Promise.resolve(fakeReg),
      getRegistrations: () => Promise.resolve([]), controller: null, addEventListener(){}, removeEventListener(){}}});
  }catch(e){}

  /* ---------- fichiers : enregistrer / partager (remplace les téléchargements et navigator.share) ---------- */
  const b64 = blob => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = ko; r.readAsDataURL(blob); });
  const safe = n => String(n || 'fichier').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 120);
  async function toCacheFile(blob, name){
    const r = await P.Filesystem.writeFile({path: Date.now().toString(36) + '-' + safe(name), data: await b64(blob), directory: 'CACHE'});
    return r.uri;
  }
  async function shareFiles(files, title, text){
    const uris = [];
    for(const f of files) uris.push(await toCacheFile(f, f.name));
    await P.Share.share({title: title || (files[0] && files[0].name) || 'Atelier Stock', text: text || undefined, files: uris, dialogTitle: 'Enregistrer ou envoyer'});
  }
  const EXT = {'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4',
    'application/pdf': 'pdf', 'text/csv': 'csv', 'application/json': 'json', 'application/zip': 'zip', 'text/plain': 'txt'};
  const MIME = Object.fromEntries(Object.entries(EXT).map(([m, e]) => [e, m]));
  let saved = 0, savedWhere = '', savedTimer = null;
  let savedFolder = '';
  function savedToast(where, folder){
    saved++; savedWhere = where; savedFolder = folder || '';
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => {
      const msg = '✅ ' + (saved > 1 ? saved + ' fichiers enregistrés' : 'Enregistré') + (savedWhere === 'gallery' ? ' dans la Galerie' + (savedFolder ? ' (dossier ' + savedFolder + ')' : '') : ' dans Téléchargements');
      if(typeof window.toast === 'function') window.toast(msg); else localNotify('Atelier Stock', {body: msg, tag: 'saved'});
      saved = 0;
    }, 600);
  }
  // téléchargement direct (Galerie / Téléchargements) ; sinon, menu « Partager »
  async function saveUrl(url, name, folder){
    try{
      let blob;
      try{ blob = await (await fetch(url)).blob(); }
      catch(e){ if(/^https?:/.test(url)){ window.open(url, '_system'); return; } throw e; }
      let n = safe(name), ext = (n.match(/\.([a-z0-9]{2,5})$/i) || [])[1];
      const mime = blob.type || MIME[String(ext).toLowerCase()] || 'application/octet-stream';
      if(!ext && EXT[mime]) n += '.' + EXT[mime];
      if(P.Saver){
        try{ const r = await P.Saver.save({data: await b64(blob), name: n, mime, folder: folder || ''}); savedToast(r && r.where, folder); return; }catch(e){}
      }
      await shareFiles([new File([blob], n, {type: mime})], n);
    }catch(e){ if(!/cancel/i.test(String(e && e.message))) alert('Fichier non enregistré : ' + (e && e.message || e)); }
  }
  // les liens blob: sont souvent supprimés juste après le clic → on les garde 1 minute
  const revoke = URL.revokeObjectURL.bind(URL);
  URL.revokeObjectURL = u => setTimeout(() => revoke(u), 60000);
  const isFileLink = a => a && a.hasAttribute && a.hasAttribute('download') && /^(blob:|data:|https?:)/.test(a.href || '');
  document.addEventListener('click', e => {
    const a = e.target && e.target.closest && e.target.closest('a');
    if(isFileLink(a)){ e.preventDefault(); e.stopPropagation(); saveUrl(a.href, a.getAttribute('download') || 'fichier', a.dataset.folder); }
  }, true);
  const aClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function(){ if(isFileLink(this)){ saveUrl(this.href, this.getAttribute('download') || 'fichier', this.dataset.folder); return; } return aClick.call(this); };
  if(P.Share){
    navigator.canShare = d => !!d && (!!d.files || !!d.text || !!d.url || !!d.title);
    navigator.share = async d => {
      d = d || {};
      try{
        if(d.files && d.files.length) return await shareFiles(d.files, d.title, [d.text, d.url].filter(Boolean).join('\n'));
        return await P.Share.share({title: d.title, text: d.text, url: d.url, dialogTitle: 'Partager'});
      }catch(e){ const err = new Error(String(e && e.message || e)); err.name = /cancel/i.test(err.message) ? 'AbortError' : 'Error'; throw err; }
    };
  }

  /* ---------- impression (étiquettes, bordereaux ZR) ---------- */
  if(P.Printer){
    window.print = () => { P.Printer.print({name: document.title || 'Atelier Stock'}).catch(() => {}); };
    // window.open('') + document.write(...) + print() → on imprime ce HTML directement
    const wOpen = window.open.bind(window);
    window.open = function(url, target, feat){
      if(url && url !== 'about:blank') return wOpen(url, target, feat);
      let html = '';
      const doc = {write: s => { html += s; }, writeln: s => { html += s + '\n'; }, open(){ html = ''; }, title: '',
        close(){ const h = html.replace(/onload="[^"]*print\(\)[^"]*"/i, ''); P.Printer.printHtml({html: h, base: location.href}).catch(() => {}); }};
      return {document: doc, print(){}, close(){}, focus(){}, closed: false};
    };
  }

  // touche / geste « retour » du téléphone
  // (même logique que dans le navigateur : menu, fenêtre, page précédente, Accueil, « Appuyez encore pour quitter »)
  if(P.App) P.App.addListener('backButton', () => {
    let r = 'exit';
    try{ if(typeof window.appOnBack === 'function') r = window.appOnBack(); }catch(e){}
    if(r === 'exit') P.App.minimizeApp();
  });
})();
