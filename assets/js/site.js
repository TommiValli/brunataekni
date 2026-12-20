(function(){
  var b=document.querySelector('.nav-toggle'), n=document.getElementById('valmynd');
  if(!b||!n) return;
  b.addEventListener('click',function(){
    var open=b.getAttribute('aria-expanded')==='true';
    b.setAttribute('aria-expanded', String(!open));
    document.body.classList.toggle('nav-open', !open);
  });
})();
