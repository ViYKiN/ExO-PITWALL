import DiscordLink from './DiscordLink'
import LeaderboardVisibility from './LeaderboardVisibility'
import DriverAvatar from './DriverAvatar'
import DriverProMembership from './DriverProMembership.jsx'
import {notify} from './Notifications'
import {useEffect,useId,useState} from 'react'
import './DriverProfile.css'
import './MemberProfiles.css'
import MemberProfilePrivacy from './MemberProfilePrivacy'
import {supabase} from './supabase'
import {simulatorOptions,platformOptions,validSimulatorEdit,validPreferenceEdit,canSelectPlatform} from './simulatorAvailability.js'
import {hasPromotion,PROMOTION_MESSAGE} from './contentPolicy.js'
const platforms=['PS5','Xbox','PC']
const names=new Intl.DisplayNames(['en'],{type:'region',fallback:'none'})
const countryCodes='AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' ')
const countries=countryCodes.map(code=>[code,names.of(code)||code])
countries.push(['GB-ENG','England'],['GB-SCT','Scotland'],['GB-WLS','Wales'],['GB-NIR','Northern Ireland'])
countries.sort((a,b)=>a[1].localeCompare(b[1]))
const validNationalities=new Set(countries.map(([code])=>code))
const normalizeNationality=value=>validNationalities.has(value)?value:''
const identityName=value=>/^\p{L}\.\p{L}[\p{L} '-]{1,38}$/u.test(value)
const blank={driver_name:'',nationality:'',platforms:[],gamertags:{},primary_simulator:''}
export default function DriverProfile({userId,onBusy}){
 const [profile,setProfile]=useState(blank),[loading,setLoading]=useState(true),[failed,setFailed]=useState(false),[saving,setSaving]=useState(false),[avatarBusy,setAvatarBusy]=useState(false),[discordBusy,setDiscordBusy]=useState(false),[visibilityBusy,setVisibilityBusy]=useState(false),[unsaved,setUnsaved]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('')
 const [savedPreferences,setSavedPreferences]=useState(blank),[lockedIdentity,setLockedIdentity]=useState(null),[supportUrl,setSupportUrl]=useState(''),[supportManual,setSupportManual]=useState(false),[supportBusy,setSupportBusy]=useState(false)
 const [publication,setPublication]=useState(null),[displayMode,setDisplayMode]=useState(''),[acknowledged,setAcknowledged]=useState(false),[identityConfirmed,setIdentityConfirmed]=useState(false),[identityAcknowledged,setIdentityAcknowledged]=useState(false)
 useEffect(()=>{
  let active=true
  Promise.all([
   supabase.from('driver_profiles').select('driver_name,nationality,platforms,gamertags,primary_simulator').eq('user_id',userId).maybeSingle(),
   supabase.rpc('get_my_member_profile_settings'),
   supabase.rpc('exo_my_identity_status')
  ]).then(([profileResult,publicResult,identityResult])=>{
   if(!active)return
   if(profileResult.error||publicResult.error||identityResult.error||typeof publicResult.data?.published!=='boolean'){setFailed(true);setError(identityResult.error?.code==='PGRST202'?'Driver Profile is unavailable until account identity protection is enabled on the connected database. Your records are unchanged.':'Could not load your profile. Reopen this page to retry.');return}
   const saved=profileResult.data
   if(saved){setSavedPreferences({primary_simulator:saved.primary_simulator||'',platforms:Array.isArray(saved.platforms)?saved.platforms:[]});setProfile({...blank,driver_name:typeof saved.driver_name==='string'?saved.driver_name:'',nationality:normalizeNationality(saved.nationality),primary_simulator:typeof saved.primary_simulator==='string'?saved.primary_simulator:'',platforms:Array.isArray(saved.platforms)?saved.platforms.filter(p=>platforms.includes(p)):[],gamertags:Object.fromEntries(platforms.map(p=>[p,typeof saved.gamertags?.[p]==='string'?saved.gamertags[p]:'']))})}
   setIdentityConfirmed(identityResult.data===true);if(identityResult.data===true&&saved)setLockedIdentity({driver_name:saved.driver_name,platforms:saved.platforms,gamertags:saved.gamertags});setPublication(publicResult.data);setDisplayMode(publicResult.data.display_mode||'');setAcknowledged(publicResult.data.published)
  }).catch(()=>{if(active){setFailed(true);setError('Could not load your profile. Reopen this page to retry.')}}).finally(()=>{if(active)setLoading(false)})
  return()=>{active=false}
 },[userId])
 const change=(key,value)=>{setUnsaved(true);setProfile(p=>({...p,[key]:value}));setNotice('');setError('')}
 async function openIdentitySupport(){setSupportBusy(true);setError('');try{const result=await supabase.functions.invoke('member-support',{body:{action:'identity-support'}});const destination=result.data?.url||result.data?.supportUrl;if(result.error||!/^https:\/\/discord\.com\/channels\/\d+\/\d+$/.test(destination))throw Error();setSupportManual(result.data?.manual===true);setSupportUrl(destination)}catch{setError('Could not open account support. Try again.')}finally{setSupportBusy(false)}}
 const choices=[['driver_name',profile.driver_name.trim()?'Driver name — '+profile.driver_name.trim():'Driver name'],...platforms.filter(p=>profile.platforms.includes(p)&&profile.gamertags[p]?.trim()).map(p=>[p,p+' gamertag — '+profile.gamertags[p].trim()])]
 const validChoice=choices.some(([key])=>key===displayMode)
 async function save(e){
  e.preventDefault()
  if(saving||failed||avatarBusy||discordBusy||visibilityBusy||!acknowledged||!validChoice||!publication)return
  if((profile.primary_simulator&&!validSimulatorEdit(profile.primary_simulator,savedPreferences.primary_simulator))||!validPreferenceEdit(profile.platforms,savedPreferences.platforms,canSelectPlatform)){setError('This simulator or platform is coming soon.');return}
  if(!identityConfirmed && (!identityName(profile.driver_name.trim()) || profile.platforms.some(p=>!profile.gamertags[p]?.trim()) || !identityAcknowledged)){setError('Enter your first initial and surname, add every selected gamertag, then confirm your identity.');return}
  if([profile.driver_name,...profile.platforms.map(p=>profile.gamertags[p])].some(hasPromotion)){setError(PROMOTION_MESSAGE);return}
  setSaving(true);onBusy(true);setNotice('');setError('')
  let saved=false
  try{
   const result=await supabase.from('driver_profiles').upsert({...profile,...(identityConfirmed?lockedIdentity:{}),nationality:normalizeNationality(profile.nationality),driver_name:identityConfirmed?lockedIdentity.driver_name:profile.driver_name.trim(),gamertags:identityConfirmed?lockedIdentity.gamertags:Object.fromEntries(profile.platforms.map(p=>[p,(profile.gamertags[p]||'').trim()])),user_id:userId,updated_at:new Date().toISOString()},{onConflict:'user_id'})
   if(result.error)throw result.error
   saved=true
   setSavedPreferences({primary_simulator:profile.primary_simulator,platforms:[...profile.platforms]})
   if(!identityConfirmed){const identity=await supabase.rpc('exo_confirm_identity');if(identity.error||identity.data!==true)throw Error();setLockedIdentity({driver_name:profile.driver_name.trim(),platforms:[...profile.platforms],gamertags:Object.fromEntries(profile.platforms.map(p=>[p,(profile.gamertags[p]||'').trim()]))});setIdentityConfirmed(true)}
   const publicResult=await supabase.rpc('publish_my_member_profile',{p_display_mode:displayMode,p_acknowledged:true})
   if(publicResult.error||publicResult.data?.published!==true||publicResult.data?.display_mode!==displayMode)throw Error()
   setPublication(publicResult.data);setUnsaved(false);setNotice('Your member profile has been saved.')
   window.dispatchEvent(new Event('exo-member-profile-saved'));notify('Profile saved successfully.')
  }catch{
   const message=saved?'Your account details were saved, but the member profile could not be updated. Select Save Profile to retry.':'Could not save your profile. Please try again.'
   setError(message);notify(message,'error')
  }finally{setSaving(false);onBusy(false)}
 }
 if(loading)return <p className="account-note">Loading profile…</p>
 if(failed)return <p role="alert" className="account-error">{error}</p>
 return <form onSubmit={save}>
  <DriverProMembership userId={userId} compact/>
  <div className="mp-policy">
   <strong>Member profile visibility</strong>
   <span className="mp-visibility">REGISTERED MEMBERS ONLY</span>
   <MemberProfilePrivacy/>
   {!publication?.published&&<label className="mp-ack"><input type="checkbox" required checked={acknowledged} disabled={saving} onChange={e=>{setAcknowledged(e.target.checked);setUnsaved(true)}}/><span>I understand that saving my profile shares only the details under “Shown to signed-in members”.</span></label>}
   {publication?.published&&<p className="mp-visibility">Your member profile is published.</p>}
  </div>
  <DriverAvatar key={userId} userId={userId} driverName={profile.driver_name} disabled={saving||failed||discordBusy||visibilityBusy} onBusy={busy=>{setAvatarBusy(busy);onBusy(busy)}}/>
  <fieldset disabled={saving||failed||avatarBusy||discordBusy||visibilityBusy} className="driver-profile-fields">
   <label><span>Driver identity (first initial and surname, for example S.Phillips){identityConfirmed&&<span className="driver-identity-lock" aria-label="Locked identity">🔒 Locked</span>}</span><input maxLength={40} required readOnly={identityConfirmed} aria-readonly={identityConfirmed} value={profile.driver_name} onChange={e=>change('driver_name',e.target.value)}/></label>
   <div className="driver-profile-choice"><span>Nationality</span><ProfileSelect value={profile.nationality} options={countries} placeholder="Select nationality" emptyLabel="No nationality" searchLabel="Search nationalities" onChange={v=>change('nationality',normalizeNationality(v))}/></div>
   <label>Platforms</label><div className="profile-platforms">{platformOptions(profile.platforms.includes('PC')?'PC':'').map(({value:p,label,disabled})=><button key={p} type="button" disabled={disabled||identityConfirmed} aria-pressed={profile.platforms.includes(p)} onClick={()=>change('platforms',profile.platforms.includes(p)?profile.platforms.filter(x=>x!==p):[...profile.platforms,p])}>{label}</button>)}</div>
    {profile.platforms.map(p=><label key={p}><span>{p} Gamertag{identityConfirmed&&<span className="driver-identity-lock" aria-label="Locked gamertag">🔒 Locked</span>}</span><input maxLength={80} required readOnly={identityConfirmed} aria-readonly={identityConfirmed} value={profile.gamertags[p]||''} onChange={e=>change('gamertags',{...profile.gamertags,[p]:e.target.value})}/></label>)}
    {!identityConfirmed?<label className="mp-ack"><input type="checkbox" checked={identityAcknowledged} onChange={e=>setIdentityAcknowledged(e.target.checked)}/><span>I confirm these are my own driver identity and gamertags. They will be locked after saving. Changes require a support ticket and authorised staff action. This is a member declaration, not independent verification.</span></label>:<div className="mp-policy"><p className="mp-visibility">🔒 Identity confirmed and locked. Changes require a private support ticket and authorised staff review.</p>{supportUrl?<>{supportManual&&<p>Ask for a private ticket. Keep your driver identity details out of public channels.</p>}<a href={supportUrl} target="_blank" rel="noopener noreferrer">{supportManual?'Open account support':'Open private support ticket'}</a></>:<button type="button" className="account-secondary" disabled={supportBusy} onClick={openIdentitySupport}>{supportBusy?"Preparing private ticket…":"Request Identity Change"}</button>}</div>}
   <div className="driver-profile-choice"><span>Primary simulator</span><ProfileSelect value={profile.primary_simulator} options={simulatorOptions(profile.primary_simulator,savedPreferences.primary_simulator===profile.primary_simulator&&savedPreferences.platforms.includes('PC')).map(o=>[o.value,o.label,o.disabled])} placeholder="Select simulator" emptyLabel="No simulator" searchLabel="Search simulators" onChange={v=>change('primary_simulator',v)}/></div>
   <div className="mp-policy">
    <label>Display name shown on member profiles<select required value={validChoice?displayMode:''} onChange={e=>{setDisplayMode(e.target.value);setUnsaved(true);setNotice('');setError('')}}><option value="" disabled>Choose your display name</option>{choices.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
    <p>Choose your driver name or one of your saved gamertags. Leaderboard sharing is a separate setting and currently uses your driver name.</p><p>{PROMOTION_MESSAGE}</p>
   </div>
   <button className="account-primary" disabled={saving||!acknowledged||!validChoice||(!identityConfirmed&&!identityAcknowledged)}>{saving?'Saving…':'Save Profile'}</button>
  </fieldset>
  <DiscordLink key={userId} userId={userId} disabled={saving||avatarBusy||failed||visibilityBusy} unsaved={unsaved} onBusy={busy=>{setDiscordBusy(busy);onBusy(busy)}}/>
  <div className="driver-leaderboard-visibility"><LeaderboardVisibility userId={userId} disabled={saving||avatarBusy||discordBusy||failed} unsaved={unsaved} onBusy={busy=>{setVisibilityBusy(busy);onBusy(busy)}}/></div>
  {error&&<p role="alert" className="account-error">{error}</p>}{notice&&<p role="status" className="account-success">{notice}</p>}
 </form>
}

function ProfileSelect({value,options,placeholder,emptyLabel,searchLabel,onChange}) {
  const [open,setOpen]=useState(false),[query,setQuery]=useState('')
  const panelId=useId()
  const matches=options.filter(([,name])=>name.toLowerCase().includes(query.trim().toLowerCase()))
  const choose=code=>{
    if(code===''||options.some(([id,,disabled])=>id===code&&!disabled)){
      onChange(code)
      setQuery('')
      setOpen(false)
    }
  }
  return <div className="profile-choice-control" onKeyDown={e=>{
    if(e.key==='Escape'&&open){e.preventDefault();e.stopPropagation();setOpen(false);setQuery('')}
  }}>
    <button type="button" className="profile-select" aria-expanded={open} aria-controls={open?panelId:undefined} onClick={()=>{setOpen(!open);setQuery('')}}>
      {options.find(([code])=>code===value)?.[1]||placeholder} ▾
    </button>
    {open&&<div className="profile-choice-panel" id={panelId}>
      <input type="search" aria-label={searchLabel} placeholder={searchLabel+'…'} autoComplete="off" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')e.preventDefault()}}/>
      <div className="profile-options">
        <button type="button" aria-pressed={!value} onClick={()=>choose('')}>{emptyLabel}</button>
        {matches.map(([code,name,disabled])=><button type="button" key={code} disabled={disabled} aria-pressed={value===code} onClick={()=>choose(code)}>{name}</button>)}
        {!matches.length&&<p role="status" className="profile-no-results">No matches found. Choose an option from the list or leave blank.</p>}
      </div>
    </div>}
  </div>
}
