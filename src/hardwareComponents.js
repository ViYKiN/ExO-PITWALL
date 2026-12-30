// Console accessories are usable through their documented matching bases.
// Cross-brand USB peripherals are listed only for historical PC profiles.
export const steeringWheelCatalog={
 Fanatec:[
  {name:'CSL Steering Wheel GT3',platforms:['PS5','Xbox']},
  {name:'CSL Elite Steering Wheel WRC',platforms:['PS5','Xbox']},
  {name:'ClubSport Steering Wheel Formula V2.5X',platforms:['PS5','Xbox']},
  {name:'ClubSport Steering Wheel Formula V2.5',platforms:['PS5']},
  {name:'ClubSport Steering Wheel RS',platforms:['PS5']},
  {name:'Gran Turismo DD Pro steering wheel',platforms:['PS5']},
 ],
 Thrustmaster:[
  {name:'Ferrari 488 GT3 Wheel Add-On',platforms:['PS5','Xbox'],detachable:true},
  {name:'Formula Wheel Add-On Ferrari SF1000 Edition',platforms:['PS5','Xbox'],detachable:true},
  {name:'TM Open Wheel Add-On',platforms:['PS5','Xbox'],detachable:true},
  {name:'Ferrari F1 Wheel Add-On',platforms:['PS5','Xbox'],detachable:true},
  {name:'T300 / TX integrated wheel',platforms:['PS5','Xbox']},
 ],
 Logitech:[
  {name:'PRO Racing Wheel rim',platforms:['PS5','Xbox']},
  {name:'RS Wheel Hub / RS Track Wheel',platforms:['PS5','Xbox']},
  {name:'G29 integrated wheel',platforms:['PS5']},
  {name:'G920 integrated wheel',platforms:['Xbox']},
  {name:'G923 integrated wheel (PlayStation)',platforms:['PS5']},
  {name:'G923 integrated wheel (Xbox)',platforms:['Xbox']},
 ],
 'MOZA Racing':[
  {name:'ESX Steering Wheel',platforms:['Xbox','PS5']},
  {name:'ES Pro Steering Wheel',platforms:['PS5']},
 ],
}
export const pedalCatalog={
 Fanatec:['CSL Pedals','CSL Pedals LC','CSL Elite Pedals V2','ClubSport Pedals V3','ClubSport Pedals V3 Inverted'],
 Thrustmaster:['T2PA','T2PM','T3PA','T3PA-PRO','T3PM','T-LCM Pedals','Raceline Pedals III','Raceline Pedals III LC'],
 Logitech:['G29 pedals','G920 pedals','G923 pedals','PRO Racing Pedals','RS Pedals'],
 'MOZA Racing':['SR-P Lite Pedals','SRP Lite2 Pedals'],
}
export const wheelChoices=(brand,platform,model)=>{
 const list=steeringWheelCatalog[brand]||[]
 if(brand==='Logitech')return list.filter(item=>item.platforms.includes(platform)&&(model.startsWith('PRO')?item.name==='PRO Racing Wheel rim':model.startsWith('RS50')?item.name.startsWith('RS Wheel Hub'):model.startsWith('G29')?item.name==='G29 integrated wheel':model.startsWith('G920')?item.name==='G920 integrated wheel':model.startsWith('G923')?item.name.includes('G923 integrated'):false)).map(item=>item.name)
 if(brand==='MOZA Racing')return list.filter(item=>item.platforms.includes(platform)&&(model==='R3'?item.name==='ESX Steering Wheel':model==='R5S Pro'?item.name==='ES Pro Steering Wheel':model==='R16S Ultra'?(platform==='Xbox'?item.name==='ESX Steering Wheel':true):false)).map(item=>item.name)
 if(brand==='Thrustmaster'&&/^(T150|T128|T248|TMX)/.test(model))return []
 return list.filter(item=>item.platforms.includes(platform)).map(item=>item.name)
}
export const pedalChoices=(brand,platform,model='')=>{
 if(!pedalCatalog[brand]||!['PS5','Xbox','PC'].includes(platform))return []
 if(brand==='Logitech')return model.startsWith('G29')?['G29 pedals']:model.startsWith('G920')?['G920 pedals']:model.startsWith('G923')?['G923 pedals']:model.startsWith('PRO')||model.startsWith('RS50')?['PRO Racing Pedals','RS Pedals']:[]
 if(brand==='MOZA Racing')return model==='R3'?['SR-P Lite Pedals']:model==='R5S Pro'?['SRP Lite2 Pedals']:model==='R16S Ultra'?pedalCatalog[brand]:[]
 return pedalCatalog[brand]
}
export function validAccessories(profile,original){
 if(original&&original.brand===profile.brand&&original.platform===profile.platform&&original.rim===profile.rim&&original.pedals===profile.pedals)return true
 if(profile.rim&&Object.values(steeringWheelCatalog).flat().some(item=>item.name===profile.rim)&&!wheelChoices(profile.brand,profile.platform,profile.model).includes(profile.rim))return false
 if(profile.pedals&&Object.values(pedalCatalog).flat().includes(profile.pedals)&&!pedalChoices(profile.brand,profile.platform,profile.model).includes(profile.pedals))return false
 return true
}
