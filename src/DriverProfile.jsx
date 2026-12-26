import DiscordLink from './DiscordLink'
import LeaderboardVisibility from './LeaderboardVisibility'
import DriverAvatar from './DriverAvatar'
import {notify} from './Notifications'
import {useEffect,useId,useState} from 'react'
import './DriverProfile.css'
import {supabase} from './supabase'
import {games} from './simData'
const platforms=['PS5','Xbox','PC']
const names=new Intl.DisplayNames(['en'],{type:'region',fallback:'none'})
const countryCodes='AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' ')
const countries=countryCodes.map(code=>[code,names.of(code)||code])
countries.push(['GB-ENG','England'],['GB-SCT','Scotland'],['GB-WLS','Wales'],['GB-NIR','Northern Ireland'])
countries.sort((a,b)=>a[1].localeCompare(b[1]))
const validNationalities=new Set(countries.map(([code])=>code))
const normalizeNationality=value=>validNationalities.has(value)?value:''
const blank={driver_name:'',nationality:'',platforms:[],gamertags:{},primary_simulator:''}
export default function DriverProfile({userId,onBusy}){
 const [profile,setProfile]=useState(blank),[loading,setLoading]=useState(true),[failed,setFailed]=useState(false),[saving,setSaving]=useState(false),[avatarBusy,setAvatarBusy]=useState(false),[discordBusy,setDiscordBusy]=useState(false),[visibilityBusy,setVisibilityBusy]=useState(false),[unsaved,setUnsaved]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('')
 useEffect(()=>{let active=true;supabase.from('driver_profiles').select('driver_name,nationality,platforms,gamertags,primary_simulator').eq('user_id',userId).maybeSingle().then(({data,error})=>{if(!active)return;if(error){setFailed(true);setError('Could not load your profile. Reopen this page to retry.')}else if(data)setProfile({...data,nationality:normalizeNationality(data.nationality)});setLoading(false)});return()=>{active=false}},[userId])
 const change=(key,value)=>{setUnsaved(true);setProfile(p=>({...p,[key]:value}));setNotice('');setError('')}
 async function save(e){e.preventDefault();if(saving||failed||avatarBusy||discordBusy||visibilityBusy)return;setSaving(true);onBusy(true);setNotice('');setError('');try{const {error}=await supabase.from('driver_profiles').upsert({...profile,nationality:normalizeNationality(profile.nationality),driver_name:profile.driver_name.trim(),gamertags:Object.fromEntries(profile.platforms.map(p=>[p,(profile.gamertags[p]||'').trim()])),user_id:userId,updated_at:new Date().toISOString()},{onConflict:'user_id'});if(error)throw error;setUnsaved(false);notify('Profile saved successfully.')}catch{setError('Could not save your profile. Please try again.');notify('Could not save your profile. Please try again.','error')}finally{setSaving(false);onBusy(false)}}
 if(loading)return <p className="account-note">Loading profile…</p>
 return <form onSubmit={save}><DriverAvatar key={userId} userId={userId} driverName={profile.driver_name} disabled={saving||failed||discordBusy||visibilityBusy} onBusy={busy=>{setAvatarBusy(busy);onBusy(busy)}}/><fieldset disabled={saving||failed||avatarBusy||discordBusy||visibilityBusy} className="driver-profile-fields"><label>Driver name<input maxLength={40} required value={profile.driver_name} onChange={e=>change('driver_name',e.target.value)}/></label><div className="driver-profile-choice"><span>Nationality</span><ProfileSelect value={profile.nationality} options={countries} placeholder="Select nationality" emptyLabel="No nationality" searchLabel="Search nationalities" onChange={v=>change('nationality',normalizeNationality(v))}/></div><label>Platforms</label><div className="profile-platforms">{platforms.map(p=><button key={p} type="button" aria-pressed={profile.platforms.includes(p)} onClick={()=>change('platforms',profile.platforms.includes(p)?profile.platforms.filter(x=>x!==p):[...profile.platforms,p])}>{p}</button>)}</div>{profile.platforms.map(p=><label key={p}>{p} Gamertag<input maxLength={80} value={profile.gamertags[p]||''} onChange={e=>change('gamertags',{...profile.gamertags,[p]:e.target.value})}/></label>)}<div className="driver-profile-choice"><span>Primary simulator</span><ProfileSelect value={profile.primary_simulator} options={Object.keys(games).map(g=>[g,g])} placeholder="Select simulator" emptyLabel="No simulator" searchLabel="Search simulators" onChange={v=>change('primary_simulator',v)}/></div><p className="account-note">Your profile details remain private unless you choose to share your driver name and eligible laps on the leaderboards.</p><button className="account-primary" disabled={saving}>{saving?'Saving…':'Save Profile'}</button></fieldset><DiscordLink key={userId} userId={userId} disabled={saving||avatarBusy||failed||visibilityBusy} unsaved={unsaved} onBusy={busy=>{setDiscordBusy(busy);onBusy(busy)}}/><div className="driver-leaderboard-visibility"><LeaderboardVisibility userId={userId} disabled={saving||avatarBusy||discordBusy||failed} unsaved={unsaved} onBusy={busy=>{setVisibilityBusy(busy);onBusy(busy)}}/></div>{error&&<p role="alert" className="account-error">{error}</p>}{notice&&<p role="status" className="account-success">{notice}</p>}</form>
}

function ProfileSelect({value,options,placeholder,emptyLabel,searchLabel,onChange}) {
  const [open,setOpen]=useState(false),[query,setQuery]=useState('')
  const panelId=useId()
  const matches=options.filter(([,name])=>name.toLowerCase().includes(query.trim().toLowerCase()))
  const choose=code=>{
    if(code===''||options.some(([id])=>id===code)){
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
        {matches.map(([code,name])=><button type="button" key={code} aria-pressed={value===code} onClick={()=>choose(code)}>{name}</button>)}
        {!matches.length&&<p role="status" className="profile-no-results">No matches found. Choose an option from the list or leave blank.</p>}
      </div>
    </div>}
  </div>
}
