// Only navigation preferences and a short-lived invitation secret are stored
// in this browser tab. Never store private driver or team records here.
export const TEAM_TABS=['My Team','Find Teams','Invitations & Applications']
const inviteKey='exo-team-invite-v1'
export function tabStorage(){try{return window.sessionStorage}catch{return null}}
export function validInviteToken(value){return typeof value==='string'&&/^[0-9a-f]{64}$/.test(value)}
export function readChoice(storage,key,choices,fallback){
 try{const value=storage.getItem(key);return choices.includes(value)?value:fallback}catch{return fallback}
}
export function saveChoice(storage,key,value){try{storage.setItem(key,value)}catch{}}
export function inviteFromHash(hash){
 const match=typeof hash==='string'&&hash.match(/^#team-invite=([0-9a-f]{64})$/)
 return match?match[1]:null
}
export function readPendingInvite(storage){try{const token=storage.getItem(inviteKey);return validInviteToken(token)?token:null}catch{return null}}
export function captureTeamInvite(location,history,storage){
 const token=inviteFromHash(location.hash)
 if(token){
  try{storage.setItem(inviteKey,token);history.replaceState(history.state,'',location.pathname+location.search)}catch{}
  return token
 }
 return readPendingInvite(storage)
}
export function clearTeamInvite(storage,location,history){try{storage.removeItem(inviteKey)}catch{};if(location&&inviteFromHash(location.hash)){try{history.replaceState(history.state,'',location.pathname+location.search)}catch{}}}
export function teamInviteUrl(location,token){
 if(!validInviteToken(token))throw Error('Invalid invite token.')
 return location.origin+location.pathname+'#team-invite='+token
}
