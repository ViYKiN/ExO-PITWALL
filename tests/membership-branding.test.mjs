// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')

test('BASIC is free, PRO is premium, and comparison keeps ticks and locks',()=>{
 const m=read('src/Membership.jsx'),c=read('src/Membership.css')
 assert.match(m,/ExOPITWALL <span>BASIC<\/span>/)
 assert.match(m,/membership-plan-price">FREE</)
 assert.match(m,/ExOPITWALL <span>PRO<\/span>/)
 assert.match(m,/membership-plan-price">PREMIUM</)
 assert.match(m,/<th scope="col">BASIC<\/th><th scope="col">PRO<\/th>/)
 assert.match(m,/included\?'✓':'🔒'/)
 assert.match(c,/\.membership-plan-basic h2 span\{color:#b9c2cc\}/)
 assert.match(c,/\.membership-plan-pro \.membership-plan-price,\.membership-plan-pro h2 span\{color:var\(--accent/)
 assert.doesNotMatch(m,/\bPlanned\b/i)
 assert.match(m,/Purchasing is not available yet/)
})

test('private membership card uses confirmed account state and keeps expiry safeguards',()=>{
 const m=read('src/Membership.jsx'),c=read('src/DriverProMembership.jsx')
 assert.equal((m.match(/<DriverProStatusCard\b/g)||[]).length,1)
 assert.match(c,/if\(!allowed\)\{\s*if\(access.status==='standard'\)/)
 assert.match(c,/ExOPITWALL <span>BASIC<\/span>/)
 assert.match(c,/confirmed=membership\?\.active===true/)
 assert.match(c,/confirmed&&!membership.lifetime&&/)
 assert.match(c,/membership.duration/)
 assert.match(c,/dateFormat.format\(membership.expires\)/)
 assert.match(c,/Premium membership · dates unavailable/)
 assert.match(c,/if\(!showUnconfirmed\)return null/)
 assert.match(c,/onClick=\{access.refresh\}/)
})

test('membership branding does not rename the Standard race strategy or change entitlement navigation',()=>{
 const a=read('src/App.jsx'),p=read('src/ProAccess.jsx'),r=read('src/V5.jsx')
 assert.match(a,/'BASIC and PRO membership'/)
 assert.doesNotMatch(a,/'Standard and PRO membership'/)
 assert.match(r,/\{name:'Standard'\}/)
 assert.match(p,/Return to Standard/)
 assert.match(p,/status:old.data\?'allowed':'standard'/)
 assert.match(p,/destination===MEMBERSHIP_PAGE\)openMembership\(\)/)
})
