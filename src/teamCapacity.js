// SPDX-License-Identifier: GPL-3.0-only
// Marketing values mirror the server policy. Live availability is always server supplied.
export const TEAM_CAPACITY_LIMITS=Object.freeze({BASIC:5,PRO:50})
export const TEAM_MEMBERSHIP_LIMITS=Object.freeze({BASIC:1,PRO:2})
export const TEAM_OWNERSHIP_LIMITS=Object.freeze({BASIC:1,PRO:2})
export function teamCapacityView(value){
 if(!value||!['BASIC','PRO'].includes(value.tier)||!Number.isSafeInteger(value.limit)||value.limit<1||!Number.isSafeInteger(value.members)||value.members<0)return null
 const {tier,limit,members}=value
 const spaces=Math.max(0,limit-members)
 return {tier,limit,members,spaces,full:spaces===0,over:members>limit,percent:Math.min(100,Math.round(members/limit*100))}
}
