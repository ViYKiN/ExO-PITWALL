// SPDX-License-Identifier: GPL-3.0-only
export const PROMOTION_MESSAGE = 'No links, advertising or external promotion are allowed on ExOPITWALL.'
const normalize = value => value.normalize('NFKC').toLowerCase().replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g,'').replace(/\s*(?:\[\s*dot\s*\]|\(\s*dot\s*\)|\[\.\]|\(\.\))\s*/g,'.')
const prohibited = [
 /(?:https?|hxxps?|ftp)\s*:\s*\/+|www\s*\./i,
 /(?:discord\s*(?:\.|\s+dot\s+)\s*(?:gg|com|app)|discord\s+(?:invite|server\s+link)|(?:discord|joinchat)\s*\/)/i,
 /(?:^|[^a-z0-9])(?:[a-z0-9-]+\s*\.\s*)+(?:com|net|org|gg|io|co|uk|tv|me|dev|app|xyz|link|info|racing|club|shop|store|online|social|live|eu|us|de|fr|au|ca|ly|bio|site|page)(?:$|[^a-z0-9])/i,
 /(?:^|[^a-z0-9])(?:twitch|youtube|tiktok|instagram|facebook|discord)\s*[:：]\s*[@a-z0-9]|(?:^|[^a-z0-9])(?:check out|visit)\s+(?:my|our)\s+(?:channel|website|shop|store|server)/i,
 /[a-z0-9._%+-]+\s*@\s*[a-z0-9.-]+\s*\.\s*[a-z]{2,}/i,
 /(?:^|[^a-z0-9])(?:follow|subscribe)\s+(?:me|us|our|my|to\s+(?:my|our))|(?:^|[^a-z0-9])join\s+(?:my|our|the)\s+(?:discord|server|community|league)|(?:^|[^a-z0-9])(?:promo|discount|referral|affiliate)\s+code|(?:^|[^a-z0-9])(?:buy now|shop now|paid promotion|sponsored by|advertise here)(?:$|[^a-z0-9])/i
]
export function hasPromotion(value) {
 return typeof value==='string' && prohibited.some(re=>re.test(normalize(value)))
}
export function containsPromotion(value) {
 if(typeof value==='string')return hasPromotion(value)
 if(Array.isArray(value))return value.some(containsPromotion)
 if(value&&typeof value==='object')return Object.entries(value).some(([k,v])=>hasPromotion(k)||containsPromotion(v))
 return false
}
// Existing untouched private rows can still be deleted or exported; check new/changed rows only.
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])):value
export function changedRecordsHavePromotion(previous,next){
 if(!Array.isArray(next))return true
 const old=new Set((Array.isArray(previous)?previous:[]).map(v=>JSON.stringify(canonical(v))))
 return next.some(v=>!old.has(JSON.stringify(canonical(v)))&&containsPromotion(v))
}
export function validateTeam(form){
 const name=form.name.trim(),tag=form.tag.trim(),about=form.about.trim()
 if(name.length<2||name.length>80)return 'Team name must contain 2–80 characters.'
 if(!/^[A-Za-z0-9]{2,16}$/.test(tag))return 'Abbreviation must contain 2–16 letters or numbers.'
 if(about.length>500)return 'Team description must contain no more than 500 characters.'
 if(!['applications','invite_only','closed'].includes(form.recruitment))return 'Choose a recruitment method.'
 if([name,tag,about].some(hasPromotion))return PROMOTION_MESSAGE
 return ''
}
