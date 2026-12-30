import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

test('identity change is allowlisted but remains behind live staff and target checks',()=>{
 const source=readFileSync(new URL('../supabase/functions/admin-drivers/index.ts',import.meta.url),'utf8')
 const allowlist=source.indexOf('"change_identity"')
 const liveStaff=source.indexOf('const rank=authority(member)')
 const rankCheck=source.indexOf('if(rank<2)return reply(')
 const targetCheck=source.indexOf('if(!await targetCanBeManaged(b.userId))')
 const change=source.indexOf('if(b.action==="change_identity")')
 const rpc=source.indexOf('exo_staff_change_identity')
 assert.ok(allowlist>0&&allowlist<liveStaff)
 assert.ok(liveStaff<rankCheck&&rankCheck<targetCheck&&targetCheck<change&&change<rpc)
 assert.match(source,/if\(b\.confirmed!==true\)/)
 assert.match(source,/!uuid\(b\.ticket\)/)
 assert.match(source,/p_ticket:b\.ticket,p_reason:reason/)
})
