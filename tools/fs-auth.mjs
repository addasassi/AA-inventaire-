// 🔐 Accès Firestore pour les robots GitHub : jeton OIDC de GitHub → relais → jeton Firebase (rôle « service »).
// Aucun secret stocké. Le workflow doit avoir « permissions: id-token: write ».
const RELAY = 'https://atelier-zr.mohammedsassiadda.workers.dev';
const {ACTIONS_ID_TOKEN_REQUEST_URL: U, ACTIONS_ID_TOKEN_REQUEST_TOKEN: T} = process.env;
if(U && T){
  const gh = await (await fetch(U + '&audience=atelier-zr', {headers: {Authorization: 'Bearer ' + T}})).json();
  const r = await (await fetch(RELAY + '/auth/github', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({token: gh.value})})).json();
  if(!r.ok) throw new Error('Connexion Firestore refusée : ' + r.error);
  const raw = globalThis.fetch;
  globalThis.fetch = (u, init = {}) => String(u).startsWith('https://firestore.googleapis.com/') || String(u).startsWith(RELAY + '/')
    ? raw(u, {...init, headers: {...(init.headers || {}), Authorization: 'Bearer ' + r.idToken}}) : raw(u, init);
  console.log('🔐 Firestore : connecté (robot GitHub)');
}else console.log('⚠️ pas de jeton GitHub (id-token: write manquant ?) — accès anonyme');
