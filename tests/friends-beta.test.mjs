import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const read=path=>readFileSync(new URL(path,import.meta.url),'utf8')

test('friends beta keeps public signup closed while preserving password sign-in',()=>{
 const config=read('../supabase/config.toml')
 const account=read('../src/Account.jsx')
 assert.match(config,/\[auth\]\s*enable_signup\s*=\s*false/)
 assert.doesNotMatch(config,/\[auth\.email\][\s\S]*enable_signup\s*=\s*false/)
 assert.doesNotMatch(account,/supabase\.auth\.signUp\s*\(/)
 assert.match(account,/supabase\.auth\.signInWithPassword/)
})

test('beta controls use live Founder or Admin authorization and bounded existing entitlement',()=>{
 const edge=read('../supabase/functions/admin-drivers/index.ts')
 const sql=read('../supabase/sql/ExOPITWALL-V5-friends-beta.sql')
 assert.match(edge,/if\(rank<2\)return reply\("Only Founder or Admin can manage beta access\."/)
 assert.match(edge,/inviteUserByEmail/)
 assert.match(edge,/exo_beta_set_pro/)
 assert.match(sql,/p_days>90/)
 assert.match(sql,/v_ent\.source<>'complimentary'/)
 assert.match(sql,/REVOKE ALL ON FUNCTION public\.exo_beta_set_pro\(uuid,integer,boolean\) FROM PUBLIC,anon,authenticated/)
 assert.match(sql,/REVOKE ALL ON public\.exo_beta_invites FROM PUBLIC,anon,authenticated/)
})
