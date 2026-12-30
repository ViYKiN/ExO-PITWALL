// Documented models. PC-only entries remain visible for historical profiles;
// Other / Custom makes no manufacturer compatibility claim.
export const hardwareSources={
 Fanatec:'https://www.fanatec.com/us/en/explorer/products/racing-wheels-wheel-bases/understanding-fanatec-xbox-compatibility/',
 'MOZA Racing':'https://support.mozaracing.com/en/support/solutions/articles/70000627811-wheel-base-faqs',
 Simagic:'https://simagic.com/collections/alpha',
 Simucube:'https://docs.simucube.com/Simucube%202/index.html',
 Logitech:'https://www.logitechg.com/en-gb/shop/p/pro-racing-wheel.941-000194',
 Thrustmaster:'https://support.thrustmaster.com/en/kb/1801-en/',
 'Asetek SimSports':'https://www.asetek.com/simsports/us/wp-content/uploads/sites/2/2024/03/Asetek-SimSports-Wheelbase-Quick-Start-Guide.pdf',
 VRS:'https://vrs.racing/hardware',
 'Cube Controls':'https://www.cubecontrols.com/wheel-base-details/',
 Cammus:'https://cammusracing.com/direct-drive-wheels-everything-you-need-to-know/',
 PXN:'https://pxnsupport.zendesk.com/hc/en-us/articles/5318417229854-PXN-Steering-Wheels-Compatibility',
 Conspit:'https://conspit.com/en/products/',
 'Leo Bodnar':'https://leobodnar.com/shop/index.php?cPath=101&main_page=index',
 AccuForce:'https://www.simxperience.com/shop/sx-afv2-0001-accuforce-pro-v2-steering-system-710',
}
const pc=['PC']
export const wheelbaseCatalog={
 Fanatec:{'ClubSport DD+':['PS5','Xbox'],'ClubSport DD':['Xbox'],'Gran Turismo DD Pro':['PS5','Xbox'],'CSL DD':['Xbox'],'CSL Elite Wheel Base+':['PS5','Xbox'],'CSL Elite Wheel Base V1.1':['Xbox'],'ClubSport Wheel Base V2.5':['Xbox'],'Podium DD1':['Xbox'],'Podium DD2':['Xbox']},
 'MOZA Racing':{R3:['Xbox'],'R5S Pro':['PS5'],'R16S Ultra':['PS5','Xbox'],R5:pc,R9:pc,R12:pc},
 Simagic:{'Alpha Mini':pc,Alpha:pc,'Alpha U':pc,'Alpha EVO Sport':pc,'Alpha EVO':pc,'Alpha EVO Pro':pc},
 Simucube:{'Simucube 2 Sport':pc,'Simucube 2 Pro':pc,'Simucube 2 Ultimate':pc,'Simucube 3 Sport':pc,'Simucube 3 Pro':pc,'Simucube 3 Ultimate':pc},
 Logitech:{'PRO Racing Wheel (PlayStation)':['PS5'],'PRO Racing Wheel (Xbox)':['Xbox'],'RS50 (PlayStation)':['PS5'],'RS50 (Xbox)':['Xbox'],'G29 Driving Force':['PS5'],'G920 Driving Force':['Xbox'],'G923 (PlayStation)':['PS5'],'G923 (Xbox)':['Xbox'],'G27 Driving Force':pc,'G25 Racing Wheel':pc},
 Thrustmaster:{T300:['PS5'],'T150':['PS5'],'T128 (PlayStation)':['PS5'],'T128 (Xbox)':['Xbox'],'T248 (PlayStation)':['PS5'],'T248 (Xbox)':['Xbox'],'T-GT':['PS5'],'T-GT II':['PS5'],'T598 (PlayStation)':['PS5'],'T598 (Xbox)':['Xbox'],TX:['Xbox'],TMX:['Xbox'],'TS-XW':['Xbox'],'TS-PC Racer':pc,T818:pc},
 'Asetek SimSports':{'La Prima':pc,Forte:pc,Invicta:pc},
 VRS:{DFP20:pc,'DFP15 G2':pc},
 'Cube Controls':{'VNM x Cube Controls':pc},
 Cammus:{C5:pc,C12:pc,'DDWB 15Nm':pc},
 PXN:{'V10 Pro':pc,'V10 Ultra':pc,'V12 DDL':pc},
 Conspit:{'ARES 12':pc,'ARES 20 Platinum':pc,'ARES APEX':pc},
 'Leo Bodnar':{'SimSteering2 Advanced':pc,'SimSteering2 Ultimate':pc},
 AccuForce:{'AccuForce Pro V2':pc},
}
export const wheelbaseModels=Object.fromEntries(Object.entries(wheelbaseCatalog).map(([brand,models])=>[brand,Object.keys(models)]))
export const modelChoices=brand=>wheelbaseModels[brand]||[]
export const modelSelection=(brand,model)=>!model?'':modelChoices(brand).includes(model)?model:'custom'
export const modelPlatforms=(brand,model)=>wheelbaseCatalog[brand]?.[model]||null
export const catalogueModels=(brand,filter)=>modelChoices(brand).filter(model=>filter==='All Platforms'||modelPlatforms(brand,model)?.includes(filter))
export const catalogueBrands=filter=>Object.keys(wheelbaseCatalog).filter(brand=>catalogueModels(brand,filter).length)
// https://www.playstation.com/en-us/accessories/dualsense-edge-wireless-controller/
// https://www.xbox.com/en-US/accessories/controllers/elite-wireless-controller-series-2
export const controllerModels={PS5:['DualSense wireless controller','DualSense Edge wireless controller'],Xbox:['Xbox Wireless Controller','Xbox Elite Wireless Controller Series 2','Xbox Elite Wireless Controller Series 2 Core']}
export const controllerChoices=platform=>platform==='All Platforms'?[...new Set(Object.values(controllerModels).flat())]:controllerModels[platform]||[]
export function validHardwareModel(profile,original){
 const brand=String(profile.brand||''),model=String(profile.model||'').trim()
 if(profile.type==='Controller'){
  if(brand!=='Controller')return false
  if(original?.type==='Controller'&&original.model===model&&original.platform===profile.platform)return true
  return !Object.values(controllerModels).some(models=>models.includes(model))||controllerChoices(profile.platform).includes(model)
 }
 if(!brand||!model)return false
 if(original&&original.brand===brand&&original.model===model&&original.platform===profile.platform)return true
 if(Object.entries(wheelbaseCatalog).some(([maker,models])=>maker!==brand&&Object.hasOwn(models,model)))return false
 const platforms=modelPlatforms(brand,model)
 return !platforms||platforms.includes(profile.platform)
}
