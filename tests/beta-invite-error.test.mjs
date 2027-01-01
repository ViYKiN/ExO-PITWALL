import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {betaInviteFailure} from '../supabase/functions/_shared/beta-invite-error.js'

test('invitation failures identify account, rate limit and delivery causes',()=>{
 assert.match(betaInviteFailure({code:'email_exists',status:422}).message,/already exists/)
 assert.match(betaInviteFailure({code:'over_email_send_rate_limit',status:429}).message,/rate limiting/)
 assert.match(betaInviteFailure({code:'email_address_not_authorized',status:422}).message,/provider restrictions/)
 assert.match(betaInviteFailure({code:'email_send_failed',status:500}).message,/deliver/)
})

test('unknown Auth codes are actionable without reflecting unsafe error text',()=>{
 const failure=betaInviteFailure({code:'unexpected_failure',status:500,message:'private@example.com token-secret'})
 assert.match(failure.message,/unexpected_failure.*500/)
 assert.doesNotMatch(JSON.stringify(failure),/private@example.com|token-secret/)
 const unsafe=betaInviteFailure({code:'private@example.com token-secret',status:900})
 assert.deepEqual({code:unsafe.code,status:unsafe.status},{code:'unknown',status:null})
})

test('invitation server logging contains only the normalized code and status',()=>{
 const source=readFileSync(new URL('../supabase/functions/admin-drivers/index.ts',import.meta.url),'utf8')
 assert.match(source,/console\.error\("beta_invite Auth failure",\{code:failure\.code,status:failure\.status\}\)/)
})
