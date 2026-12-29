// SPDX-License-Identifier: GPL-3.0-only
export const MEMBERSHIP_PAGE='Membership'
export const MEMBERSHIP_EVENT='exo-open-membership'
// This routes UI only. The entitlement RPC and server-side policies still
// decide whether a user can read, create or edit private PRO data.
export function proDestination(item,access){
 return item.pro&&!(access?.allowed===true&&access.status==='allowed')?MEMBERSHIP_PAGE:item.name
}
export function openMembership(){
 window.dispatchEvent(new Event(MEMBERSHIP_EVENT))
}
