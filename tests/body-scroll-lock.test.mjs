import test from 'node:test'
import assert from 'node:assert/strict'
import {acquireBodyScrollLock,setBodyScrollRestorePosition} from '../src/useBodyScrollLock.js'

test('overlapping account and More overlays freeze and restore the page once', () => {
  const style={position:'',top:'',width:'',overflow:'auto'}
  const calls=[]
  const doc={body:{style}}
  const view={scrollY:240,scrollTo:(...args)=>calls.push(args)}
  const closeAccount=acquireBodyScrollLock(doc,view)
  const closeMore=acquireBodyScrollLock(doc,view)
  assert.equal(style.position,'fixed')
  assert.equal(style.top,'-240px')
  assert.equal(style.overflow,'hidden')
  closeAccount()
  assert.equal(style.position,'fixed')
  closeMore()
  closeMore()
  assert.equal(style.position,'')
  assert.equal(style.overflow,'auto')
  assert.deepEqual(calls,[[0,240]])
})

test('choosing a category from More retains the normal scroll-to-top behavior', () => {
  const style={position:'',top:'',width:'',overflow:''}
  const calls=[]
  const unlock=acquireBodyScrollLock({body:{style}},{scrollY:400,scrollTo:(...args)=>calls.push(args)})
  setBodyScrollRestorePosition(0)
  unlock()
  assert.deepEqual(calls,[[0,0]])
})
