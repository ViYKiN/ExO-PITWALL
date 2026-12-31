import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {allowedOrigins,corsHeaders,isAllowedOrigin} from '../supabase/functions/_shared/allowed-origin.js'

const source = path => readFileSync(new URL(path,import.meta.url),'utf8')
const functions = [
 '../supabase/functions/admin-drivers/index.ts',
 '../supabase/functions/member-support/index.ts',
 '../supabase/functions/discord-link/index.ts',
 '../supabase/functions/lap-verification/index.ts',
]

test('CORS allows only the exact production and existing local origins',()=>{
 assert.deepEqual(allowedOrigins,['http://localhost:5174','https://exo-pitwall.vercel.app'])
 for(const origin of allowedOrigins){
  assert.equal(isAllowedOrigin(origin),true)
  assert.equal(corsHeaders(origin,{'Vary':'Origin'})['Access-Control-Allow-Origin'],origin)
 }
 for(const origin of [null,'','http://exo-pitwall.vercel.app','https://exo-pitwall.vercel.app.evil.test','https://other.vercel.app','http://127.0.0.1:5174']){
  assert.equal(isAllowedOrigin(origin),false)
  assert.equal(corsHeaders(origin,{'Vary':'Origin'})['Access-Control-Allow-Origin'],undefined)
 }
})

test('four browser functions use the allowlist without bypassing existing authorization',()=>{
 for(const path of functions){
  const code=source(path)
  assert.match(code,/corsHeaders\(origin,\s*baseHeaders\)/)
  assert.match(code,/isAllowedOrigin\(origin\)/)
  assert.match(code,/getUser\(/)
  assert.doesNotMatch(code,/Access-Control-Allow-Origin['"]?:\s*['"]\*['"]/)
 }
 const support=source(functions[1])
 assert.match(support,/secureEqual\(req\.headers\.get\("x-exo-role-sync"\)/)
 assert.match(support,/!scheduled&&!isAllowedOrigin\(origin\)/)
 const discord=source(functions[2])
 assert.match(discord,/const redirectUri = origin! \+ "\/discord-link"/)
 assert.equal((discord.match(/redirect_uri: redirectUri/g)||[]).length,2)
 const client=source('../src/DiscordLink.jsx')
 assert.match(client,/isAllowedOrigin\(window\.location\.origin\)/)
})
