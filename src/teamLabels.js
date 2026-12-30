const roles={owner:'Owner',manager:'Manager',driver:'Driver'}

export function teamMembershipLabel(membership){
 const name=typeof membership?.name==='string'?membership.name.trim():''
 const tag=typeof membership?.tag==='string'?membership.tag.trim():''
 const role=roles[membership?.role]||'Member'
 return `${name?`${name} (${tag||'tag unavailable'})`:'Team details unavailable'} · ${role}`
}

export function selectedTeam(memberships,selectedId){
 return memberships.find(team=>team.teamId===selectedId)||memberships.find(team=>team.role==='owner')||memberships[0]
}
