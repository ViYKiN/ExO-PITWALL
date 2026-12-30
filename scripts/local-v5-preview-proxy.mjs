import http from 'node:http'

const routes=[
 ['/auth/v1',process.env.EXO_AUTH_TARGET||'http://127.0.0.1:54329'],
 ['/rest/v1',process.env.EXO_REST_TARGET||'http://127.0.0.1:54330'],
 ...process.env.EXO_STORAGE_TARGET?[['/storage/v1',process.env.EXO_STORAGE_TARGET]]:[],
 ...process.env.EXO_ENABLE_EDGE==='true'&&process.env.EXO_EDGE_TARGET?[['/functions/v1',process.env.EXO_EDGE_TARGET]]:[],
]
const origin='http://localhost:5174'
const server=http.createServer(async(req,res)=>{
 const corsOrigin=[origin,'http://127.0.0.1:5174'].includes(req.headers.origin)?req.headers.origin:origin
 res.setHeader('Access-Control-Allow-Origin',corsOrigin)
 res.setHeader('Vary','Origin')
 res.setHeader('Access-Control-Allow-Headers','apikey, authorization, content-type, x-client-info, x-supabase-api-version, prefer, range, accept-profile, content-profile')
 res.setHeader('Access-Control-Allow-Methods','GET, POST, PUT, PATCH, DELETE, OPTIONS')
 res.setHeader('Access-Control-Expose-Headers','content-range, location')
 if(req.method==='OPTIONS'){res.writeHead(204);res.end();return}
 if(req.url==='/health'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({environment:'local-v5-test',auth:'isolated',rest:'isolated'}));return}
 const route=routes.find(([prefix])=>req.url===prefix||req.url.startsWith(prefix+'/')||req.url.startsWith(prefix+'?'))
 if(!route){res.writeHead(503,{'Content-Type':'application/json'});res.end(JSON.stringify({message:'This service is disabled in the isolated local preview.'}));return}
 try{
  const [prefix,target]=route
  const body=await new Promise((resolve,reject)=>{const parts=[];req.on('data',chunk=>parts.push(chunk));req.on('end',()=>resolve(Buffer.concat(parts)));req.on('error',reject)})
  const headers={...req.headers}
  for(const key of ['host','content-length','connection','expect','transfer-encoding','proxy-connection'])delete headers[key]
  const upstream=await fetch(target+req.url.slice(prefix.length),{method:req.method,headers,body:body.length?body:undefined,redirect:'manual'})
  for(const [key,value] of upstream.headers)if(!['content-encoding','content-length','connection','transfer-encoding','access-control-allow-origin'].includes(key.toLowerCase()))res.setHeader(key,value)
  res.writeHead(upstream.status)
  res.end(Buffer.from(await upstream.arrayBuffer()))
 }catch(error){
  process.stderr.write(`Local proxy upstream error: ${error?.name||'Error'} ${error?.message||'unknown'} ${error?.cause?.code||''} ${error?.cause?.message||''}\n`)
  res.writeHead(502,{'Content-Type':'application/json'});res.end(JSON.stringify({message:'Isolated local API unavailable.'}))
 }
})
server.listen(Number(process.env.EXO_LISTEN_PORT||54328),process.env.EXO_LISTEN_HOST||'127.0.0.1',()=>process.stdout.write('Isolated V5 API ready\n'))
