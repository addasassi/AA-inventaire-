/* =====================================================================
   Outils d'une catégorie en tuiles colorées (même style que la page des catégories).
   Les boutons d'origine restent (cachés) : chaque tuile les déclenche, et la
   progression (« ⏳ 3/12… ») s'affiche sous le titre de la tuile.
   ===================================================================== */
(function(){
  const row = document.querySelector('#catProducts .cat-header-row');
  if(!row) return;
  const TOOLS = [
    {id: 'btn-share-available', cls: 'qa-photos', ico: '📸', title: 'Photos', sub: 'Dispo avec prix'},
    {id: 'btn-collage-cat', cls: 'qa-collage', ico: '🧩', title: 'Collage', sub: 'Numéroté + prix'},
    {id: 'btn-download-cat-photos', cls: 'qa-packs', ico: '⬇️', title: 'Télécharger', sub: 'Toutes les photos'},
    {id: 'btn-print-cat-barcodes', cls: 'qa-out', ico: '🖨️', title: 'Code-barre', sub: 'Imprimer'}
  ];
  const st = document.createElement('style');
  st.textContent = `
  #catProducts .cat-header-row{display:block;}
  #catProducts .cat-header-row > .btn-primary, #catProducts .cat-header-row > .btn-secondary{display:none !important;}
  #btn-back-cats{display:inline-flex;align-items:center;gap:6px;background:var(--card,#fff);border:1px solid var(--line,#ddd);border-radius:999px;
    padding:9px 16px;font-weight:800;font-size:14px;color:var(--plum,#3a2632);text-decoration:none;margin:0 0 14px;box-shadow:0 2px 8px rgba(0,0,0,.06);}
  .ct-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:0 0 16px;}
  .ct-grid .qa-tile{min-height:0;padding:10px 4px 9px;border-radius:16px;align-items:center;text-align:center;gap:0;}
  .ct-grid .qa-tile::before{display:none;}
  .ct-grid .qa-tile::after{width:50px;height:50px;right:-18px;bottom:-18px;}
  .ct-grid .qa-ico{width:36px;height:36px;border-radius:12px;font-size:19px;margin:0 0 6px;}
  .ct-grid .qa-title{font-size:11.5px;line-height:1.15;letter-spacing:0;white-space:nowrap;}
  .ct-grid .qa-sub{display:none;font-size:10px;margin-top:2px;white-space:nowrap;}
  .ct-grid .qa-tile.busy .qa-sub{display:block;}
  #catProductsTitle{font-size:20px;font-weight:800;}`;
  document.head.appendChild(st);

  const grid = document.createElement('div');
  grid.className = 'ct-grid';
  row.appendChild(grid);

  function build(){
    TOOLS.forEach(t=>{
      const orig = document.getElementById(t.id);
      if(!orig || grid.querySelector('[data-for="' + t.id + '"]')) return;
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'qa-tile ' + t.cls; b.dataset.for = t.id;
      b.innerHTML = `<span class="qa-ico">${t.ico}</span><span class="qa-title">${t.title}</span><span class="qa-sub">${t.sub}</span>`;
      b.onclick = ()=> orig.click();
      // progression du bouton d'origine → sous-titre de la tuile
      const sub = b.querySelector('.qa-sub'), label = orig.textContent;
      new MutationObserver(()=>{
        const now = orig.textContent.trim();
        const idle = now === label.trim() || !now;
        sub.textContent = idle ? t.sub : now.replace(/^[^\p{L}\p{N}⏳]+/u, '').slice(0, 14);
        b.classList.toggle('busy', !idle);
        b.disabled = !!orig.disabled; b.style.opacity = orig.disabled ? '.8' : '';
      }).observe(orig, {childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['disabled']});
      // ordre fixe des tuiles
      const after = TOOLS.slice(0, TOOLS.indexOf(t)).map(x=> grid.querySelector('[data-for="' + x.id + '"]')).filter(Boolean).pop();
      if(after) after.after(b); else grid.prepend(b);
    });
  }
  build();
  setTimeout(build, 500);   // le bouton Collage est ajouté par collage.js
  new MutationObserver(build).observe(row, {childList: true});

  // page des catégories : afficher la progression (⏳ 3/12) sous le titre de la tuile pendant la préparation
  const folders = document.getElementById('catFolders');
  if(folders) new MutationObserver(()=>{
    folders.querySelectorAll('.qa-tile').forEach(t=>{
      const sub = t.querySelector('.qa-sub');
      const busy = !!sub && /^\s*⏳/.test(sub.textContent);
      if(t.classList.contains('busy') !== busy) t.classList.toggle('busy', busy);
    });
  }).observe(folders, {childList: true, characterData: true, subtree: true});
})();
