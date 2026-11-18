import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url),wranglerRequire=createRequire(require.resolve('wrangler'));
const {Miniflare,convertV4MiniflareOptions}=wranglerRequire('miniflare'),{build}=wranglerRequire('esbuild');
const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'];
const owner='33333333-3333-4333-8333-333333333333',type='44444444-4444-4444-8444-444444444444',biz='55555555-5555-4555-8555-555555555555',person='66666666-6666-4666-8666-666666666666',otherBiz='77777777-7777-4777-8777-777777777777';
const bundle=await build({entryPoints:[fileURLToPath(new URL('../src/worker.mjs',import.meta.url))],bundle:true,write:false,format:'esm',platform:'browser',external:['cloudflare:workers']});
const testScript=bundle.outputFiles[0].text;
// The installed workerd supports dates through September 25. Production config
// retains the current date; tests exercise the supported baseline runtime.
const mock=`const ids=${JSON.stringify(ids)},owner=${JSON.stringify(owner)},type=${JSON.stringify(type)},biz=${JSON.stringify(biz)},person=${JSON.stringify(person)},otherBiz=${JSON.stringify(otherBiz)};
let writes=[],codes=new Set();export default {async fetch(request){const url=new URL(request.url),p=url.pathname;
 const ok=r=>Response.json({Response:r});const jwt=tenant=>'header.'+btoa(JSON.stringify({biz_domain_id:tenant})).replace(/=/g,'')+'.signature';
 if(p==='/metrics')return Response.json(writes);
 if(url.hostname==='marketplace.didar.me'){
  if(p!=='/api/v1/runtime/token'||request.method!=='POST')return new Response('Unmocked '+p,{status:404});
  const b=await request.json();if(codes.has(b.launchCode))return Response.json({succeeded:false},{status:409});codes.add(b.launchCode);
  const accessToken=b.launchCode.includes('other-tenant')?jwt(otherBiz):b.launchCode.includes('tenant-claim')?jwt(biz):'RUNTIME-SECRET-NEVER-EXPOSE';
  return Response.json({succeeded:true,data:{accessToken,expiresInSeconds:300,context:{target:'extension',entityType:'deal',location:1,entityIds:ids}}});
 }
 if(url.hostname!=='app.didar.me')return new Response('Unmocked host '+url.hostname,{status:500});
 // Installation completion uses the client credentials, not the Open API key.
 if(p==='/api/MarketplaceInstall/CompleteInstallation')return Response.json({Response:{Succeeded:true,Data:{BizDomainId:biz,ApiKey:'INSTALL-KEY-SECRET',InstallationId:1,Scopes:[],InstalledAt:'2026-11-15T00:00:00Z'}}});
 if(request.method!=='POST'||url.searchParams.get('apikey')!=='API-KEY-TEST')return Response.json({Response:null,Message:'Unauthorized'},{status:401});
 if(p==='/api/User/List')return ok([{Id:owner,UserId:owner,DisplayName:'Test User'}]);
 if(p==='/api/activity/GetActivityType')return ok([{Id:type,Title:'Call',ShowInAddTask:true}]);
 if(p==='/api/search/search')return ok({List:[{Id:person,_tp:'contact',BizdomainId:biz,FirstName:'Person',IsDeleted:false},{Id:owner,_tp:'contact',BizdomainId:owner,FirstName:'Wrong tenant'}]});
 if(p==='/api/deal/getdealdetail'){const b=await request.json();return ok({Id:b.Id,BizDomainId:biz,Title:'Test Deal',PersonId:person,OwnerId:owner,Price:123,Items:[{Id:type,Quantity:9}]});}
 if(p==='/api/activity/save'){const b=await request.json();writes.push(b);if(b.Activity?.Title==='ambiguous')return Response.json({Response:null},{status:500});return ok({Id:crypto.randomUUID()});}
 if(p==='/api/deal/save_v2'){const b=await request.json();writes.push(b);return ok(b.Deal);}
 return new Response('Unmocked '+p,{status:500});}};`;
async function runtime(kind){
 const mf=new Miniflare(convertV4MiniflareOptions({workers:[{name:'app',modules:true,script:testScript,compatibilityDate:'2026-09-25',bindings:{APP_KIND:kind,DIDAR_CLIENT_ID:'CLIENT-TEST',DIDAR_CLIENT_SECRET:'CLIENT-SECRET-TEST',DIDAR_INSTALLATION_URL:'https://app.didar.me/developerhub/install;client_Id=test;redirect_uri=https%3A%2F%2Fapp.example%2Finstall%2Fcallback',STORAGE_KEY:'STORAGE-TEST',DIDAR_API_KEY:'API-KEY-TEST',DIDAR_API_BASE_URL:'https://app.didar.me'},durableObjects:{RECORDS:{className:'AppRecord',useSQLite:true}},outboundService:'mock'},{name:'mock',modules:true,script:mock,compatibilityDate:'2026-09-25'}]}));
 const worker=await mf.getWorker('app'),upstream=await mf.getWorker('mock');
 const launch=async(code='normal')=>{const r=await worker.fetch('https://app.example/didar/launch?launchCode='+code+'&didar_entity_ids=untrusted');const html=await r.text();assert.equal(r.status,200,html);assert.ok(!html.includes('RUNTIME-SECRET-NEVER-EXPOSE'));assert.ok(!html.includes('CLIENT-SECRET-TEST'));return html.match(/[0-9a-f-]{72}/)[0];};
 const api=async(sid,path,data={})=>{const r=await worker.fetch('https://app.example/api/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Run-Session':sid},body:JSON.stringify(data)});return {status:r.status,body:await r.json()};};
 return {mf,worker,launch,api,metrics:async()=>await(await upstream.fetch('https://mock/metrics')).json()};
}
test('Workers runtime: activities are linked to each server-authorized deal and duplicate clicks do not duplicate',async()=>{
 const r=await runtime('activities');try{const sid=await r.launch();const b=await r.api(sid,'bootstrap');assert.equal(b.status,200);assert.equal(b.body.count,2);
 assert.equal((await r.api(sid,'start',{title:'Call',activityTypeId:type,dealId:owner})).status,400);
 const input={title:'Call',activityTypeId:type,dueDate:'2025-03-21T05:40:00.000Z'};assert.equal((await r.api(sid,'start',input)).status,200);
 await Promise.all([r.api(sid,'step'),r.api(sid,'step')]);
 await r.api(sid,'step');await r.api(sid,'step');await r.api(sid,'start',input);
 const job=await r.api(sid,'status');assert.equal(job.body.done,true);assert.equal(job.body.results.filter(x=>x.status==='success').length,2);
 const writes=await r.metrics();assert.equal(writes.length,2);assert.deepEqual(writes.map(x=>x.Activity.DealId),ids);
 assert.deepEqual(writes.map(x=>x.Activity.DueDate),[input.dueDate,input.dueDate]);
 assert.ok(writes.every(x=>!x.Activity.Id&&!x.Activity.ContactIds));
 assert.equal((await r.worker.fetch('https://app.example/api/status',{method:'POST',headers:{'Content-Type':'application/json','X-Run-Session':sid,Origin:'https://evil.example'},body:'{}'})).status,403);
 }finally{await r.mf.dispose();}
});
test('Workers runtime: lookup is tenant-scoped, modifications preserve product quantities',async()=>{
 const r=await runtime('edit');try{const sid=await r.launch();await r.api(sid,'bootstrap');
 assert.equal((await r.api(sid,'start',{personId:person})).status,400);
 const found=await r.api(sid,'search',{kind:'person',query:'Person'});assert.equal(found.body.length,1);assert.equal(found.body[0].id,person);
 await r.api(sid,'start',{ownerId:owner,personId:person});await r.api(sid,'step');await r.api(sid,'step');
 const writes=await r.metrics();assert.equal(writes.length,2);assert.equal(writes[0].DealItems[0].Quantity,9);assert.equal(writes[0].Deal.Price,123);
 }finally{await r.mf.dispose();}
});
test('Workers runtime: uncertain writes are never retried and installation callbacks are deduplicated',async()=>{
 const r=await runtime('activities');try{const sid=await r.launch('ambiguous');await r.api(sid,'bootstrap');await r.api(sid,'start',{title:'ambiguous',activityTypeId:type});
 await r.api(sid,'step');await r.api(sid,'step');await r.api(sid,'step');
 const job=await r.api(sid,'status');assert.equal(job.body.results.filter(x=>x.status==='unknown').length,2);assert.equal((await r.metrics()).length,2);
 const receipt=await r.worker.fetch('https://app.example/install/callback?code=once');assert.equal(receipt.status,200);assert.ok(!(await receipt.text()).includes('INSTALL-KEY-SECRET'));
 assert.equal((await r.worker.fetch('https://app.example/install/callback?code=once')).status,409);
 }finally{await r.mf.dispose();}
});

test('Workers runtime: official install link is preserved and landing page has install action',async()=>{
 const r=await runtime('edit');try{
  const landing=await r.worker.fetch('https://app.example/');assert.equal(landing.status,200);assert.match(await landing.text(),/href="\/install\/start"/);
  const start=await r.worker.fetch('https://app.example/install/start',{redirect:'manual'});
  assert.equal(start.status,302);assert.equal(start.headers.get('location'),'https://app.didar.me/developerhub/install;client_Id=test;redirect_uri=https%3A%2F%2Fapp.example%2Finstall%2Fcallback');
 }finally{await r.mf.dispose();}
});

test('Workers runtime: a key from another business stops the run before any write',async()=>{
 for(const kind of ['edit','activities']){const r=await runtime(kind);try{
  const sid=await r.launch('other-tenant');const boot=await r.api(sid,'bootstrap');assert.equal(boot.status,403);assert.equal(boot.body.code,'TENANT_MISMATCH');
  assert.notEqual((await r.api(sid,'start',kind==='edit'?{ownerId:owner}:{title:'Call',activityTypeId:type})).status,200);
  await r.api(sid,'step');assert.equal((await r.metrics()).length,0);
 }finally{await r.mf.dispose();}}
});

test('Workers runtime: both apps bootstrap through Open API with a tenant-claim token and edit contact search works',async()=>{
 for(const kind of ['edit','activities']){const r=await runtime(kind);try{
  const sid=await r.launch('tenant-claim');const boot=await r.api(sid,'bootstrap');assert.equal(boot.status,200);assert.equal(boot.body.bizDomainId,biz);assert.equal(boot.body.users.length,1);
  assert.equal(boot.body.types.length,kind==='activities'?1:0);
  if(kind==='edit'){assert.equal(boot.body.contactSearchReady,true);assert.equal((await r.api(sid,'search',{kind:'person',query:'Person'})).body.length,1);}
 }finally{await r.mf.dispose();}}
});



