// Run only against the isolated local Supabase stack. Reads local keys from stdin.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {resolve} from 'node:path'
import {build} from 'rolldown'
import {createClient} from '@supabase/supabase-js'

const input=JSON.parse(await new Promise((done,fail)=>{
 let raw='';process.stdin.setEncoding('utf8');process.stdin.on('data',chunk=>raw+=chunk)
 process.stdin.on('end',()=>done(raw));process.stdin.on('error',fail)
}))
const url='http://127.0.0.1:54321'
const authUrl='http://127.0.0.1:54339'
const admin=createClient(url,input.service,{auth:{persistSession:false,autoRefreshToken:false}})
const email=label=>`${label}-${randomUUID()}@example.com`
const password=()=>`Aa1!${randomUUID()}`
const roles=[
 {id:'7001',name:'Pitwall Founder',managed:false},
 {id:'7002',name:'Pitwall Admin',managed:false},
 {id:'7003',name:'Pitwall Staff',managed:false},
]
let rank=1,actorDiscord='800000000000000001',actorToken='',actorId='',testerId='',invitedId=''
const nativeFetch=globalThis.fetch
globalThis.fetch=async (resource,options)=>{
 const target=String(resource)
 if(target==='https://discord.com/api/v10/guilds/900000000000000001/roles')return Response.json(roles)
 if(target===`https://discord.com/api/v10/guilds/900000000000000001/members/${actorDiscord}`)
  return Response.json({user:{id:actorDiscord,username:'Local Staff',bot:false},pending:false,roles:[roles[3-rank].id]})
 if(target.startsWith('https://discord.com/'))throw Error('Unexpected Discord call')
 return nativeFetch(resource,options)
}
globalThis.__createClient=createClient
globalThis.Deno={env:{get:key=>({SUPABASE_URL:url,SUPABASE_SERVICE_ROLE_KEY:input.service,DISCORD_GUILD_ID:'900000000000000001',DISCORD_BOT_TOKEN:'local-mock-only'}[key]||'')},serve:handler=>{globalThis.__betaHandler=handler}}
const output=await build({input:resolve('supabase/functions/admin-drivers/index.ts'),plugins:[{
 name:'local-supabase-import',resolveId(source){if(source.startsWith('npm:@supabase/'))return '\0local-supabase'},
 load(id){if(id==='\0local-supabase')return 'export const createClient=globalThis.__createClient;'}
}]})
await import(`data:text/javascript;base64,${Buffer.from(output.output[0].code).toString('base64')}`)
const call=async body=>{
 const response=await globalThis.__betaHandler(new Request(url+'/functions/v1/admin-drivers',{
  method:'POST',headers:{Origin:'http://localhost:5174',Authorization:`Bearer ${actorToken}`,'Content-Type':'application/json'},body:JSON.stringify(body)
 }))
 return {status:response.status,data:await response.json()}
}
try{
 const actorEmail=email('beta-actor'),actorPassword=password()
 const madeActor=await admin.auth.admin.createUser({email:actorEmail,password:actorPassword,email_confirm:true})
 assert.ifError(madeActor.error);actorId=madeActor.data.user.id
 const link=await admin.from('discord_links').insert({user_id:actorId,discord_user_id:actorDiscord,discord_username:'Local Staff'})
 assert.ifError(link.error)
 const signed=await fetch(authUrl+'/token?grant_type=password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:actorEmail,password:actorPassword})}).then(r=>r.json())
 assert.ok(signed.access_token);actorToken=signed.access_token
 const madeTester=await admin.auth.admin.createUser({email:email('beta-tester'),password:password(),email_confirm:true})
 assert.ifError(madeTester.error);testerId=madeTester.data.user.id
 const tracked=await admin.from('exo_beta_invites').insert({user_id:testerId,email:madeTester.data.user.email,invited_by:actorId})
 assert.ifError(tracked.error)
 assert.equal((await call({action:'beta_list'})).status,403)
 assert.equal((await call({action:'beta_pro',userId:testerId,grant:true,days:2,confirmed:true})).status,403)
 rank=2
 assert.equal((await call({action:'beta_list'})).status,200)
 assert.equal((await call({action:'beta_pro',userId:testerId,grant:true,days:2,confirmed:true})).status,200)
 let grant=await admin.from('exo_driver_pro_entitlements').select('expires_at,revoked_at,source').eq('user_id',testerId).single()
 assert.ifError(grant.error);assert.equal(grant.data.source,'complimentary');assert.equal(grant.data.revoked_at,null)
 rank=3
 assert.equal((await call({action:'beta_pro',userId:testerId,grant:false,confirmed:true})).status,200)
 grant=await admin.from('exo_driver_pro_entitlements').select('revoked_at').eq('user_id',testerId).single()
 assert.ok(grant.data.revoked_at)
 const inviteEmail=email('beta-friend')
 const invited=await call({action:'beta_invite',email:inviteEmail,confirmed:true})
 assert.equal(invited.status,200,invited.data.message)
 const rows=await admin.from('exo_beta_invites').select('user_id').eq('email',inviteEmail).single()
 assert.ifError(rows.error);invitedId=rows.data.user_id
 const ungranted=await admin.from('exo_driver_pro_entitlements').select('user_id').eq('user_id',invitedId)
 assert.equal(ungranted.data.length,0)
 console.log('Local Edge API: staff denied; Admin grant; Founder revoke and invite; invitation starts BASIC: PASS')
}finally{
 for(const id of [invitedId,testerId,actorId])if(id)await admin.auth.admin.deleteUser(id)
 globalThis.fetch=nativeFetch
}
