export function platformLabel(row){
 const modern=Object.prototype.hasOwnProperty.call(row,'verifiedPlatform')
 const reported=modern?row.platform:null
 const evidence=modern?row.verifiedPlatform:row.verified?row.platform:null
 if(reported)return `${reported} (self-reported)${evidence&&evidence!==reported?` · ${evidence} (verification evidence)`:''}`
 return evidence?`${evidence} (verification evidence)`:'Platform not recorded'
}
