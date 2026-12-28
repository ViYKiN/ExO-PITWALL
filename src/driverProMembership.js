// SPDX-License-Identifier: GPL-3.0-only
export const HOUR=3600000,DAY=24*HOUR
// Server timestamps provide the time anchor; monotonic elapsed time prevents a
// changed device clock from extending the displayed entitlement.
export function decodeProStatus(data,receivedAt){
 if(!data||typeof data.active!=='boolean'||typeof data.server_now!=='string'||!Number.isFinite(receivedAt))throw Error('Invalid Driver PRO status')
 const serverNow=Date.parse(data.server_now)
 if(!Number.isFinite(serverNow))throw Error('Invalid Driver PRO server time')
 if(!data.active)return {active:false,serverNow,receivedAt}
 if(typeof data.granted_at!=='string'||(data.expires_at!==null&&typeof data.expires_at!=='string'))throw Error('Invalid Driver PRO dates')
 const granted=Date.parse(data.granted_at),expires=data.expires_at===null?null:Date.parse(data.expires_at)
 if(!Number.isFinite(granted)||granted>serverNow||expires!==null&&(!Number.isFinite(expires)||expires<=serverNow||expires<=granted))throw Error('Invalid Driver PRO dates')
 return {active:true,serverNow,receivedAt,granted,expires}
}
export function membershipView(membership,monotonicNow){
 if(!membership?.active||!Number.isFinite(monotonicNow))return {active:false}
 if(membership.expires===null)return {active:true,lifetime:true}
 const now=membership.serverNow+Math.max(0,monotonicNow-membership.receivedAt)
 const left=membership.expires-now
 if(left<=0)return {active:false}
 const hours=Math.floor(left/HOUR),days=Math.floor(hours/24),rest=hours%24
 const duration=hours<1?'Less than 1 hour':(days?days+' day'+(days===1?'':'s')+', ':'')+rest+' hour'+(rest===1?'':'s')
 return {active:true,lifetime:false,expires:membership.expires,duration,expiringSoon:left<7*DAY,progress:Math.min(100,Math.max(0,100*left/(membership.expires-membership.granted)))}
}
