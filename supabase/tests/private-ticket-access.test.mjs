// Run: node --test supabase/tests/private-ticket-access.test.mjs (Node 24+).
// All Discord identities and requests are simulated; no connections to Discord or Supabase.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
const source=stripTypeScriptTypes(readFileSync(new URL('../functions/_shared/private-ticket-access.ts',import.meta.url),'utf8'),{mode:'transform'});
const helperUrl='data:text/javascript;base64,'+Buffer.from(source).toString('base64');
const h=await import(helperUrl);
const roles=[{name:'Pitwall Founder',id:'11'},{name:'Pitwall Admin',id:'12'},{name:'Pitwall Staff',id:'13'},{name:'Lap Verifier',id:'14'}];
const mk=(id,roles=[],extras={})=>({user:{id},roles,...extras});
const members=[mk('21',['11']),mk('22',['12']),mk('23',['13']),mk('24',['12','13']),mk('25',['14']),mk('26',['13'],{pending:true}),mk('27',['13'],{user:{id:'27',bot:true}}),mk('28',[])];
const ids=m=>m.map(x=>x.user.id);
test('role lists are exact, dynamic, disjoint as intended and fail closed',()=>{
 assert.deepEqual([...h.resolveTicketRoles(roles,'lap',[])],['11','12','13']);
 assert.deepEqual([...h.resolveTicketRoles(roles,'support',[])],['11','12']);
 assert.throws(()=>h.resolveTicketRoles([...roles,roles[0]],'support',[]));
 assert.throws(()=>h.resolveTicketRoles(roles.filter(r=>r.id!=='12'),'lap',[]));
 assert.throws(()=>h.resolveTicketRoles(roles,'lap',['13']));
});
test('creation invites correct role holders, never bots, pending members or ordinary Staff for support',async()=>{
 for (const [kind,expected] of [['lap',['21','22','24']],['support',['21','22','24']]]) {
  const writes=[];
  const discord=async(path,method)=>{
   if(path.endsWith('/roles'))return roles;
   if(path.includes('members?'))return members;
   if(path.includes('/guilds/1/members/')){const id=path.split('/').at(-1);return id==='23'?mk(id,[]):members.find(m=>m.user.id===id)}
   if(method==='PUT'){writes.push(path.split('/').at(-1));return null}
   throw Error(path);
  };
  await h.addCurrentTicketStaff(discord,'1','31','28',kind,[]);
  assert.deepEqual(writes,expected); // Staff 23 lost role during creation.
 }
});
test('current lap staff invited; account support excludes the Staff-only role',async()=>{
 for(const [kind,expected] of [['lap',['21','22','23','24']],['support',['21','22','24']]]){
  const writes=[];
  await h.addCurrentTicketStaff(async(path,method)=>{
   if(path.endsWith('/roles'))return roles;
   if(path.includes('members?'))return members;
   if(method==='PUT'){writes.push(path.split('/').at(-1));return null}
   return members.find(m=>m.user.id===path.split('/').at(-1));
  },'1','31','28',kind,[]);
  assert.deepEqual(writes,expected);
 }
});
test('guild and thread member pagination use the actual greatest snowflake',async()=>{
 let calls=[];
 const first=Array.from({length:1000},(_,i)=>mk(String(i+100),['13'])).reverse();
 const result=await h.listGuildStaff(async path=>{calls.push(path);return calls.length===1?first:[mk('1200',['13'])]},'1',new Set(['13']));
 assert.equal(result.length,1001);
 assert.ok(calls[1].endsWith('after=1099'));
 calls=[];
 const tm=await h.listThreadMembers(async path=>{calls.push(path);return calls.length===1?Array.from({length:100},(_,i)=>({user_id:String(i+100)})).reverse():[{user_id:'200'}]},'31');
 assert.equal(tm.length,101);assert.ok(calls[1].endsWith('after=199'));
});
test('private thread identity requires expected bot, guild, parent, type and non-invitable',()=>{
 const t={id:'31',guild_id:'1',parent_id:'2',owner_id:'3',type:12,thread_metadata:{invitable:false,archived:false}};
 assert.equal(h.validTicketThread(t,'31','1','2','3'),true);
 for(const patch of [{type:11},{owner_id:'4'},{parent_id:'4'},{guild_id:'4'},{thread_metadata:{invitable:true,archived:false}}])assert.equal(h.validTicketThread({...t,...patch},'31','1','2','3'),false);
});
test('scheduled worker revokes former staff, excludes support Staff, honours dual roles and restores closed archives',async()=>{
 const jobs=[
  {thread_id:'31',kind:'lap',driver_id:'28',closed:false,lease_token:'a'},
  {thread_id:'32',kind:'support',driver_id:'28',closed:false,lease_token:'b'},
  {thread_id:'33',kind:'lap',driver_id:'28',closed:true,lease_token:'c'},
 ];
 const threads=new Map(jobs.map(j=>[j.thread_id,{id:j.thread_id,guild_id:'1',parent_id:j.kind==='lap'?'2':'4',owner_id:'3',type:12,thread_metadata:{invitable:false,archived:j.closed,locked:j.closed}}]));
 const current=new Map([['31',new Set(['3','28','25','29'])],['32',new Set(['3','28','23','24','29'])],['33',new Set(['3','22','29'])]]);
 const writes=[];
 const response=(body,status=200)=>status===204?new Response(null,{status}):Response.json(body,{status});
 const oldFetch=globalThis.fetch,oldDeno=globalThis.Deno,oldCreate=globalThis.__testCreateClient;
 let handler, dbWrites=[];
 const env={DISCORD_ROLE_SYNC_SECRET:'test-secret',DISCORD_GUILD_ID:'1',DISCORD_SUBMISSIONS_CHANNEL_ID:'2',DISCORD_CLIENT_ID:'3',DISCORD_BOT_TOKEN:'fake',SUPABASE_URL:'https://test.invalid',SUPABASE_SERVICE_ROLE_KEY:'fake'};
 globalThis.Deno={env:{get:k=>env[k]},serve:fn=>{handler=fn}};
 globalThis.__testCreateClient=()=>({
  rpc:async()=>({data:jobs}),
  from:()=>{let set,thread;const chain={update(v){set=v;return chain},eq(key,v){if(key==='thread_id')thread=v;return chain},select(){return chain},async maybeSingle(){if(set)dbWrites.push({thread,...set});return {data:{thread_id:thread,closed:jobs.find(j=>j.thread_id===thread).closed}}}};return chain}
 });
 globalThis.fetch=async(url,init={})=>{
  const path=new URL(url).pathname.replace('/api/v10',''),method=init.method||'GET';
  if(path==='/users/@me')return response({id:'3',bot:true});
  if(path==='/guilds/1/roles')return response(roles);
  if(path==='/guilds/1/channels')return response([{id:'2',name:'lap-submissions',type:0},{id:'4',name:'account-support',type:0}]);
  if(path==='/guilds/1/members')return response(members);
  if(path.startsWith('/guilds/1/members/'))return response(members.find(m=>m.user.id===path.split('/').at(-1))||mk('29',[]));
  const [, ,tid,collection,member]=path.split('/');
  const t=threads.get(tid);
  if(collection==='thread-members'){
   if(method==='GET')return response([...current.get(tid)].map(user_id=>({user_id})));
   if(method==='DELETE'&&t.thread_metadata.archived)return response({code:50083},400);
   writes.push([method,tid,member]);
   if(method==='DELETE')current.get(tid).delete(member);else current.get(tid).add(member);
   return response(null,204);
  }
  if(method==='PATCH'){Object.assign(t.thread_metadata,JSON.parse(init.body));writes.push(['PATCH',tid,t.thread_metadata.archived]);return response(t)}
  if(t)return response(t);
  throw Error(path);
 };
 try{
  let s=readFileSync(new URL('../functions/discord-thread-access/index.ts',import.meta.url),'utf8');
  s=s.replace('import { createClient } from "npm:@supabase/supabase-js@2";','const createClient=globalThis.__testCreateClient;').replace('"../_shared/private-ticket-access.ts"',JSON.stringify(helperUrl));
  const js=stripTypeScriptTypes(s,{mode:'transform'});
  await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
  assert.equal((await handler(new Request('https://test.invalid',{method:'POST'}))).status,403);
  const result=await handler(new Request('https://test.invalid',{method:'POST',headers:{'x-exo-role-sync':'test-secret'}}));
  assert.equal(result.status,200,JSON.stringify(await result.clone().json()));
  assert.ok(current.get('31').has('23'));assert.ok(current.get('31').has('25'));assert.ok(!current.get('31').has('29'));
  assert.ok(!current.get('32').has('23'));assert.ok(current.get('32').has('24'));assert.ok(current.get('32').has('21'));
  assert.ok(!current.get('33').has('29'));assert.ok(!current.get('33').has('21'));
  assert.ok(threads.get('33').thread_metadata.archived);assert.ok(threads.get('33').thread_metadata.locked);
  assert.ok(!writes.some(w=>w[0]==='DELETE'&&['28','3'].includes(w[2])));
  assert.ok(dbWrites.some(w=>w.thread==='33'&&w.restore_archive===true));
  assert.ok(dbWrites.some(w=>w.thread==='33'&&w.restore_archive===false));
 }finally{globalThis.fetch=oldFetch;globalThis.Deno=oldDeno;globalThis.__testCreateClient=oldCreate}
});
