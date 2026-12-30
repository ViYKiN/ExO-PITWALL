const normalize=value=>String(value||'').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim().replace(/\s+/g,' ')
const score=(question,aliases)=>Math.max(0,...(Array.isArray(aliases)?aliases:[]).map(alias=>{
 const phrase=normalize(alias)
 return phrase&&(` ${question} `).includes(` ${phrase} `)?phrase.length:0
}))
export function coachResponse(bank,input){
 const question=normalize(input)
 if(question.length<5||question.length>500||!Array.isArray(bank?.topics))return null
 const custom=(bank.custom||[]).map(row=>({...row,score:score(question,[row.question,...(row.aliases||[])])+100})).filter(row=>row.score>100).sort((a,b)=>b.score-a.score)
 if(custom.length&&(!custom[1]||custom[0].score>custom[1].score))return {key:`custom:${custom[0].id}`,title:custom[0].question,answer:custom[0].answer,source:custom[0].source}
 const topics=bank.topics.map(row=>({...row,score:score(question,row.aliases)})).filter(row=>row.score>0).sort((a,b)=>b.score-a.score)
 if(!topics.length||topics[1]?.score===topics[0].score)return null
 const contexts=(bank.contexts||[]).filter(row=>row.id!=='general').map(row=>({...row,score:score(question,row.aliases)})).filter(row=>row.score>0).sort((a,b)=>b.score-a.score)
 if(contexts.length>1&&contexts[1].score===contexts[0].score)return null
 const topic=topics[0],context=contexts[0]||{id:'general',advice:''}
 return {key:`${topic.id}:${context.id}`,title:topic.title,category:topic.category,answer:topic.answer+(context.advice?' '+context.advice:''),source:topic.source}
}
