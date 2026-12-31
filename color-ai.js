/* =====================================================================
   ✨ Nom des couleurs par l'IA (bouton ✨ et couleurs ajoutées)
   Le relais Cloudflare regarde la photo et répond la couleur ; ici on la traduit.
   L'adresse et la clé du relais sont celles déjà enregistrées sur le téléphone
   (les noms de clés datent de l'ancienne liaison Shopify, retirée le 31/12/2026).
   ===================================================================== */
(function(){
  function cfg(){
    let url = '', key = '';
    try{ url = localStorage.getItem('shopify-relay-url') || ''; key = localStorage.getItem('shopify-relay-key') || ''; }catch(e){}
    return { url: url.replace(/\/+$/,''), key };
  }
  function isReady(){ const c = cfg(); return !!(c.url && c.key); }
  function mimeOf(dataUrl){ const m = String(dataUrl||'').match(/^data:([^;]+);base64,/); return m ? m[1] : null; }
  const AI_COLORS = [['light pink','وردي فاتح'],['light blue','أزرق فاتح'],['sky blue','سماوي'],['royal blue','أزرق ملكي'],['light green','أخضر فاتح'],['dark green','أخضر داكن'],
    ['black','أسود'],['white','أبيض'],['red','أحمر'],['burgundy','عنابي'],['fuchsia','فوشيا'],['pink','وردي'],['purple','بنفسجي'],['lilac','موف'],['navy','كحلي'],['turquoise','تركواز'],
    ['teal','بترولي'],['blue','أزرق'],['olive','زيتي'],['mint','أخضر مائي'],['green','أخضر'],['mustard','أصفر خردلي'],['yellow','أصفر'],['orange','برتقالي'],['peach','خوخي'],['coral','مرجاني'],
    ['beige','بيج'],['cream','كريمي'],['brown','بني'],['camel','كاميل'],['grey','رمادي'],['gray','رمادي'],['gold','ذهبي'],['silver','فضي'],['multicolor','ملوّن']];
  function parseAi(text){
    const t = String(text||'').toLowerCase();
    const [cPart, pPart] = t.includes('|') ? t.split('|') : [t, t];
    const hit = AI_COLORS.find(([en])=> new RegExp('\\b'+en+'\\b').test(cPart)) || AI_COLORS.find(([en])=> new RegExp('\\b'+en+'\\b').test(t));
    if(!hit) return '';
    const c = hit[1], pt = pPart || '';
    if(/heart/.test(pt)) return 'قلوب ' + c;
    if(/leopard|animal/.test(pt)) return ['بني','بيج','كاميل','كريمي'].includes(c) ? 'نمري' : 'نمري ' + c;
    if(/flor|flower/.test(pt)) return c + ' مورّد';
    if(/dot/.test(pt)) return c + ' منقّط';
    if(/stripe/.test(pt)) return c + ' مخطط';
    if(/bow/.test(pt)) return 'فيونكات ' + c;
    if(/cherr/.test(pt)) return 'كرز ' + c;
    if(/print/.test(pt)) return c + ' مطبوع';
    return c;
  }
  async function aiColorName(dataUrl){
    if(!isReady() || !mimeOf(dataUrl)) return '';
    const c = cfg();
    const r = await fetch(c.url + '/color', {method:'POST', headers:{'Content-Type':'application/json','X-App-Key':c.key}, body: JSON.stringify({dataUrl})});
    let j = {}; try{ j = await r.json(); }catch(e){}
    if(!r.ok || j.error) throw new Error(j.error || ('IA ' + r.status));
    return parseAi(j.text);
  }

  window.aiColorName = aiColorName;
  window.colorAiReady = isReady;
})();
