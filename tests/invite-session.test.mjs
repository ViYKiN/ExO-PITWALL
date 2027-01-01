import test from 'node:test'
import assert from 'node:assert/strict'
import { inviteSessionFromUrl, matchesInviteSession, recoverInviteSession } from '../src/inviteSession.js'

test('only a real invite callback token enables password setup', () => {
  const invite = inviteSessionFromUrl('https://exo-pitwall.vercel.app/?beta-invite=1#access_token=invite-token&refresh_token=refresh&type=invite')
  assert.deepEqual(invite, {access_token:'invite-token',refresh_token:'refresh'})
  assert.equal(matchesInviteSession(invite, {access_token:'invite-token',user:{id:'invited'}}), true)
  assert.equal(matchesInviteSession(invite, {access_token:'stale-token',user:{id:'existing'}}), false)
  assert.equal(matchesInviteSession(invite, null), false)
})

test('query marker, auth errors and recovery links cannot impersonate an invite callback', () => {
  assert.equal(inviteSessionFromUrl('https://exo-pitwall.vercel.app/?beta-invite=1'), null)
  assert.equal(inviteSessionFromUrl('https://exo-pitwall.vercel.app/?beta-invite=1#error=access_denied'), null)
  assert.equal(inviteSessionFromUrl('https://exo-pitwall.vercel.app/?beta-invite=1#access_token=other&type=recovery'), null)
  assert.equal(inviteSessionFromUrl('https://exo-pitwall.vercel.app/#access_token=other&refresh_token=refresh&type=invite'), null)
})

test('a lost mobile session is restored only from a complete invite callback', async () => {
  const invite={access_token:'invite-token',refresh_token:'refresh'}
  let used=null
  const auth={setSession:async credentials=>{used=credentials;return {data:{session:{access_token:credentials.access_token,user:{id:'invited'}}},error:null}}}
  assert.equal((await recoverInviteSession(auth,invite)).user.id,'invited')
  assert.equal(used,invite)
  assert.equal(await recoverInviteSession(auth,null),null)
  assert.equal((await recoverInviteSession({setSession:async()=>({data:{session:null},error:new Error('expired')})},invite)),null)
})
