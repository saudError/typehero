/* Ads for static SEO pages. Network admin panel (Ads manager) se switch hota hai: Firestore site/config -> adsCfg.
   Publisher ID hardcoded hai taaki ads.txt aur AdSense account se hamesha match kare. */
(function(){
  var PUB='ca-pub-8146751589764271';
  var K='chiku_ads_cfg',P='chiku-typing',KEY='AIzaSyD-TyZMf-CTzI_6zo8M9qOn2F6-yMZZiuU';

  function adsense(el,p){
    if(!/^\d{6,}$/.test(p.id||''))return;
    if(!document.querySelector('script[src*="adsbygoogle.js"]')){var s=document.createElement('script');s.async=true;s.crossOrigin='anonymous';s.src='https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client='+PUB;document.head.appendChild(s)}
    el.innerHTML='<span class="adlab">Advertisement</span><ins class="adsbygoogle" style="display:block" data-ad-client="'+PUB+'" data-ad-slot="'+p.id+'" data-ad-format="auto" data-full-width-responsive="true"></ins>';
    (window.adsbygoogle=window.adsbygoogle||[]).push({});
    el.classList.add('has');
  }

  /* Dusre networks sandboxed iframe me chalte hain (document.write wale ads bhi chalte hain, aur page/AdSense disturb nahi hota) */
  function frame(el,x){
    var code=String(x.code||'').replace(/(src\s*=\s*["'])\/\//gi,'$1https://');
    var w=+x.w||300,h=+x.h||250;
    var f=document.createElement('iframe');
    f.setAttribute('sandbox','allow-scripts allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation');
    f.setAttribute('scrolling','no');f.title='Advertisement';
    f.style.cssText='border:0;display:block;width:'+w+'px;height:'+h+'px;overflow:hidden;transform-origin:0 0';
    f.srcdoc='<!doctype html><html><body style="margin:0;background:transparent">'+code+'</body></html>';
    var wrap=document.createElement('div');wrap.style.cssText='width:100%;overflow:hidden';wrap.appendChild(f);
    el.innerHTML='<span class="adlab">Advertisement</span>';el.appendChild(wrap);el.classList.add('has');
    var a=wrap.clientWidth;
    if(a&&a<w){var k=a/w;f.style.transform='scale('+k+')';wrap.style.height=Math.ceil(h*k)+'px'}
    else{wrap.style.width=w+'px';wrap.style.height=h+'px';wrap.style.margin='0 auto'}
  }

  function run(c){
    try{
      if(!c||!c.on)return;var p=(c.s||{}).page;if(!p||!p.n)return;
      var el=document.querySelector('.adslot[data-ad="page"]');if(!el)return;
      var net=c.net||'g';
      if(net==='g'){ if(!(c.g&&c.g.on))return; adsense(el,p); return; }
      var x=(c.n||{})[net];if(!x||!String(x.code||'').trim())return;
      frame(el,x);
    }catch(e){}
  }
  function parse(j){try{var v=j.fields&&j.fields.adsCfg&&j.fields.adsCfg.stringValue;return v?JSON.parse(v):{}}catch(e){return {}}}
  var cached=null;try{cached=JSON.parse(localStorage.getItem(K)||'null')}catch(e){}
  if(cached&&Date.now()-cached.t<600000){run(cached.c);return}
  fetch('https://firestore.googleapis.com/v1/projects/'+P+'/databases/(default)/documents/site/config?key='+KEY)
    .then(function(r){return r.ok?r.json():null}).then(function(j){
      if(!j)return;var c=parse(j);try{localStorage.setItem(K,JSON.stringify({t:Date.now(),c:c}))}catch(e){}run(c)}).catch(function(){});
})();
