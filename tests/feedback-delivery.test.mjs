import test from 'node:test'
import assert from 'node:assert/strict'
import handler from '../api/feedback.js'
import {validateFeedback,feedbackDestination,discordFeedbackMessage} from '../supabase/functions/_shared/feedback.js'

test('BASIC and PRO feedback categories route to the intended private channels', () => {
  const input={category:'Bug Report',name:'Tester',message:'[V5 FEEDBACK TEST] Mobile menu failed'}
  assert.deepEqual(validateFeedback(input),input)
  assert.equal(feedbackDestination('Bug Report'),'bugs')
  assert.equal(feedbackDestination('Setup Conversion Error'),'bugs')
  for(const category of ['Feature Request','General Feedback','Other'])assert.equal(feedbackDestination(category),'feedback')
  const discord=discordFeedbackMessage({...input,message:'Please check @everyone and <@123>',name:'@here'})
  assert.equal(discord.embeds[0].color,0x00d4ff)
  assert.deepEqual(discord.allowed_mentions,{parse:[]})
  assert.equal(discord.embeds[0].description.includes('@everyone'),false)
  assert.equal(discord.embeds[0].fields[1].value.includes('@here'),false)
})

test('invalid, oversized and control-character submissions are rejected', () => {
  const base={category:'General Feedback',name:'',message:'Useful feedback'}
  assert.equal(validateFeedback({...base,category:'Unknown'}),null)
  assert.equal(validateFeedback({...base,message:'short'}),null)
  assert.equal(validateFeedback({...base,message:'a'.repeat(1501)}),null)
  assert.equal(validateFeedback({...base,name:'a'.repeat(81)}),null)
  assert.equal(validateFeedback({...base,message:'Hidden\u0000control'}),null)
})

test('Vercel handler forwards only authenticated same-origin requests and confirms delivery', async () => {
  const previousFetch=globalThis.fetch
  const previousUrl=process.env.VITE_SUPABASE_URL
  process.env.VITE_SUPABASE_URL='https://hjbkkiliaqqlygqlxkvz.supabase.co'
  let forwarded
  globalThis.fetch=async (url,options)=>{
    forwarded={url,options}
    return new Response(JSON.stringify({sent:true}),{status:200,headers:{'Content-Type':'application/json'}})
  }
  try{
    const request=new Request('https://exo-pitwall.vercel.app/api/feedback',{
      method:'POST',headers:{Origin:'https://exo-pitwall.vercel.app','Content-Type':'application/json',Authorization:'Bearer test-token'},
      body:JSON.stringify({category:'Bug Report',name:'',message:'[V5 TEST] Report'}),
    })
    const response=await handler.fetch(request)
    assert.equal(response.status,200)
    assert.deepEqual(await response.json(),{message:'Feedback delivered. Thank you.',sent:true})
    assert.equal(forwarded.url,'https://hjbkkiliaqqlygqlxkvz.supabase.co/functions/v1/feedback')
    assert.equal(forwarded.options.headers.Authorization,'Bearer test-token')
    assert.equal((await handler.fetch(new Request('https://exo-pitwall.vercel.app/api/feedback',{method:'POST',headers:{Origin:'https://untrusted.invalid','Content-Type':'application/json',Authorization:'Bearer test-token'},body:'{}'}))).status,403)
    assert.equal((await handler.fetch(new Request('https://exo-pitwall.vercel.app/api/feedback',{method:'POST',headers:{Origin:'https://exo-pitwall.vercel.app','Content-Type':'application/json'},body:'{}'}))).status,401)
  }finally{globalThis.fetch=previousFetch;if(previousUrl===undefined)delete process.env.VITE_SUPABASE_URL;else process.env.VITE_SUPABASE_URL=previousUrl}
})

test('Vercel handler never reports success when upstream delivery fails', async () => {
  const previousFetch=globalThis.fetch
  const previousUrl=process.env.VITE_SUPABASE_URL
  process.env.VITE_SUPABASE_URL='https://hjbkkiliaqqlygqlxkvz.supabase.co'
  globalThis.fetch=async ()=>new Response(JSON.stringify({sent:false}),{status:503})
  try{
    const request=new Request('https://exo-pitwall.vercel.app/api/feedback',{
      method:'POST',headers:{Origin:'https://exo-pitwall.vercel.app','Content-Type':'application/json',Authorization:'Bearer test-token'},
      body:JSON.stringify({category:'Bug Report',name:'',message:'[V5 TEST] Report'}),
    })
    const response=await handler.fetch(request)
    assert.equal(response.status,503)
    assert.equal((await response.json()).sent,false)
  }finally{globalThis.fetch=previousFetch;if(previousUrl===undefined)delete process.env.VITE_SUPABASE_URL;else process.env.VITE_SUPABASE_URL=previousUrl}
})
