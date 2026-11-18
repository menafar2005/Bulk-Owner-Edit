import {test} from 'node:test';
import assert from 'node:assert/strict';
import {tenantFromExchangedToken,validateContext,usersList,typesList,validateInput,dealBody,contactBody,activityBody,openApi,OPEN_API} from '../src/core.mjs';
const env={DIDAR_API_KEY:'KEY-TEST',DIDAR_API_BASE_URL:'https://app.didar.me'};
const deal='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222',owner='33333333-3333-4333-8333-333333333333',person='44444444-4444-4444-8444-444444444444';
const catalog={users:[{id:owner}],types:[{id:other}]};
test('tenant is read only from the explicit claim in a server-exchanged token',()=>{
 const jwt=claims=>'header.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.signature';
 assert.equal(tenantFromExchangedToken(jwt({biz_domain_id:deal.toUpperCase()})),deal);
 for(const value of ['invalid',jwt({biz_domain_id:'invalid'}),jwt({biz_domain_id:'00000000-0000-0000-0000-000000000000'}),jwt({bizDomainId:deal})])assert.equal(tenantFromExchangedToken(value),null);
});
test('trusted context requires deal list/details and deduplicates IDs',()=>{
  assert.deepEqual(validateContext({target:'extension',location:1,entityType:'deal',entityIds:[deal,deal]}).entityIds,[deal]);
  for(const patch of [{entityType:'person'},{target:'settings_page'},{location:5},{entityIds:[]},{entityIds:['../outside']}])assert.throws(()=>validateContext({target:'extension',location:1,entityType:'deal',entityIds:[deal],...patch}));
});
test('users use a real UserId with Id fallback and exclude disabled users',()=>{
  assert.equal(usersList([{Id:deal,UserId:owner,DisplayName:'One'}])[0].id,owner);
  assert.equal(usersList([{Id:deal,UserId:'00000000-0000-0000-0000-000000000000'}])[0].id,deal);
  assert.deepEqual(usersList([{Id:deal,IsDisabled:true}]),[]);
  assert.deepEqual(typesList([{Id:other,Title:'Call'},{Id:deal,IsDisabled:true}]).map(x=>x.id),[other]);
});
test('bulk owner change requires a real business user and accepts only owner flags',()=>{
  assert.deepEqual(validateInput('edit',{ownerId:owner,includePerson:true},catalog),{ownerId:owner,includePerson:true,includeCompany:false});
  for(const data of [{},{ownerId:deal},{includePerson:true},{ownerId:owner,entityIds:[deal]},{ownerId:owner,personId:person},{ownerId:owner,includeCompany:'yes'}])assert.throws(()=>validateInput('edit',data,catalog));
});
test('read-modify-write preserves products, monetary values and untouched contacts',()=>{
  const snapshot={Id:deal,Title:'Deal',OwnerId:deal,PersonId:person,CompanyId:other,Price:12000,Items:[{Id:other,Quantity:7,UnitPrice:42}],LabelIds:[person],Fields:{Custom:'Keep'}};
  const body=dealBody(snapshot,{ownerId:owner},deal);
  assert.equal(body.Deal.OwnerId,owner);assert.equal(body.Deal.PersonId,person);assert.equal(body.Deal.CompanyId,other);assert.equal(body.Deal.Price,12000);
  assert.deepEqual(body.DealItems,snapshot.Items);assert.deepEqual(body.Deal.Fields,snapshot.Fields);assert.equal(snapshot.OwnerId,deal);
  assert.ok(!Object.hasOwn(dealBody({Id:deal,Title:'Test'},{ownerId:owner},deal),'DealItems'));
  assert.throws(()=>dealBody(snapshot,{ownerId:owner},other));
});
test('owner flags never change the deal person or company links',()=>{
 const chosen=validateInput('edit',{ownerId:owner,includePerson:true,includeCompany:true},catalog);
 const snapshot={Id:deal,Title:'Test',PersonId:person,CompanyId:other,OwnerId:deal,Price:125,Items:[{Id:person,Quantity:3}]};
 const body=dealBody(snapshot,chosen,deal);
 assert.equal(body.Deal.PersonId,person);assert.equal(body.Deal.CompanyId,other);assert.equal(body.Deal.OwnerId,owner);assert.equal(body.Deal.Price,125);assert.equal(body.DealItems[0].Quantity,3);
});
test('contact read-modify-write changes only OwnerId and keeps group memberships',()=>{
 const snapshot={Id:person,Type:'Person',FirstName:'A',LastName:'B',OwnerId:deal,CompanyId:other,MobilePhone:'0912',Fields:{F:'Keep'},Owner:{UserId:deal},Segments:[{Id:other,Title:'VIP'}]};
 const body=contactBody(snapshot,owner,person,'Person');
 assert.equal(body.Contact.OwnerId,owner);assert.equal(body.Contact.CompanyId,other);assert.equal(body.Contact.MobilePhone,'0912');assert.deepEqual(body.Contact.Fields,{F:'Keep'});
 assert.ok(!Object.hasOwn(body.Contact,'Owner'));assert.ok(!Object.hasOwn(body.Contact,'Segments'));assert.deepEqual(body.SegmentIds,[other]);assert.equal(snapshot.OwnerId,deal);
 assert.ok(!Object.hasOwn(contactBody({...snapshot,Segments:[]},owner,person,'Person'),'SegmentIds'));
 assert.throws(()=>contactBody(snapshot,owner,other,'Person'));
 assert.throws(()=>contactBody(snapshot,owner,person,'Company'));
 assert.throws(()=>contactBody({...snapshot,CanEdit:false},owner,person,'Person'));
 assert.throws(()=>contactBody({...snapshot,Segments:[{Title:'No id'}]},owner,person,'Person'));
});
test('activity is separate for each trusted deal, never posts Id or unrelated associations',()=>{
  const input=validateInput('activities',{title:' Call ',activityTypeId:other},catalog);
  const first=activityBody(deal,input,{OwnerId:owner}),second=activityBody(other,input,{OwnerId:owner});
  assert.equal(first.Activity.DealId,deal);assert.equal(second.Activity.DealId,other);assert.equal(first.Activity.Title,'Call');assert.equal(first.Activity.OwnerId,owner);
  for(const key of ['Id','CaseId','ContactIds'])assert.ok(!Object.hasOwn(first.Activity,key));
  assert.throws(()=>validateInput('activities',{title:'',activityTypeId:other},catalog));
  assert.throws(()=>validateInput('activities',{title:'Call',activityTypeId:deal},catalog));
});
test('API errors and ambiguous mutation outcomes are distinguished without retries',async()=>{
  let count=0;const fail=async()=>{count++;throw new Error('timeout');};
  await assert.rejects(openApi(env,OPEN_API.saveActivity,{Activity:{}},{mutation:true,fetcher:fail}),e=>e.code==='WRITE_OUTCOME_UNKNOWN');assert.equal(count,1);
  await assert.rejects(openApi(env,OPEN_API.users,undefined,{fetcher:fail}),e=>e.code==='UPSTREAM_UNAVAILABLE');
  await assert.rejects(openApi(env,OPEN_API.saveActivity,{},{mutation:true,fetcher:async()=>Response.json({},{status:500})}),e=>e.code==='WRITE_OUTCOME_UNKNOWN');
  await assert.rejects(openApi(env,OPEN_API.users,undefined,{fetcher:async()=>Response.json({},{status:401})}),e=>e.code==='API_KEY_REJECTED');
});
test('Open API requires a configured HTTPS base URL and API key',async()=>{
  const never=async()=>{throw new Error('must not be called');};
  await assert.rejects(openApi({},OPEN_API.users,undefined,{fetcher:never}),e=>e.code==='API_NOT_CONFIGURED');
  await assert.rejects(openApi({...env,DIDAR_API_BASE_URL:'http://app.didar.me'},OPEN_API.users,undefined,{fetcher:never}),e=>e.code==='API_NOT_CONFIGURED');
});
test('Open API sends a POST with the key in the query string and returns Response',async()=>{
  let seen;const fetcher=async(url,init)=>{seen={url:String(url),method:init.method,body:init.body};return Response.json({Response:{Id:'x'}});};
  assert.deepEqual(await openApi(env,OPEN_API.dealDetail,{Id:'x'},{fetcher}),{Id:'x'});
  assert.equal(seen.method,'POST');assert.equal(seen.url,'https://app.didar.me/api/deal/getdealdetail?apikey=KEY-TEST');assert.equal(seen.body,'{"Id":"x"}');
});
