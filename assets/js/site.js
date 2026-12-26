(function(){
  var b=document.querySelector('.nav-toggle'), n=document.getElementById('valmynd');
  if(!b||!n) return;
  b.addEventListener('click',function(){
    var open=b.getAttribute('aria-expanded')==='true';
    b.setAttribute('aria-expanded', String(!open));
    document.body.classList.toggle('nav-open', !open);
  });
})();
(function(){
  document.querySelectorAll('input[name="_next"][data-next]').forEach(function(i){
    i.value = new URL(i.getAttribute('data-next'), location.href).href;
  });
  document.querySelectorAll('form.form').forEach(function(f){
    f.addEventListener('submit', function(){
      var b=f.querySelector('button[type="submit"]'); if(b){ b.disabled=true; b.textContent='Sendi…'; }
    });
  });
})();

(function(){
  document.querySelectorAll('main p, main li, main dd, main h2, main h3').forEach(function(el){
    var n = el.firstChild; if (!n || n.nodeType !== 3) return;
    var m = n.textContent.match(/^(\s*)([„“"‘'«])/); if (!m) return;
    var s = document.createElement('span'); s.className = 'hang'; s.textContent = m[2];
    n.textContent = n.textContent.slice(m[0].length); el.insertBefore(s, n);
  });
})();
