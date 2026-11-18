import {DurableObject} from 'cloudflare:workers';
import {validId,tenantFromExchangedToken,validateContext,usersList,typesList,validateInput,dealBody,contactBody,activityBody,openApi,OPEN_API,fail} from './core.mjs';

const titles={edit:'تغییر گروهی مسئول معامله',activities:'ایجاد گروهی فعالیت'};
const record=(env,name)=>env.RECORDS.getByName(name);
async function call(stub,method,...args){const result=await stub.dispatch(method,args);if(!result.ok)throw Object.assign(new Error(result.error.message),result.error);return result.data;}
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const htmlEscape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const scriptJson=v=>JSON.stringify(v).replace(/</g,'\\u003c');
const rand=()=>crypto.randomUUID()+crypto.randomUUID();
function configured(env){return Boolean(env.DIDAR_CLIENT_ID && env.DIDAR_CLIENT_SECRET && env.STORAGE_KEY);}
function assertConfigured(env){if(!configured(env))throw fail('سرویس آماده است؛ Client ID و Client Secret این اپ هنوز روی سرور تنظیم نشده است.',503,'APP_NOT_CONFIGURED');}
function page(title,message,status=200,links=[]){return new Response(`<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${htmlEscape(title)}</title><link rel="stylesheet" href="/app.css"><main class="shell"><div class="badge">دیدار · اپ‌های گروهی</div><h1>${htmlEscape(title)}</h1><p>${htmlEscape(message)}</p>${links.length?'<footer>'+links.map(l=>`<a class="action-link" href="${htmlEscape(l.href)}">${htmlEscape(l.label)}</a>`).join('')+'</footer>':''}</main></html>`,{status,headers:{'Content-Type':'text/html; charset=utf-8'}});}
function secure(response){const h=new Headers(response.headers);h.set('Cache-Control','no-store');h.set('Referrer-Policy','no-referrer');h.set('X-Content-Type-Options','nosniff');h.set('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; object-src 'none'; form-action 'self'; frame-ancestors https://app.didar.me");return new Response(response.body,{status:response.status,headers:h});}
async function inputJson(request){
  if(!request.headers.get('content-type')?.startsWith('application/json'))throw fail('بدنه باید JSON باشد.',415);
  const text=await request.text(); if(text.length>16384)throw fail('حجم درخواست بیش از حد مجاز است.',413);
  try{return JSON.parse(text);}catch{throw fail('JSON معتبر نیست.');}
}
async function exchange(env,code){
  assertConfigured(env);
  if(typeof code!=='string'||!code.trim()||code.length>2048)throw fail('کد اجرای دیدار دریافت نشد.');
  const r=await fetch('https://marketplace.didar.me/api/v1/runtime/token',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/json'},body:JSON.stringify({launchCode:code,clientId:env.DIDAR_CLIENT_ID,clientSecret:env.DIDAR_CLIENT_SECRET})});
  const b=await r.json();
  if(!r.ok||b?.succeeded!==true)throw fail('اجرای اپ معتبر نیست؛ آن را دوباره از دیدار باز کنید.',r.status>=400?r.status:502,b?.error?.code||'LAUNCH_FAILED');
  const d=b.data;
  if(typeof d?.accessToken!=='string'||!Number.isFinite(d.expiresInSeconds)||d.expiresInSeconds<=0)throw fail('پاسخ اجرای دیدار معتبر نیست.',502);
  return d;
}
async function cryptKey(secret){if(!secret)throw fail('کلید ذخیره‌سازی سرور تنظیم نشده است.',503);return crypto.subtle.importKey('raw',await crypto.subtle.digest('SHA-256',new TextEncoder().encode(secret)),{name:'AES-GCM'},false,['encrypt','decrypt']);}
async function encrypt(value,secret){const iv=crypto.getRandomValues(new Uint8Array(12));const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},await cryptKey(secret),new TextEncoder().encode(JSON.stringify(value)));return {iv:Array.from(iv),data:Array.from(new Uint8Array(data))};}
async function decrypt(value,secret){return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(value.iv)},await cryptKey(secret),new Uint8Array(value.data))));}

export class AppRecord extends DurableObject {
  constructor(ctx,env){super(ctx,env);this.busy=false;ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS records (key TEXT PRIMARY KEY, value TEXT NOT NULL)');}
  read(key){const rows=this.ctx.storage.sql.exec('SELECT value FROM records WHERE key=?',key).toArray();return rows.length?JSON.parse(rows[0].value):null;}
  write(key,value){this.ctx.storage.sql.exec('INSERT OR REPLACE INTO records (key,value) VALUES (?,?)',key,JSON.stringify(value));}
  async dispatch(method,args){
    if(!['saveInstallation','stateCreate','stateTake','stateCreateOnce','open','catalog','start','status','step'].includes(method))return {ok:false,error:{message:'Not found',status:404}};
    try{return {ok:true,data:await this[method](...args)};}catch(e){if(!e.status)console.error(JSON.stringify({event:'app_record_error',method,errorName:e.name}));return {ok:false,error:{message:e.status?e.message:'ارتباط با دیدار برقرار نشد.',status:e.status||502,code:e.code||'UPSTREAM_UNAVAILABLE',traceId:e.traceId,diagnostic:e.diagnostic}};}
  }
  async stateCreateOnce(){if(this.read('claimed'))throw fail('این کد نصب قبلاً دریافت شده؛ وضعیت نصب را در دیدار بررسی کنید.',409);this.write('claimed',true);await this.ctx.storage.setAlarm(Date.now()+3600000);}
  async saveInstallation(value){this.write('installation',await encrypt(value,this.env.STORAGE_KEY));return true;}
  async stateCreate(browser){this.write('state',{browser,expiresAt:Date.now()+600000});await this.ctx.storage.setAlarm(Date.now()+600000);}
  stateTake(browser){const s=this.read('state');if(!s||s.browser!==browser||s.expiresAt<Date.now())return false;this.ctx.storage.sql.exec('DELETE FROM records WHERE key=?','state');return true;}
  async open(run){
    if(this.read('run'))throw fail('این اجرا قبلاً شروع شده است.',409);
    this.write('run',{context:validateContext(run.context),expiresAt:Date.now()+Math.min(run.expiresInSeconds,3600)*1000,token:await encrypt(run.accessToken,this.env.STORAGE_KEY)});
    await this.ctx.storage.setAlarm(Date.now()+Math.min(run.expiresInSeconds,3600)*1000+3600000);
  }
  active(){const r=this.read('run');if(!r||r.expiresAt<=Date.now())throw fail('زمان این اجرا تمام شده؛ اپ را دوباره از دیدار باز کنید.',401,'SESSION_EXPIRED');return r;}
  async token(){return decrypt(this.active().token,this.env.STORAGE_KEY);}
  async catalog(){
    const run=this.active();const saved=this.read('catalog');if(saved)return saved;
    const trustedTenant=tenantFromExchangedToken(await this.token());
    // Data access goes through Didar Open API with the server's API key. The
    // first selected deal tells us which business that key belongs to, and it
    // must match the business that launched this run.
    const [users,types,firstDeal]=await Promise.all([
      openApi(this.env,OPEN_API.users),
      this.env.APP_KIND==='activities'?openApi(this.env,OPEN_API.activityTypes):Promise.resolve([]),
      openApi(this.env,OPEN_API.dealDetail,{Id:run.context.entityIds[0]})]);
    const keyTenant=validId(firstDeal?.BizDomainId)?firstDeal.BizDomainId.toLowerCase():null;
    if(!keyTenant)throw fail('شناسهٔ کسب‌وکار معتبر نیست.',502);
    if(trustedTenant&&trustedTenant!==keyTenant)throw fail('کلید API دیدار متعلق به کسب‌وکار دیگری است؛ اپ برای این کسب‌وکار تنظیم نشده است.',403,'TENANT_MISMATCH');
    const result={users:usersList(users),types:typesList(types),bizDomainId:keyTenant,bizTitle:'',count:run.context.entityIds.length,expiresAt:run.expiresAt};
    this.write('catalog',result);return result;
  }
  async start(input){
    const c=await this.catalog();const data=validateInput(this.env.APP_KIND,input,c);
    const existing=this.read('job');if(existing){if(JSON.stringify(existing.input)!==JSON.stringify(data))throw fail('این اجرا قبلاً ثبت شده است.',409);return this.status();}
    this.write('job',{input:data,results:[],total:this.active().context.entityIds.length});return this.status();
  }
  status(){const job=this.read('job');const run=this.read('run');if(!run)throw fail('اجرا پیدا نشد.',401);if(!job)return {started:false};
    return {started:true,total:job.total,results:job.results,working:Boolean(job.working),done:job.results.length===job.total,expired:run.expiresAt<=Date.now()};}
  async step(){
    if(this.busy)return this.status();this.busy=true;
    try{
      let job=this.read('job');if(!job)throw fail('ابتدا فرم را ثبت کنید.');
      if(job.results.length>=job.total)return this.status();
      if(job.working){job.results.push({id:job.working,status:'unknown',message:'اجرای قبلی قطع شد؛ وضعیت این معامله را پیش از تکرار بررسی کنید.'});delete job.working;this.write('job',job);return this.status();}
      const run=this.read('run');
      if(run.expiresAt<=Date.now()){
        for(const id of run.context.entityIds.slice(job.results.length))job.results.push({id,status:'failed',message:'زمان اجرا تمام شد؛ درخواست این معامله ارسال نشد.'});this.write('job',job);return this.status();
      }
      const id=run.context.entityIds[job.results.length];job.working=id;this.write('job',job);
      let output,writing=false,deal,dealSaved=false,contactKey,contactLabel;
      try{
        const c=await this.catalog();deal=await openApi(this.env,OPEN_API.dealDetail,{Id:id});
        if(deal?.Id?.toLowerCase()!==id||String(deal.BizDomainId).toLowerCase()!==c.bizDomainId)throw fail('معاملهٔ دریافت‌شده معتبر نیست.',502);
        const body=this.env.APP_KIND==='edit'?dealBody(deal,job.input,id):activityBody(id,job.input,deal);
        writing=true;
        const saved=await openApi(this.env,this.env.APP_KIND==='edit'?OPEN_API.saveDeal:OPEN_API.saveActivity,body,{mutation:true});
        if(!validId(saved?.Id)||(this.env.APP_KIND==='edit'&&saved.Id.toLowerCase()!==id))throw fail('پاسخ ثبت قابل تأیید نیست.',502,'WRITE_OUTCOME_UNKNOWN');
        writing=false;
        if(this.env.APP_KIND==='edit'){
          // The deal keeps its person and company; only the owner of the
          // contacts already linked to it moves to the new owner. A contact
          // shared by several selected deals is written once.
          dealSaved=true;job.contacts??={};
          for(const [flag,field,type,label] of [['includePerson','PersonId','Person','شخص'],['includeCompany','CompanyId','Company','شرکت']]){
            if(!job.input[flag]||!validId(deal[field]))continue;
            contactKey=deal[field].toLowerCase();contactLabel=label;
            if(!job.contacts[contactKey]){
              const contact=await openApi(this.env,OPEN_API.contactDetail,{Id:deal[field]});
              const cb=contactBody(contact,job.input.ownerId,deal[field],type);
              if(String(contact.OwnerId).toLowerCase()!==job.input.ownerId.toLowerCase()){
                writing=true;
                const savedContact=await openApi(this.env,OPEN_API.saveContact,cb,{mutation:true});
                if(savedContact?.Id?.toLowerCase()!==contactKey)throw fail('پاسخ ثبت '+label+' قابل تأیید نیست.',502,'WRITE_OUTCOME_UNKNOWN');
                writing=false;
              }
              job.contacts[contactKey]='done';
            }
            contactKey=undefined;
          }
        }
        output={id,title:deal.Title||id,status:'success',...(this.env.APP_KIND==='activities'?{activityId:saved.Id}:{})};
      }catch(e){
        const unknown=writing&&(e.code==='WRITE_OUTCOME_UNKNOWN'||!e.status);
        // An uncertain contact write is never repeated for later deals.
        if(contactKey&&unknown)job.contacts[contactKey]='unknown';
        const message=dealSaved&&contactLabel?'مسئول معامله تغییر کرد، اما مسئول '+contactLabel+' تغییر نکرد: '+e.message:e.message;
        output={id,title:deal?.Title||id,status:unknown?'unknown':'failed',message,code:e.code,traceId:e.traceId};
      }
      job.results.push(output);delete job.working;this.write('job',job);return this.status();
    }finally{this.busy=false;}
  }
  async alarm(){await this.ctx.storage.deleteAll();}
}

async function handle(request,env){
  const url=new URL(request.url),path=url.pathname;
  if(path==='/health')return json({ok:true,app:env.APP_KIND,configured:configured(env),openApiConfigured:Boolean(env.DIDAR_API_KEY&&env.DIDAR_API_BASE_URL)});
  if(path==='/manifest.json')return json({name:titles[env.APP_KIND],callbackUrl:url.origin+'/install/callback',iframeUrl:url.origin+'/didar/launch',scopes:env.APP_KIND==='edit'?['basicinfo','deals.fullaccess','contacts.fullaccess']:['basicinfo','deals','activities.fullaccess'],extension:{contentType:1,surfaceType:1,location:1}});
  if(path==='/install/start'){
    assertConfigured(env);if(!env.DIDAR_INSTALLATION_URL)throw fail('لینک نصب Developer Hub هنوز تنظیم نشده است.',503);
    const install=new URL(env.DIDAR_INSTALLATION_URL);if(install.origin!=='https://app.didar.me')throw fail('لینک نصب معتبر نیست.',503);
    // This app links no local user account. Use the exact official install URL.
    // Didar's documented source does not specify how to append state to its
    // matrix-parameter install link, so do not invent a query format here.
    return new Response(null,{status:302,headers:{Location:install.href}});
  }
  if(['/install/callback','/didar/callback'].includes(path)){
    if(request.method!=='GET')return json({error:'Method not allowed'},405);
    const code=url.searchParams.get('code');if(!code)return page('آدرس بازگشت نصب', 'این آدرس را در Callback URL اپ در Developer Hub دیدار ثبت کنید.');
    assertConfigured(env);if(code.length>2048||url.searchParams.getAll('code').length!==1)throw fail('کد نصب معتبر نیست.');
    const state=url.searchParams.get('state');if(state){if(!/^[\da-f-]{72}$/i.test(state))throw fail('state معتبر نیست.');const browser=request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-install=([\da-f-]+)/i)?.[1];if(!browser||!await call(record(env,'state:'+state),'stateTake',browser))throw fail('اعتبار درخواست نصب تمام شده است.');}
    // A direct Didar installation is supported without a local account link.
    // Deduplicate the one-time code in a durable receipt before the exchange.
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(code)))).map(x=>x.toString(16).padStart(2,'0')).join('');
    const receipt=record(env,'callback:'+digest);await call(receipt,'stateCreateOnce');
    const response=await fetch('https://app.didar.me/api/MarketplaceInstall/CompleteInstallation',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/json'},body:JSON.stringify({Code:code,ClientId:env.DIDAR_CLIENT_ID,ClientSecret:env.DIDAR_CLIENT_SECRET})});
    const b=await response.json();const d=b?.Response?.Data;
    if(!response.ok||b?.Response?.Succeeded!==true||!validId(d?.BizDomainId))throw fail('نصب کامل نشد؛ وضعیت نصب را در دیدار بررسی کنید.',502,'INSTALLATION_FAILED');
    await call(record(env,'install:'+d.BizDomainId.toLowerCase()),'saveInstallation',d);
    return page('نصب با موفقیت انجام شد','به دیدار برگردید؛ معاملات را انتخاب کنید و اپ را از منوی عملیات گروهی باز کنید.',200,[{href:'https://app.didar.me',label:'بازگشت به دیدار'}]);
  }
  if(path==='/didar/launch'){
    if(!url.searchParams.has('launchCode'))return page(titles[env.APP_KIND],'اپ را از منوی عملیات گروهی معاملات در دیدار باز کنید.');
    const run=await exchange(env,url.searchParams.get('launchCode'));validateContext(run.context);
    const sid=rand();await call(record(env,'run:'+sid),'open',run);
    const title=titles[env.APP_KIND];
    return new Response(`<!doctype html><html lang="fa" dir="rtl"${env.APP_KIND==='edit'?' class="light"':''}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${htmlEscape(title)}</title><link rel="stylesheet" href="/app.css"><script src="/app.js" defer></script></head><body class="embedded kind-${htmlEscape(env.APP_KIND)}"><main class="shell"><div class="badge">دیدار · عملیات گروهی</div><h1>${htmlEscape(title)}</h1><div id="app" aria-live="polite">در حال دریافت اطلاعات…</div></main><div id="bootstrap" hidden data-config="${htmlEscape(scriptJson({sid,kind:env.APP_KIND,title,appId:env.DIDAR_SDK_APP_ID||env.DIDAR_CLIENT_ID}))}"></div></body></html>`,{headers:{'Content-Type':'text/html; charset=utf-8'}});
  }
  if(path.startsWith('/api/')){
    if(request.method!=='POST')return json({error:'Method not allowed'},405);
    const origin=request.headers.get('origin');if(origin&&origin!==url.origin)throw fail('مبدأ درخواست معتبر نیست.',403);
    const sid=request.headers.get('x-run-session');if(!sid||! /^[\da-f-]{72}$/i.test(sid))throw fail('اجرای معتبر پیدا نشد.',401);
    const stub=record(env,'run:'+sid),input=await inputJson(request);
    if(path==='/api/bootstrap')return json(await call(stub,'catalog'));
    if(path==='/api/start')return json(await call(stub,'start',input));
    if(path==='/api/step')return json(await call(stub,'step'));
    if(path==='/api/status')return json(await call(stub,'status'));
    return json({error:'Not found'},404);
  }
  if(path==='/')return page(titles[env.APP_KIND],env.APP_KIND==='edit'?'مسئول معاملات انتخاب‌شده، و در صورت نیاز مسئول شخص و شرکت آن‌ها را در یک مرحله تغییر دهید.':'برای هر معاملهٔ انتخاب‌شده، فعالیتی با عنوان و نوع دلخواه بسازید.',200,[{href:'/install/start',label:'نصب در دیدار'},{href:'https://app.didar.me',label:'بازگشت به دیدار'}]);
  if(['/app.js','/app.css','/font.woff2','/persian-date.js'].includes(path))return env.ASSETS.fetch(request);
  return json({error:'Not found'},404);
}
export default {async fetch(request,env){try{return secure(await handle(request,env));}catch(e){console.error(JSON.stringify({event:'request_failed',status:e.status||500,code:e.code||'INTERNAL_ERROR',traceId:e.traceId,diagnostic:e.diagnostic}));return secure(new URL(request.url).pathname.startsWith('/api/')?json({error:e.status?e.message:'خطای موقت سرور؛ دوباره وضعیت را بررسی کنید.',code:e.code||'INTERNAL_ERROR',traceId:e.traceId,diagnostic:e.diagnostic},e.status||500):page('وضعیت اپ',e.status?e.message:'ارتباط با دیدار برقرار نشد؛ وضعیت عملیات را بررسی کنید.',e.status||502));}}};


