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
  app.innerHTML=`<p class="intro"><strong>${number(catalog.count)} معاملهٔ انتخاب‌شده</strong>${catalog.bizTitle?` <span class="muted">· ${esc(catalog.bizTitle)}</span>`:''}</p>
  <form id="form"><div id="error" role="alert" class="notice danger" hidden></div>
  ${config.kind==='edit'?`
  <p class="notice">فیلدهای فعال‌شده روی همهٔ معاملات انتخاب‌شده اعمال می‌شوند.</p>
  <div class="edit-fields">
  <section class="field-card"><label class="check"><input type="checkbox" id="change-owner">تغییر مسئول معامله</label><div id="owner-fields" hidden><label for="owner">مسئول جدید</label><select id="owner">${options(catalog.users,'انتخاب مسئول از کاربران کسب‌وکار')}</select></div></section>
  ${['person','company'].map((type,i)=>`<section class="field-card"><label class="check"><input type="checkbox" id="change-${type}" ${!catalog.contactSearchReady?'disabled':''}>تغییر ${i?'شرکت':'شخص'} معامله</label><div id="${type}-fields" hidden><label for="${type}-search">جستجوی ${i?'شرکت':'شخص'}</label><input id="${type}-search" type="search" autocomplete="off" placeholder="حداقل دو حرف از نام را بنویسید" aria-controls="${type}-results"><div id="${type}-results" class="search-results" role="listbox" aria-label="نتایج جستجو"></div><div id="${type}-selected" class="selected" aria-live="polite"></div></div></section>`).join('')}
  </div>
  ${!catalog.contactSearchReady?'<p class="notice warning">انتخاب شخص و شرکت پس از تنظیم دسترسی جستجوی مخاطبان توسط مدیر سرویس فعال می‌شود.</p>':''}
  `:`<div class="grid"><div class="field"><label for="title">عنوان فعالیت <span class="required">*</span></label><input id="title" maxlength="150" required placeholder="مثلاً پیگیری پیش‌فاکتور"></div>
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
  <p class="notice">برای هر معامله، یک فعالیت جداگانه ساخته می‌شود.</p>`}
  <footer><span class="muted" id="time-left"></span><button type="submit">بررسی و تأیید</button></footer></form>`;
  for(const type of ['owner','person','company'])document.getElementById('change-'+type)?.addEventListener('change',e=>document.getElementById(type+'-fields').hidden=!e.target.checked);
  if(config.kind==='edit')for(const type of ['person','company'])setupSearch(type);
  const form=document.getElementById('form'),readSchedule=mountActivitySchedule?.(form);
  form.addEventListener('submit',e=>{e.preventDefault();try{
    formData={};let dueLabel;const owner=document.getElementById('owner').value;
    if(config.kind==='edit'){
      if(document.getElementById('change-owner').checked){if(!owner)throw new Error('مسئول جدید را انتخاب کنید.');formData.ownerId=owner;}
      for(const type of ['person','company'])if(document.getElementById('change-'+type).checked){const id=document.getElementById(type+'-search').dataset.selected;if(!id)throw new Error((type==='person'?'شخص':'شرکت')+' را از نتیجهٔ جستجو انتخاب کنید.');formData[type+'Id']=id;}
      if(!Object.keys(formData).length)throw new Error('حداقل یک تغییر را فعال کنید.');
    }else{
      formData.title=document.getElementById('title').value.trim();formData.activityTypeId=document.getElementById('activity-type').value;
      const due=readSchedule();if(due){formData.dueDate=due.iso;dueLabel=due.label;}
      const note=document.getElementById('note').value;if(note)formData.note=note;if(owner)formData.ownerId=owner;
    }
    confirmForm(dueLabel);
  }catch(e){error(e.message);}});
}
function setupSearch(type){
  const input=document.getElementById(type+'-search'),results=document.getElementById(type+'-results'),selected=document.getElementById(type+'-selected');let timer,sequence=0;
  input.addEventListener('input',()=>{delete input.dataset.selected;selected.textContent='';clearTimeout(timer);const seq=++sequence;
    if(input.value.trim().length<2){results.textContent='';return;}
    timer=setTimeout(async()=>{results.textContent='در حال جستجو…';try{
      const items=await api('search',{kind:type,query:input.value});if(seq!==sequence)return;results.innerHTML='';
      if(!items.length){results.textContent='نتیجه‌ای پیدا نشد.';return;}
      for(const item of items){const b=document.createElement('button');b.type='button';b.className='search-option';b.setAttribute('role','option');b.textContent=item.label+(item.detail?' · '+item.detail:'');b.addEventListener('click',()=>{sequence++;input.value=item.label;input.dataset.selected=item.id;selected.textContent='انتخاب‌شده: '+item.label;results.innerHTML='';});results.append(b);}
    }catch(e){if(seq===sequence)results.textContent=e.message;}},350);
  });
}
function confirmForm(dueLabel){
  const labels=[];
  if(formData.ownerId)labels.push('مسئول: '+catalog.users.find(u=>u.id===formData.ownerId)?.label);
  for(const type of ['person','company'])if(formData[type+'Id'])labels.push((type==='person'?'شخص: ':'شرکت: ')+document.getElementById(type+'-search').value);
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
