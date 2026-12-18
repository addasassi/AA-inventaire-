// Prépare les fichiers de l'app pour les mettre DANS l'APK (démarrage instantané, même sans Internet).
//   node apk/bundle.mjs <dossier de sortie> [version]
// - copie les fichiers du site (index.html, scripts, icônes, données)
// - télécharge Firebase et les polices Google pour qu'ils soient dans l'app (plus d'attente réseau au démarrage)
// - écrit bundle-version.js (version de ce paquet) : l'app compare avec la dernière publiée et se met à jour seule
// Utilisé par apk/build.sh (APK) et .github/workflows/web-bundle.yml (mises à jour sans réinstaller l'APK).
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, 'apk', 'www'));
const VERSION = process.argv[3] || new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
const UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';

fs.rmSync(OUT, {recursive: true, force: true});
fs.mkdirSync(OUT, {recursive: true});

// 1) fichiers du site (racine du dépôt)
const KEEP = /\.(html|js|json|png|jpg|jpeg|webp|svg|ico|css)$/i;
const SKIP = new Set(['package.json', 'package-lock.json', 'sw.js']);
for(const f of fs.readdirSync(ROOT)){
  const p = path.join(ROOT, f);
  if(fs.statSync(p).isFile() && KEEP.test(f) && !SKIP.has(f)) fs.copyFileSync(p, path.join(OUT, f));
}
// page affichée si quelque chose ne charge pas (gardée de l'ancienne version)
const off = path.join(ROOT, 'apk', 'offline.html');
if(fs.existsSync(off)) fs.copyFileSync(off, path.join(OUT, 'offline.html'));

async function get(url, binary){
  for(let i = 0; i < 3; i++){
    try{
      const r = await fetch(url, {headers: {'User-Agent': UA}});
      if(!r.ok) throw new Error(r.status + ' ' + url);
      return binary ? Buffer.from(await r.arrayBuffer()) : await r.text();
    }catch(e){ if(i === 2) throw e; await new Promise(ok => setTimeout(ok, 1500)); }
  }
}

let html = fs.readFileSync(path.join(OUT, 'index.html'), 'utf8');
fs.mkdirSync(path.join(OUT, 'vendor'), {recursive: true});

// 2) Firebase dans l'app
for(const m of html.matchAll(/<script src="(https:\/\/www\.gstatic\.com\/firebasejs\/[^"]+\/([a-z-]+\.js))"><\/script>/g)){
  fs.writeFileSync(path.join(OUT, 'vendor', m[2]), await get(m[1]));
  html = html.replace(m[1], 'vendor/' + m[2]);
  console.log('✔ ' + m[2]);
}

// 3) polices Google dans l'app (sinon la page attend Internet avant de s'afficher)
const fontLink = html.match(/<link href="(https:\/\/fonts\.googleapis\.com\/css2[^"]+)" rel="stylesheet">/);
if(fontLink){
  try{
    let css = await get(fontLink[1].replace(/&amp;/g, '&'));
    fs.mkdirSync(path.join(OUT, 'vendor', 'fonts'), {recursive: true});
    let n = 0;
    for(const u of [...new Set(css.match(/https:\/\/fonts\.gstatic\.com\/[^)]+/g) || [])]){
      const name = 'f' + (n++) + path.extname(new URL(u).pathname);
      fs.writeFileSync(path.join(OUT, 'vendor', 'fonts', name), await get(u, true));
      css = css.split(u).join('fonts/' + name);
    }
    fs.writeFileSync(path.join(OUT, 'vendor', 'fonts.css'), css);
    html = html.replace(fontLink[0], '<link href="vendor/fonts.css" rel="stylesheet">').replace('<link rel="preconnect" href="https://fonts.googleapis.com">', '');
    console.log('✔ polices (' + n + ' fichiers)');
  }catch(e){ console.log('⚠️ polices non intégrées : ' + e.message); }
}

// 4) version de ce paquet (lue par native.js pour la mise à jour automatique)
fs.writeFileSync(path.join(OUT, 'bundle-version.js'), `window.APP_WEB_VERSION = ${JSON.stringify(VERSION)};\n`);
html = html.replace('<script src="native.js"></script>', '<script src="bundle-version.js"></script>\n<script src="native.js"></script>');
if(!html.includes('bundle-version.js')) throw new Error('native.js introuvable dans index.html');

fs.writeFileSync(path.join(OUT, 'index.html'), html);
console.log('Paquet de l\'app : ' + OUT + ' — version ' + VERSION);
