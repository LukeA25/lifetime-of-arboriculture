const $ = id => document.getElementById(id);
const money = cents => (cents/100).toLocaleString('en-US',{style:'currency',currency:'USD'});
const states = ['Ready','Label ready','Checking','Hand-delivered','Mailed','Contribution','Needs review','Refunded','All orders'];
const names = ['Awaiting fulfillment','Labels to print','Check purchases','Hand-delivered','Mailed','Contributions only','Needs review','Refunded','All orders'];
states.forEach((s,i)=>$('filter').add(new Option(names[i],s)));
let orders=[], selected=new Set(), visible=[], pending, busy=false;
const node=(tag,text)=>{const e=document.createElement(tag);e.textContent=text;return e};
const sum=(items,key)=>items.reduce((n,o)=>n+o[key],0);
const address=o=>[o.address.line1,o.address.line2,o.address.city,o.address.state,o.address.postal_code].filter(Boolean).join(', ');
function loggedIn(yes){
  $('desk').hidden=!yes;
  $('login').hidden=yes;
  if(!yes){
    orders=[]; selected.clear(); $('rows').replaceChildren(); $('review').close();
    $('search').value=''; $('stats').replaceChildren(); $('details').textContent='';
  }
}
async function api(op,data={}){
  const r=await fetch('/api/admin/'+op,{method:'POST',headers:{'Content-Type':'application/json','X-Arbor-Admin':'1'},body:JSON.stringify(data)});
  if(r.status===401) loggedIn(false);
  if(r.ok && op==='pdf') return r.blob();
  const result=await r.json();
  if(!r.ok) throw Error(result.error||'Request failed.');
  return result;
}
async function refresh(){
  const {orders:list,missing,supply,available,mode}=await api('orders');
  orders=list;
  $('supply').value=supply??'';
  $('mode').textContent=mode==='live'?'Live mode':'Test mode';
  $('remaining').textContent=supply===null?'Set inventory':available+' books available · Edit inventory';
  loggedIn(true);
  $('setup').hidden=!missing.length;
  $('settings').textContent='Missing Worker settings — '+missing.join(', ')+'.';
  const ready=orders.filter(o=>o.status==='Ready');
  $('stats').replaceChildren();
  for(const [name,v] of [['Orders to fill',ready.length],['Books to pack',sum(ready,'books')],['Payments',money(sum(orders,'paid'))],['Contributions',money(sum(orders,'contribution'))]]){
    const item=node('div',v);item.prepend(node('small',name));$('stats').append(item);
  }
  render();
}
function render(){
  selected.clear();
  const status=$('filter').value, term=$('search').value.trim().toLowerCase();
  visible=orders.filter(o=>(status==='All orders'||o.status===status)&&
    [o.name,address(o),o.email,'#'+o.id,o.tracking].join(' ').toLowerCase().includes(term));
  $('rows').replaceChildren();
  const selectable=['Ready','Checking','Label ready','Mailed'].includes(status);
  $('all').parentElement.hidden=!selectable;
  $('count').textContent=visible.length+' order'+(visible.length===1?'':'s');
  if(!visible.length){
    const empty=node('div','');empty.className='empty';
    empty.append(node('h2',orders.length?'No matching orders':'No orders yet'),
      node('small',orders.length?'Try another status or search.':'Paid orders will appear here.'));
    $('rows').append(empty);
  }
  for(const o of visible){
    const row=node('article',''), box=node('input',''), info=node('details',''), side=node('aside',money(o.paid));
    box.type='checkbox';box.hidden=!selectable;box.setAttribute('aria-label','Select order '+o.id);
    box.onchange=()=>{if(box.checked)selected.add(o.id);else selected.delete(o.id);update()};
    const date=new Date(o.created*1000).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
    const summary=node('summary',o.name+' · #'+o.id);
    summary.append(node('small',[date,o.address.city,o.address.state].filter(Boolean).join(' · ')));
    info.append(summary,node('p',[o.email,address(o),o.contribution?'Contribution '+money(o.contribution):'',
      o.note?'Note for David — '+o.note:'',o.tracking?o.service+' · '+money(o.postage)+' · '+o.tracking:''].filter(Boolean).join('\n')));
    side.append(node('small',o.books?o.books+' book'+(o.books===1?'':'s'):''),node('small',o.status));
    row.append(selectable?box:node('span',''),info,side); $('rows').append(row);
  }
  update();
}
function update(){
  const n=selected.size, state=$('filter').value;
  $('all').checked=n>0&&n===visible.length;
  $('all').indeterminate=n>0&&n<visible.length;
  $('controls').hidden=!n;
  $('selected').textContent=n+' selected';
  $('manual').hidden=$('quote').hidden=state!=='Ready';
  $('check').hidden=state!=='Checking';
  $('sent').hidden=state!=='Label ready';
  $('pdf').hidden=!['Label ready','Mailed'].includes(state);
}
async function run(fn){
  if(busy)return;
  busy=true;
  $('msg').textContent='';
  document.querySelectorAll('button,select,input').forEach(b=>b.disabled=true);
  try {await fn()}catch(e){
    if(!$('desk').hidden){
      try{await refresh()}catch{}
      $('msg').textContent=e.message;
      $('msg').scrollIntoView({block:'nearest'});
    }else $('error').textContent=e.message;
  }finally{
    busy=false;
    document.querySelectorAll('button,select,input').forEach(b=>b.disabled=false);
  }
}
$('signin').onsubmit=e=>{
  e.preventDefault();
  const data=Object.fromEntries(new FormData(e.target));
  run(async()=>{await api('login',data);e.target.reset();$('error').textContent='';await refresh()});
};
$('logout').onclick=()=>run(async()=>{await api('logout');loggedIn(false)});
$('stock').onclick=()=>run(async()=>{
  await api('stock',{supply:$('supply').valueAsNumber});await refresh();
  $('remaining').parentElement.open=false;
});
$('refresh').onclick=()=>run(refresh);
$('filter').onchange=$('search').oninput=render;
$('all').onchange=()=>{
  const checked=$('all').checked;
  document.querySelectorAll('article input').forEach((b,i)=>b.checked=checked&&i<50);
  selected=new Set(checked?visible.slice(0,50).map(o=>o.id):[]);update();
  if(checked&&visible.length>50)$('msg').textContent='Selected the first 50 orders for this batch.';
};
function review(title,body,caption,fn){
  $('title').textContent=title;$('details').textContent=body;$('confirm').textContent=caption;
  pending=fn;$('review').showModal();
}
$('cancel').onclick=()=>$('review').close();
$('confirm').onclick=()=>{$('review').close();run(pending)};
async function downloadPDF(ids){
  const url=URL.createObjectURL(await api('pdf',{ids}));
  const link=document.createElement('a');
  link.href=url;
  link.download='shipping-labels-'+new Date().toISOString().slice(0,10)+'.pdf';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
$('pdf').onclick=()=>run(()=>downloadPDF([...selected]));
$('check').onclick=()=>run(async()=>{await api('check',{ids:[...selected]});$('filter').value='Label ready';await refresh()});
for(const [id,op,caption] of [['manual','hand','Mark hand-delivered'],['sent','sent','Mark mailed']]){
  $(id).onclick=()=>{
    const ids=[...selected];
    review(caption+'?',orders.filter(o=>selected.has(o.id)).map(o=>'#'+o.id+'  '+o.name+'  × '+o.books).join('\n')+
      '\n\nNo postage will be purchased. This updates the order record only.',caption,async()=>{
        await api(op,{ids});await refresh();$('msg').textContent='Updated '+ids.length+' order(s).';
      });
  };
}
$('quote').onclick=()=>run(async()=>{
  const ids=[...selected];
  $('msg').textContent='Getting USPS rates…';
  const {quotes}=await api('quote',{ids});
  $('msg').textContent='';
  const rates=Object.fromEntries(quotes.map(q=>[q.id,q.rate]));
  const live=$('mode').textContent==='Live mode';
  review(live?'Review postage':'Review test postage',quotes.map(q=>'#'+q.id+'   '+q.service+'   '+money(q.postage)).join('\n')+
    (live?'\n\nThis buys postage.':'\n\nNo charge. Test labels cannot be mailed.'),(live?'Create labels · ':'Create test labels · ')+money(sum(quotes,'postage')),async()=>{
      $('msg').textContent='Preparing labels…';
      await api('buy',{ids,rates});
      $('filter').value='Label ready';await refresh();$('msg').textContent='Labels saved. Download the PDF again anytime.';
      await downloadPDF(ids);
    });
});
refresh().catch(e=>{loggedIn(false);if(e.message!=='Please sign in.')$('error').textContent=e.message});
