import {bestRecords,eligibleForRating,referenceFor,rank,cutoffTime,RANKS,RANK_LIMITS} from './performance.js'

export function nextRatingTarget(ms,reference){
 const rating=rank(ms,reference)
 const index=RANKS.indexOf(rating)
 if(index<=0)return null
 const target=RANKS[index-1]
 const cutoff=cutoffTime(reference,RANK_LIMITS[index-1])
 return {rating:target,cutoff,improvement:Math.max(0,ms-cutoff)}
}
export function performanceProAnalysis(records,benchmarks){
 const rated=[],pending=[],unrated=[]
 for(const record of bestRecords(records)){
  if(!eligibleForRating(record)){unrated.push(record);continue}
  const reference=referenceFor(benchmarks,record)
  if(!reference){pending.push(record);continue}
  rated.push({record,reference,rating:rank(record.milliseconds,reference),ratio:record.milliseconds/reference,target:nextRatingTarget(record.milliseconds,reference)})
 }
 const distribution=Object.fromEntries(RANKS.map(r=>[r,rated.filter(item=>item.rating===r).length]))
 const circuits=new Map()
 for(const item of rated){const key=item.record.track;const old=circuits.get(key)||{track:key,count:0,total:0};old.count++;old.total+=item.ratio;circuits.set(key,old)}
 const rankedCircuits=[...circuits.values()].map(item=>({...item,mean:item.total/item.count})).sort((a,b)=>a.mean-b.mean||a.track.localeCompare(b.track))
 return {rated,pending,unrated,distribution,strongest:rankedCircuits[0]||null,weakest:rankedCircuits.at(-1)||null}
}
