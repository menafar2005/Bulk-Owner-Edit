/* Only an opaque run session reaches the browser. Tokens remain on the server. */
const config=JSON.parse(document.getElementById('bootstrap').dataset.config);
history.replaceState(null,'',location.pathname);
const app=document.getElementById('app');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const number=n=>new Intl.NumberFormat('fa-IR').format(n);
let catalog,formData,job,running=false;
async function api(path,body={}){
  const r=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Run-Session':config.sid},body:JSON.stringify(body)});
  const d=await r.json();if(!r.ok)throw new Error(d.error||'درخواست انجام نشد.');return d;
}
const options=(items,placeholder)=>`<option value="">${esc(placeholder)}</option>`+items.map(r=>`<option value="${esc(r.id)}">${esc(r.label)}</option>`).join('');
function error(message){let el=document.getElementById('error');if(!el){el=document.createElement('p');el.id='error';el.className='notice danger';el.setAttribute('role','alert');app.prepend(el);}el.textContent=message;el.hidden=false;}
async function editor(){
  const {mountActivitySchedule}=config.kind==='activities'?await import('./persian-date.js'):{};
  app.innerHTML=`${config.kind==='edit'?'':`<p class="intro"><strong>${number(catalog.count)} معاملهٔ انتخاب‌شده</strong>${catalog.bizTitle?` <span class="muted">· ${esc(catalog.bizTitle)}</span>`:''}</p>`}
  <form id="form"><div id="error" role="alert" class="notice danger" hidden></div>
  ${config.kind==='edit'?`
  <div class="owner-form">
  <div class="deal-count"><span>تعداد معاملات انتخاب‌شده</span><strong>${number(catalog.count)} معامله</strong></div>
  <label for="owner" class="field-label">مسئول جدید</label>
  <div class="select-wrap"><select id="owner" required>${options(catalog.users,'انتخاب مسئول جدید')}</select></div>
  <label class="check"><input type="checkbox" id="include-person">شخص این معاملات را نیز به همین مسئول اختصاص بده</label>
  <label class="check"><input type="checkbox" id="include-company">شرکت این معاملات را نیز به همین مسئول اختصاص بده</label>
  </div>
  <footer class="actions"><button id="cancel" type="button" class="secondary">انصراف</button><button type="submit">اعمال تغییرات</button></footer></form>`
  :`<div class="grid"><div class="field"><label for="title">عنوان فعالیت <span class="required">*</span></label><input id="title" maxlength="150" required placeholder="مثلاً پیگیری پیش‌فاکتور"></div>
  <div class="field"><label for="activity-type">نوع فعالیت <span class="required">*</span></label><select id="activity-type" required>${options(catalog.types,'نوع فعالیت را انتخاب کنید')}</select></div></div>
  <div class="grid"><div class="field"><label for="owner">مسئول فعالیت</label><select id="owner">${options(catalog.users,'مسئول هر معامله')}</select></div>
  <div class="field"><label for="due-date">زمان انجام فعالیت (اختیاری)</label>
    <div class="date-time"><button id="due-date" type="button" aria-haspopup="dialog" aria-controls="due-calendar" aria-label="انتخاب تاریخ شمسی">انتخاب تاریخ</button><input id="due-time" type="time" dir="ltr" aria-label="ساعت انجام فعالیت"></div>
    <dialog id="due-calendar" class="persian-calendar" aria-label="انتخاب تاریخ شمسی">
      <div class="calendar-nav"><button id="due-prev" type="button" aria-label="ماه قبل">‹</button><strong id="due-month" aria-live="polite"></strong><button id="due-next" type="button" aria-label="ماه بعد">›</button></div>
      <div id="due-days" class="calendar-days" role="group" aria-label="روزهای ماه"></div>
      <div class="calendar-actions"><button id="due-today" type="button">امروز</button><button id="due-clear" type="button">پاک کردن زمان</button><button id="due-cancel" type="button">انصراف</button></div>
    </dialog></div></div>
  <div class="field"><label for="note">توضیحات (اختیاری)</label><textarea id="note" maxlength="4000" rows="2" placeholder="توضیحات لازم برای انجام فعالیت"></textarea></div>
  <p class="notice">برای هر معامله، یک فعالیت جداگانه ساخته می‌شود.</p>
  <footer><span class="muted" id="time-left"></span><button type="submit">بررسی و تأیید</button></footer></form>`}`;
  document.getElementById('cancel')?.addEventListener('click',closeModal);
  const form=document.getElementById('form'),readSchedule=mountActivitySchedule?.(form);
  form.addEventListener('submit',e=>{e.preventDefault();try{
    formData={};let dueLabel;const owner=document.getElementById('owner').value;
    if(config.kind==='edit'){
      if(!owner)throw new Error('مسئول جدید را انتخاب کنید.');
      formData={ownerId:owner,includePerson:document.getElementById('include-person').checked,includeCompany:document.getElementById('include-company').checked};
    }else{
      formData.title=document.getElementById('title').value.trim();formData.activityTypeId=document.getElementById('activity-type').value;
      const due=readSchedule();if(due){formData.dueDate=due.iso;dueLabel=due.label;}
      const note=document.getElementById('note').value;if(note)formData.note=note;if(owner)formData.ownerId=owner;
    }
    confirmForm(dueLabel);
  }catch(e){error(e.message);}});
}
// Cancel asks Didar to close its modal through the Marketplace SDK postMessage
// contract. If Didar does not answer (permission or appId not enabled yet), the
// user is told to use the modal's own close button.
function closeModal(){
  const origin='https://app.didar.me',id='close-'+Date.now();let settled=false;
  const done=ok=>{if(settled)return;settled=true;removeEventListener('message',onMessage);if(!ok)error('برای بستن، از دکمهٔ × بالای پنجره استفاده کنید.');};
  function onMessage(e){if(e.origin===origin&&e.data?.source==='didar-marketplace-host'&&e.data.id===id)done(e.data.ok===true);}
  addEventListener('message',onMessage);setTimeout(()=>done(false),3000);
  try{parent.postMessage({source:'didar-marketplace-sdk',version:1,id,appId:config.appId,action:'popup.close',payload:{result:false}},origin);}catch{done(false);}
}
function confirmForm(dueLabel){
  const labels=[];
  if(formData.ownerId)labels.push((config.kind==='edit'?'مسئول جدید معامله: ':'مسئول: ')+catalog.users.find(u=>u.id===formData.ownerId)?.label);
  if(formData.includePerson)labels.push('مسئول شخص متصل به هر معامله هم به همین مسئول تغییر می‌کند.');
  if(formData.includeCompany)labels.push('مسئول شرکت متصل به هر معامله هم به همین مسئول تغییر می‌کند.');
  if(formData.title)labels.push('عنوان: '+formData.title,'نوع: '+catalog.types.find(t=>t.id===formData.activityTypeId)?.label);
  if(dueLabel)labels.push('زمان انجام: '+dueLabel);
  const panel=document.createElement('div');panel.className='confirm';panel.innerHTML=`<h2>تأیید ${config.kind==='edit'?'تغییرات':'ایجاد فعالیت‌ها'}</h2><p>این عملیات برای <strong>${number(catalog.count)} معامله</strong> انجام می‌شود.</p><ul>${labels.map(t=>'<li>'+esc(t)+'</li>').join('')}</ul><p class="muted">پس از تأیید، نتیجهٔ هر معامله را همین‌جا می‌بینید.</p><div id="error" hidden class="notice danger" role="alert"></div><footer><button id="back" type="button" class="secondary">بازگشت به فرم</button><button id="confirm" type="button">تأیید و ${config.kind==='edit'?'اعمال تغییرات':'ایجاد فعالیت‌ها'}</button></footer>`;
  const form=document.getElementById('form');form.hidden=true;app.append(panel);
  panel.querySelector('#back').onclick=()=>{panel.remove();form.hidden=false;};
  panel.querySelector('#confirm').onclick=async e=>{e.target.disabled=true;try{job=await api('start',formData);showJob();await process();}catch(err){panel.querySelector('#error').hidden=false;panel.querySelector('#error').textContent=err.message;e.target.disabled=false;}};
}
function showJob(){
  const counts={success:0,failed:0,unknown:0};for(const r of job.results)counts[r.status]++;
  const done=job.done;
  app.innerHTML=`<p class="intro">${done?'عملیات پایان یافت':'در حال انجام عملیات…'}</p><progress max="${job.total}" value="${job.results.length}"></progress><p class="muted">${number(job.results.length)} از ${number(job.total)} معامله بررسی شده</p>
  <div class="stats"><div><strong>${number(counts.success)}</strong><span>موفق</span></div><div><strong>${number(counts.failed)}</strong><span>ناموفق</span></div><div><strong>${number(counts.unknown)}</strong><span>نیاز به بررسی</span></div></div>
  <div id="error" hidden class="notice danger" role="alert"></div>
  ${counts.unknown?'<p class="notice warning">نتیجهٔ موارد «نیاز به بررسی» قطعی نیست. پیش از تکرار، سابقهٔ همان معاملات را در دیدار بررسی کنید.</p>':''}
  <div class="results"><table><thead><tr><th>معامله</th><th>نتیجه</th></tr></thead><tbody>${job.results.map(r=>`<tr><td>${esc(r.title||r.id)}</td><td class="${r.status}">${esc(r.status==='success'?'انجام شد':r.message||'انجام نشد')}${r.traceId?'<small>کد پیگیری: '+esc(r.traceId)+'</small>':''}</td></tr>`).join('')}</tbody></table></div>
  ${done?'':'<footer><button id="refresh" type="button" class="secondary">دریافت وضعیت و ادامه</button></footer>'}`;
  const refresh=document.getElementById('refresh');if(refresh)refresh.onclick=async()=>{try{job=await api('status');showJob();if(!job.done)await process();}catch(e){error(e.message);}};
}
async function process(){if(running)return;running=true;try{while(!job.done){job=await api('step');showJob();if(job.working)await new Promise(resolve=>setTimeout(resolve,1200));}}catch(e){error(e.message+' برای ادامه، «دریافت وضعیت و ادامه» را بزنید.');}finally{running=false;}}
async function init(){try{catalog=await api('bootstrap');job=await api('status');if(job.started){showJob();if(!job.done)await process();}else await editor();}catch(e){app.innerHTML='';error(e.message);}}
setInterval(()=>{const el=document.getElementById('time-left');if(el&&catalog){const left=Math.max(0,Math.floor((catalog.expiresAt-Date.now())/1000));el.textContent='اعتبار اجرا: '+number(Math.floor(left/60))+':'+String(left%60).padStart(2,'0');if(!left){el.textContent='اعتبار تمام شد؛ اپ را دوباره باز کنید.';document.querySelector('#form button[type=submit]')?.setAttribute('disabled','');}}},1000);
init();
