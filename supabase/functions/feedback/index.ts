import {createClient} from 'npm:@supabase/supabase-js@2'
import {corsHeaders, isAllowedOrigin} from '../_shared/allowed-origin.js'
import {validateFeedback, feedbackDestination, discordFeedbackMessage} from '../_shared/feedback.js'

const channels = {bugs:'1588500921837682719',feedback:'1588499821239607447'}
const baseHeaders = {'Access-Control-Allow-Headers':'authorization, content-type', 'Access-Control-Allow-Methods':'POST, OPTIONS', 'Content-Type':'application/json', 'Cache-Control':'no-store', 'Vary':'Origin'}
const reply = (status:number, message:string, sent=false, headers:Record<string,string>=baseHeaders) =>
  new Response(JSON.stringify({message,sent}),{status,headers})

Deno.serve(async request => {
  const origin=request.headers.get('Origin')
  const headers=corsHeaders(origin,baseHeaders)
  if(request.method==='OPTIONS')return isAllowedOrigin(origin)?new Response(null,{status:204,headers}):reply(403,'Origin not allowed.',false,headers)
  if(request.method!=='POST')return reply(405,'Method not allowed.',false,headers)
  if(!isAllowedOrigin(origin))return reply(403,'Origin not allowed.',false,headers)
  if(!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')||''))return reply(415,'JSON required.',false,headers)
  const bearer=request.headers.get('Authorization')||''
  if(!/^Bearer [^\s]+$/.test(bearer)||bearer.length>4096)return reply(401,'Sign in required.',false,headers)
  if(Number(request.headers.get('Content-Length'))>4096)return reply(413,'Feedback is too long.',false,headers)
  let submission
  try {
    const raw=await request.text()
    if(raw.length>4096)return reply(413,'Feedback is too long.',false,headers)
    submission=validateFeedback(JSON.parse(raw))
  }catch{return reply(400,'Invalid feedback.',false,headers)}
  if(!submission)return reply(400,'Invalid feedback.',false,headers)
  const url=Deno.env.get('SUPABASE_URL')
  const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const bot=Deno.env.get('DISCORD_BOT_TOKEN')
  if(!url||!key||!bot)return reply(503,'Feedback is unavailable.',false,headers)
  try {
    const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}})
    const {data:{user},error:authError}=await db.auth.getUser(bearer.slice(7))
    if(authError||!user||user.is_anonymous)return reply(401,'Sign in required.',false,headers)
    const {data:allowed,error:rateError}=await db.rpc('exo_claim_feedback_slot',{p_user:user.id})
    if(rateError)return reply(503,'Feedback is unavailable.',false,headers)
    if(allowed!==true)return reply(429,'Please wait before sending more feedback.',false,headers)
    const destination=feedbackDestination(submission.category)
    const discord=await fetch(`https://discord.com/api/v10/channels/${channels[destination]}/messages`,{
      method:'POST',
      headers:{'Authorization':'Bot '+bot,'Content-Type':'application/json'},
      body:JSON.stringify(discordFeedbackMessage(submission)),
      redirect:'error',
      signal:AbortSignal.timeout(8000),
    })
    if(!discord.ok)return reply(503,'Feedback could not be delivered.',false,headers)
    const message=await discord.json()
    if(!/^[1-9]\d{0,19}$/.test(String(message?.id||''))||message.channel_id!==channels[destination])
      return reply(503,'Feedback delivery could not be confirmed.',false,headers)
    return reply(200,'Feedback delivered.',true,headers)
  }catch{return reply(503,'Feedback could not be delivered.',false,headers)}
})
