(()=>{const K='design-answer:'+document.body.dataset.key,$=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
let S={};try{S=JSON.parse(localStorage.getItem(K))||{}}catch{}
const save=()=>{try{localStorage.setItem(K,JSON.stringify(S))}catch{toast('Браузер не дозволяє зберегти відповідь')}};
const get=e=>{const s=S[e.id];if(!s)return{};if(s.h===e.dataset.h)return s;return e.id==='your-answer'&&s.text!==s.sent?{text:s.text}:{}};const set=(e,v)=>{S[e.id]={...get(e),...v,h:e.dataset.h};save();draw()};
const end=$('#your-answer'),yes=$('.yes',end),note=$('textarea',end),qs=$$('.q'),all=$$('.block');let tt;
function toast(t){const e=$('#toast');e.textContent=t;e.classList.add('on');clearTimeout(tt);tt=setTimeout(()=>e.classList.remove('on'),2200)}
const approved=()=>get(end).yes??'yes' in end.dataset;
const state=()=>approved()?'approved':'no' in end.dataset?'rejected':'waiting';
const answered=q=>{const v=get(q);return v.acc||(v.text||'').trim()};
function draw(){const y=approved();yes.setAttribute('aria-pressed',y);
let k=0;for(const q of qs){k+=!!answered(q);$('.acc',q).setAttribute('aria-pressed',!!get(q).acc)}const qa=$('nav a[data-id=questions]');if(qa)$('.st',qa).textContent=`${k} з ${qs.length}`;
$('#prog').textContent=`${{approved:'Дизайн погоджено',rejected:'Дизайн відхилено',waiting:'Дизайн чекає на рішення'}[state()]}${qs.length?` · питання: ${k} з ${qs.length}`:''}`}
yes.onclick=()=>set(end,{yes:!approved()});note.value=get(end).text||'';note.oninput=()=>set(end,{text:note.value});
for(const q of qs){const t=$('textarea',q);t.value=get(q).text||'';t.oninput=()=>set(q,{text:t.value,...(t.value.trim()?{acc:false}:{})});$('.acc',q).onclick=()=>{const on=!get(q).acc;if(on)t.value='';set(q,{acc:on,text:t.value})}}
function report(){const L=[`Відповідь щодо дизайну "${document.title}"`,'',`Design: ${state()}`],r=note.value.trim();if(r)L.push(`Remarks: ${r}`);if(qs.length)L.push('','Questions');qs.forEach(q=>{const v=get(q);L.push($('.qt',q).textContent.trim(),'   → '+((v.text||'').trim()||(v.acc?'Пропозицію прийнято. '+$('.sg',q).textContent.trim():'ще немає відповіді')))});return L.join('\n')}
$('#copy').onclick=async()=>{const t=report();set(end,{sent:note.value});try{await navigator.clipboard.writeText(t);toast('Відповідь скопійовано')}catch{const d=$('#cp'),a=$('textarea',d);a.value=t;d.showModal();a.select();try{if(document.execCommand('copy')){d.close();toast('Відповідь скопійовано')}}catch{}}};$('#cpx').onclick=()=>$('#cp').close();
let cur=0,one=false;const mark=()=>{$$('nav a').forEach(a=>a.classList.toggle('cur',a.dataset.id===all[cur].id));all.forEach((b,i)=>b.classList.toggle('on',i===cur));const nv=$('nav'),ca=$('nav a.cur');if(innerWidth>1000){const a=ca.getBoundingClientRect(),n=nv.getBoundingClientRect();if(a.top<n.top+40)nv.scrollTop-=n.top+80-a.top;else if(a.bottom>n.bottom-40)nv.scrollTop+=a.bottom-n.bottom+80}$('#prev').disabled=cur===0;$('#next').disabled=cur===all.length-1};
function go(i,top=true){cur=Math.max(0,Math.min(all.length-1,i));mark();if(one){if(top)scrollTo({top:0,behavior:'instant'})}else all[cur].scrollIntoView()}
document.addEventListener('click',e=>{const a=e.target.closest('a[href^="#"]');if(!a)return;const i=all.findIndex(b=>'#'+b.id===a.getAttribute('href'));if(i<0)return;e.preventDefault();if(innerWidth<=1000)$('#nd').open=false;go(i);history.replaceState(null,'','#'+all[i].id)});
$('#prev').onclick=()=>go(cur-1);$('#next').onclick=()=>go(cur+1);
$('#mode').onclick=()=>{one=!one;document.body.classList.toggle('one',one);$('.pn').hidden=!one;$('#mode').textContent=one?'Показати всі':'По одній частині';$('#mode').setAttribute('aria-pressed',one);go(cur)};
addEventListener('scroll',()=>{if(one)return;let i=0;all.forEach((b,j)=>{if(b.getBoundingClientRect().top<innerHeight*.35)i=j});if(scrollY+innerHeight>=document.documentElement.scrollHeight-4)i=all.length-1;if(i!==cur){cur=i;mark()}},{passive:true});
const lb=$('#lb'),lc=$('#lbc');$$('.zoom').forEach(z=>z.onclick=()=>{const c=z.firstElementChild.cloneNode(true);lb.showModal();const w=lc.clientWidth-16,h=lc.clientHeight-16;let W,H;if(c.tagName==='IMG'){W=c.width||+c.getAttribute('width');W=+c.getAttribute('width');H=+c.getAttribute('height')}else{const v=c.viewBox.baseVal;W=v.width;H=v.height}
const phone=innerWidth<700;let k=Math.min(w/W,h/H,2);if(k<1)k=phone?Math.min(1,Math.max(k,.9)):Math.max(k,Math.min(1,w/W));c.style.width=W*k+'px';c.style.height=H*k+'px';lc.replaceChildren(c);lc.scrollTo(0,0)});
$('#lbx').onclick=()=>lb.close();lb.onclick=e=>{if(e.target===lb)lb.close()};
if(innerWidth<=1000)$('#nd').open=false;draw();const st=all.findIndex(b=>'#'+b.id===location.hash);if(st>0)go(st);else mark()})();
