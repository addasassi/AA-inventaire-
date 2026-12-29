/* ============================================================
   🔔 Abonnement aux notifications PUSH : le téléphone reçoit les ruptures, nouvelles commandes
   et « Ne répond pas 2/3 / Annulée » même quand l'app est fermée ou en arrière-plan.
   Le relais (Cloudflare) envoie le réveil, sw.js affiche la notification.
   ============================================================ */
(function(){
  const API = 'https://atelier-zr.mohammedsassiadda.workers.dev';
  const u8 = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); s += '='.repeat((4 - s.length % 4) % 4); const b = atob(s); return Uint8Array.from(b, c => c.charCodeAt(0)); };
  const same = (a, b) => { if(!a || !b) return false; a = new Uint8Array(a); if(a.length !== b.length) return false; for(let i = 0; i < a.length; i++) if(a[i] !== b[i]) return false; return true; };
  const get = k => { try{ return localStorage.getItem(k); }catch(e){ return null; } };
  const set = (k, v) => { try{ localStorage.setItem(k, v); }catch(e){} };
  let running = false;

  let subscribe = async function(test){
    if(running) return;
    if(!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return;
    if(Notification.permission !== 'granted' || get('notifPref') !== 'on') { window.pushOn = false; return; }
    running = true;
    try{
      const reg = await navigator.serviceWorker.ready;
      const {key} = await (await fetch(API + '/push/key', {cache: 'no-store'})).json();
      const appKey = u8(key);
      let sub = await reg.pushManager.getSubscription();
      if(sub && !same(sub.options && sub.options.applicationServerKey, appKey)){ try{ await sub.unsubscribe(); }catch(e){} sub = null; }
      const fresh = !sub;
      if(!sub) sub = await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: appKey});
      const user = (typeof currentUser !== 'undefined' && currentUser && currentUser.name) || '';
      const stale = Date.now() - Number(get('pushAt') || 0) > 3 * 86400000;
      if(fresh || test || stale || get('pushEp') !== sub.endpoint || get('pushUser') !== user){
        const r = await fetch(API + '/push/sub', {method: 'POST', headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({endpoint: sub.endpoint, user, test: !!(fresh || test)})});
        if(r.ok){ set('pushEp', sub.endpoint); set('pushUser', user); set('pushAt', String(Date.now())); }
      }
      window.pushOn = true;   // l'app n'affiche plus ses propres notifications (le push le fait) → pas de doublon
    }catch(e){ window.pushOn = false; }
    running = false;
  };
  /* 📱 APK (Capacitor) : vraies notifications Android (Firebase Cloud Messaging), affichées par le
     téléphone lui-même → instantanées et même quand l'app est fermée */
  let nativeReady = false, nativeTest = false;
  async function nativeSubscribe(test){
    const PN = window.Capacitor.Plugins.PushNotifications;
    if(!PN) return;
    if(get('notifPref') !== 'on'){ window.pushOn = false; return; }
    if(running) return;
    running = true;
    try{
      let p = await PN.checkPermissions();
      if(p.receive === 'prompt' || p.receive === 'prompt-with-rationale') p = await PN.requestPermissions();
      if(p.receive !== 'granted'){ window.pushOn = false; running = false; return; }
      if(!nativeReady){
        nativeReady = true;
        await PN.addListener('registration', async t => {
          const user = (typeof currentUser !== 'undefined' && currentUser && currentUser.name) || '';
          const stale = Date.now() - Number(get('pushAt') || 0) > 3 * 86400000;
          const fresh = get('pushFcm') !== t.value;
          const chan = (await window.siteChannel) || '', newChan = !!chan && get('pushChan') !== chan;   // 🛒 catégorie « Commandes du site »
          if(!(fresh || nativeTest || stale || newChan || get('pushUser') !== user)) return;
          try{
            const r = await fetch(API + '/push/sub', {method: 'POST', headers: {'Content-Type': 'application/json'},
              body: JSON.stringify({fcm: t.value, user, chan, siteTest: newChan || nativeTest, test: !!(fresh || nativeTest)})});
            if(r.ok){ set('pushFcm', t.value); set('pushChan', chan); set('pushUser', user); set('pushAt', String(Date.now())); }
          }catch(e){}
          nativeTest = false;
        });
        await PN.addListener('registrationError', () => { window.pushOn = false; });
      }
      nativeTest = nativeTest || !!test;
      await PN.register();
      window.pushOn = true;   // le téléphone affiche les notifications du relais (même app ouverte) → l'app n'en ajoute pas
    }catch(e){ window.pushOn = false; }
    running = false;
  }
  if(window.isNativeApp){ subscribe = nativeSubscribe; }
  window.pushSubscribe = subscribe;
  /* 🔔 demande au relais d'envoyer TOUT DE SUITE (sans attendre son passage de chaque minute) */
  let nowT = null;
  window.pushNow = () => { clearTimeout(nowT); nowT = setTimeout(() => { fetch(API + '/push/now', {method: 'POST', keepalive: true}).catch(() => {}); }, 400); };
  /* l'app (ouverte) vient d'afficher elle-même une notification avec son son → le push du relais
     pour le même type (rupture / commande / nrp), qui arrive jusqu'à 1 minute après, n'est pas répété ici */
  window.pushMute = async (kind) => {
    try{
      const c = await caches.open('atelier-push');
      let m = {}; const h = await c.match('/mute'); if(h) m = await h.json();
      m[kind] = Date.now() + 90 * 1000;
      await c.put('/mute', new Response(JSON.stringify(m), {headers: {'Content-Type': 'application/json'}}));
    }catch(e){}
  };

  /* 🔍 Diagnostic : pourquoi les notifications n'arrivent pas quand l'app est fermée ? */
  window.pushDiagnose = async () => {
    const box = document.getElementById('notif-diag'); if(!box) return;
    const P = (window.Capacitor && window.Capacitor.Plugins) || {};
    const line = (ok, txt, fix) => `<div style="display:flex;gap:8px;align-items:flex-start;margin:6px 0;"><span>${ok === null ? '⏳' : ok ? '✅' : '❌'}</span><span style="flex:1">${txt}${fix ? `<br><small style="opacity:.8">${fix}</small>` : ''}</span></div>`;
    box.style.display = 'block';
    box.innerHTML = line(null, 'Vérification en cours…');
    const rows = [];
    if(!window.isNativeApp){ box.innerHTML = line(false, 'Ce test est pour l\'application Android (APK).', 'Dans le navigateur, les notifications marchent seulement si le navigateur reste ouvert.'); return; }
    // 1) autorisation Android
    let perm = 'prompt';
    try{ const PN = P.PushNotifications; let p = await PN.checkPermissions(); if(p.receive !== 'granted') p = await PN.requestPermissions(); perm = p.receive; }catch(e){}
    rows.push(line(perm === 'granted', 'Autorisation des notifications', perm === 'granted' ? '' : 'Paramètres du téléphone → Applications → Atelier Stock → Notifications → Autoriser.'));
    // 2) batterie
    let pw = null;
    try{ if(P.Power) pw = await P.Power.status(); }catch(e){}
    if(pw) rows.push(line(pw.ignoring, 'App autorisée à fonctionner en arrière-plan (batterie)', pw.ignoring ? '' : '<a href="#" onclick="Capacitor.Plugins.Power.request();return false;" style="font-weight:800">👉 Appuyez ici et choisissez « Autoriser »</a>'
      + (/xiaomi|redmi|poco|oppo|oneplus|realme|vivo|huawei|honor|infinix|tecno|itel|samsung/.test(pw.brand || '') ? '<br>Sur ce téléphone, activez aussi « Démarrage automatique » : <a href="#" onclick="Capacitor.Plugins.Power.openSettings();return false;" style="font-weight:800">ouvrir les paramètres de l\'app</a>' : '')));
    else rows.push(line(false, 'Réglage batterie non disponible', 'Installez la dernière version de l\'APK (page Releases « apk »).'));
    // 3) relais + Firebase
    if(perm === 'granted') await nativeSubscribe(true);   // ré-enregistre ce téléphone + envoie une notification de test
    await new Promise(ok => setTimeout(ok, 2500));
    let d = null;
    try{ d = await (await fetch(API + '/push/diag?fcm=' + encodeURIComponent(get('pushFcm') || ''), {cache: 'no-store'})).json(); }catch(e){}
    if(!d) rows.push(line(false, 'Relais des notifications injoignable', 'Vérifiez Internet, puis réessayez.'));
    else{
      rows.push(line(d.fcmKey, 'Clé Firebase dans le relais (Cloudflare)', d.fcmKey ? '' : 'Il manque le secret <b>FCM_SA</b> dans Cloudflare → atelier-zr → Settings → Variables and Secrets. Sans lui, rien ne peut arriver app fermée.'));
      if(d.fcmKey) rows.push(line(d.auth === 'ok', 'Connexion à Firebase', d.auth === 'ok' ? '' : 'Erreur : ' + d.auth));
      rows.push(line(!!d.thisPhone, 'Ce téléphone est enregistré', d.thisPhone ? (d.subs + ' téléphone(s) enregistré(s) au total') : 'Fermez et rouvrez l\'app, puis refaites le test.'));
      const cronAge = d.cron ? Math.round((Date.now() - Date.parse(d.cron)) / 60000) : null;
      rows.push(line(cronAge !== null && cronAge <= 3, 'Le relais vérifie chaque minute', cronAge === null ? 'Aucun passage enregistré.' : 'Dernier passage il y a ' + cronAge + ' min.'));
      if(d.photos){ const j = new Date(Date.now() + 3600000).toISOString(), auj = String(d.photos.last).slice(0, 10) === j.slice(0, 10), tot = j.slice(11, 16) < '06:00';
        rows.push(line(auj || (tot ? null : false), 'Photos du jour (6:00)', d.photos.at ? 'Dernier envoi : ' + new Date(d.photos.at).toLocaleString('fr-FR', {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'}) : 'Jamais envoyée.')); }
      if(d.last && d.last.at) rows.push(line(!d.last.error && d.last.ok > 0, 'Dernier envoi', d.last.ok + ' envoyée(s), ' + d.last.fail + ' échec(s)' + (d.last.error ? '<br>' + String(d.last.error).replace(/</g, '&lt;') : '')));
    }
    rows.push('<div style="margin-top:8px;font-size:12.5px;opacity:.85;">Si tout est ✅, une notification « ✅ Notifications activées » vient d\'arriver. Fermez l\'app : les prochaines arriveront quand même.</div>');
    box.innerHTML = rows.join('');
  };
  // une fois : demander l'autorisation batterie (sinon Android retarde les notifications app fermée)
  if(window.isNativeApp) setTimeout(async () => {
    try{
      const Pw = window.Capacitor.Plugins.Power;
      if(!Pw || get('powerAsked')) return;
      const s = await Pw.status();
      if(!s.ignoring){ set('powerAsked', '1'); Pw.request(); }
    }catch(e){}
  }, 8000);

  /* ---------- 📸 Photos du jour : un toucher sur la notification → on remplace les photos de la galerie ---------- */
  /* Catégorie par catégorie : on prépare d'abord les nouvelles photos, on supprime les anciennes de CE dossier
     seulement quand les nouvelles sont prêtes, puis on attend chaque enregistrement (avec réessai). */
  async function dailyPhotos(){
    if(window._dailyRun) return; window._dailyRun = true;
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(20,10,16,.72);display:flex;align-items:center;justify-content:center;padding:20px;';
    ov.innerHTML = '<div style="background:var(--card,#fff);border-radius:22px;padding:22px;max-width:340px;width:100%;text-align:center;box-shadow:0 20px 50px rgba(0,0,0,.4)"><div style="font-size:40px">📸</div><h3 style="margin:6px 0 4px">Photos du jour</h3><div id="dp-step" style="font-weight:700;margin:8px 0;white-space:pre-line"></div><div id="dp-prog" style="font-size:22px;font-weight:900;color:#7b2ff7"></div><button id="dp-ok" style="display:none;margin-top:14px;border:0;border-radius:12px;padding:12px 20px;font-weight:800;background:#3a2632;color:#fff">OK</button></div>';
    document.body.appendChild(ov);
    const step = t => { ov.querySelector('#dp-step').textContent = t; };
    const prog = ov.querySelector('#dp-prog');
    const wait = ms => new Promise(r => setTimeout(r, ms));
    try{
      const S = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Saver;
      if(!S || !S.save) throw new Error('Installez la dernière version de l\'APK');
      step('⏳ Chargement du stock…');
      for(let i = 0; i < 60 && !(products.length && productsSynced); i++) await wait(500);
      if(!products.length || !productsSynced) throw new Error('Pas de connexion — aucune photo supprimée. Réessayez avec Internet.');
      // la liste des catégories peut arriver après les produits : on ajoute celles trouvées dans les produits
      const cats = [...new Set([...CATS, ...products.map(p => p.cat).filter(Boolean)])];
      const folder = c => String(c).replace(/[\\/:*?"<>|]+/g, ' ').trim();   // même règle que SaverPlugin
      const allDirs = [...cats.map(folder), 'Collages'];
      const clean = async keepDirs => { try{ return (await S.cleanAtelier({keep: ['Bureaux ZR', ...keepDirs.map(d => d + '/')]})).deleted || 0; }catch(e){ return 0; } };
      const b64 = blob => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = ko; r.readAsDataURL(blob); });
      const save = async (f, dir) => {
        const data = await b64(f);
        for(let t = 0; t < 3; t++){
          try{ await S.save({data, name: f.name, mime: 'image/jpeg', folder: dir}); return true; }catch(e){ await wait(400 * (t + 1)); }
        }
        return false;
      };
      const stamp = new Date().toISOString().slice(5, 16).replace(/[-T:]/g, '');
      const bad = [];
      let del = 0, nPh = 0, nCo = 0;
      const withStock = cats.filter(c => availablePhotos(c, false).length);
      if(!withStock.length) throw new Error('Aucune photo disponible (stock à 0) — rien supprimé');
      // dossiers des catégories sans stock (ou supprimées) : plus rien à montrer
      del += await clean([...withStock.map(folder), 'Collages']);
      for(const cat of withStock){
        const list = availablePhotos(cat, false), files = [];
        step('🖼️ ' + cat + '…');
        prefetchFull(list.map(x => x.obj), 4);
        for(let i = 0; i < list.length; i++){
          prog.textContent = (i + 1) + '/' + list.length;
          for(let t = 0; t < 2; t++){
            try{ files.push(await priceImageFile(await fullImg(list[i].obj), list[i].price, folder(cat) + '-' + stamp + '-' + String(i + 1).padStart(2, '0'))); break; }catch(e){ await wait(300); }
          }
        }
        if(!files.length){ bad.push(cat + ' : anciennes photos gardées'); continue; }
        del += await clean(allDirs.filter(d => d !== folder(cat)));
        let ok = 0;
        for(const f of files) if(await save(f, folder(cat))) ok++;
        nPh += ok;
        if(ok < list.length) bad.push(cat + ' : ' + ok + '/' + list.length);
      }
      step('🧩 Collages…'); prog.textContent = '';
      if(window.prepareCollages){
        await window.prepareCollages(withStock, prog);
        const files = shareQueue.slice(); shareQueue = []; showShareNext();
        if(files.length){
          del += await clean(allDirs.filter(d => d !== 'Collages'));
          for(const f of files) if(await save(f, 'Collages')) nCo++;
        }
        if(!files.length || nCo < files.length) bad.push('Collages : ' + nCo + '/' + files.length);
      }
      step((bad.length ? '⚠️ Terminé avec des manques' : '✅ Terminé') + ' : ' + del + ' anciennes supprimées, ' + nPh + ' photos + ' + nCo + ' collages enregistrés'
        + (bad.length ? '\n' + bad.join('\n') : ''));
    }catch(e){ step('❌ ' + (e && e.message || e)); }
    prog.textContent = '';
    window._dailyRun = false;
    const ok = ov.querySelector('#dp-ok'); ok.style.display = ''; ok.onclick = () => ov.remove();
  }
  window.dailyPhotos = dailyPhotos;
  // bouton « 🔄 Photos du jour » (page Catégories) : confirmation, car les anciennes photos sont remplacées
  window.dailyPhotosAsk = () => {
    if(window._dailyRun) return;
    if(confirm('Remplacer les photos Atelier Stock de la galerie par celles disponibles maintenant ?\n\nGardez l\'app ouverte jusqu\'à la fin.')) dailyPhotos();
  };
  if(window.isNativeApp){
    try{
      const PN = window.Capacitor.Plugins.PushNotifications;
      PN.addListener('pushNotificationActionPerformed', a => {
        const d = (a && a.notification && a.notification.data) || {};
        if(d.kind === 'photos') setTimeout(dailyPhotos, 800);
        if(d.kind === 'tgrup' && window.tgOrders) setTimeout(() => window.tgOrders.home(), 1200);
        if(d.kind === 'site' && window.openSiteOrder) window.openSiteOrder(/^o-/.test(d.id || '') ? String(d.id).slice(2) : '');   // « ex-… » = exemple, pas de commande
      });
      // app ouverte : le module Android affiche déjà la notification reçue (presentationOptions « alert ») → ne pas la refaire ici (doublon)
      // app ouverte au moment de l'heure : bandeau pour lancer
      PN.addListener('pushNotificationReceived', n => {
        const d = (n && n.data) || {};
        if(d.kind !== 'photos' || document.getElementById('dp-bar')) return;
        const b = document.createElement('div'); b.id = 'dp-bar';
        b.style.cssText = 'position:fixed;left:12px;right:12px;top:calc(12px + env(safe-area-inset-top));z-index:99998;display:flex;gap:10px;align-items:center;padding:12px 14px;border-radius:16px;background:linear-gradient(135deg,#7b2ff7,#f107a3);color:#fff;font-weight:800;box-shadow:0 10px 30px rgba(0,0,0,.35)';
        b.innerHTML = '<span style="flex:1">📸 Photos du jour</span><button style="border:0;border-radius:10px;padding:9px 14px;font-weight:800;background:#fff;color:#7b2ff7">Lancer</button><button style="border:0;background:transparent;color:#fff;font-size:18px">✕</button>';
        document.body.appendChild(b);
        const [go, x] = b.querySelectorAll('button');
        go.onclick = () => { b.remove(); dailyPhotos(); }; x.onclick = () => b.remove();
      });
    }catch(e){}
  }

  // au démarrage, après la connexion, et quand on active les notifications
  setTimeout(() => subscribe(false), 4000);
  // téléphone enregistré avant la connexion (nom vide) : on le ré-enregistre avec le nom de l'utilisateur
  setInterval(() => {
    const u = (typeof currentUser !== 'undefined' && currentUser && currentUser.name) || '';
    if(u && get('pushUser') !== u) subscribe(false);
  }, 15000);
  document.addEventListener('visibilitychange', () => { if(!document.hidden) subscribe(false); });
  document.addEventListener('change', e => { if(e.target && e.target.id === 'notif-toggle' && e.target.checked) setTimeout(() => subscribe(true), 1500); }, true);
})();
