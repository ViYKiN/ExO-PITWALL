import {useCallback,useEffect,useRef,useState} from 'react'
import {useCloud} from './Cloud'
import {supabase} from './supabase'
import './MemberProfiles.css'

export function openMemberAccount(mode='login'){
 window.dispatchEvent(new CustomEvent('exo-open-member-account',{detail:{mode}}))
}
export function MemberDirectoryInvite({compact=false}){
 return <section className={'mp-invite '+(compact?'mp-invite-compact':'panel')}>
   <div><span className="mp-kicker">MEMBERS ONLY</span><h2>Meet the Pitwall community</h2><p>{compact?'Create a free account to access Leaderboards, Drivers, Team Hub and lap verification.':'Driver profiles are available exclusively to registered, signed-in members. Create an account to explore the community and build your own driver profile.'}</p></div>
   <div className="mp-actions"><button type="button" className="mp-primary" onClick={()=>openMemberAccount('register')}>Create an account</button><button type="button" className="secondary-button" onClick={()=>openMemberAccount('login')}>Sign in</button></div>
 </section>
}
const regions=new Intl.DisplayNames(['en'],{type:'region',fallback:'none'})
const uk={ 'GB-ENG':'England','GB-SCT':'Scotland','GB-WLS':'Wales','GB-NIR':'Northern Ireland' }
const nationality=name=>{try{return uk[name]||(name&&regions.of(name))||'Not specified'}catch{return 'Not specified'}}
const initials=name=>name?.trim().split(/\s+/).slice(0,2).map(x=>Array.from(x)[0]).join('').toUpperCase()||'D'
function Identity({driver,large=false}){
 return <div className={'mp-identity '+(large?'mp-identity-large':'')}><span className="mp-avatar" aria-hidden="true">{initials(driver.display_name)}</span><div><strong>{driver.display_name}</strong><small>{nationality(driver.nationality)}</small></div></div>
}
function RacingFields({driver}){
 return <dl className="mp-fields"><div><dt>Platforms</dt><dd>{driver.platforms?.length?driver.platforms.join(' · '):'Not specified'}</dd></div><div><dt>Primary simulator</dt><dd>{driver.primary_simulator||'Not specified'}</dd></div></dl>
}
export default function MemberDirectory(){
 const {id}=useCloud()
 // Key by session so previously loaded member data cannot remain on sign out.
 return id?<Directory key={id} userId={id}/>:<MemberDirectoryInvite/>
}
function Directory({userId}){
 const [search,setSearch]=useState(''),[page,setPage]=useState(1),[data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[selected,setSelected]=useState(null),[detail,setDetail]=useState(null),[detailError,setDetailError]=useState('')
 const generation=useRef(0),detailGeneration=useRef(0)
 const refresh=useCallback(async()=>{
  const current=++generation.current
  setLoading(true);setError('')
  try{
   const {data,error}=await supabase.rpc('list_member_driver_profiles',{p_search:search.trim(),p_page:page})
   if(error||!Array.isArray(data?.profiles))throw Error()
   if(current===generation.current){setData(data);if(data.page!==page)setPage(data.page)}
  }catch{if(current===generation.current){setData(null);setError('Could not load member profiles. Please try again.')}}
  finally{if(current===generation.current)setLoading(false)}
 },[page,search])
 useEffect(()=>{
  const timer=setTimeout(refresh,200)
  window.addEventListener('focus',refresh)
  const saved=()=>refresh()
  window.addEventListener('exo-member-profile-saved',saved)
  return()=>{clearTimeout(timer);generation.current++;window.removeEventListener('focus',refresh);window.removeEventListener('exo-member-profile-saved',saved)}
 },[refresh])
 const loadDetail=useCallback(async(publicId)=>{
  const current=++detailGeneration.current
  setDetail(null);setDetailError('')
  try{
   const {data,error}=await supabase.rpc('get_member_driver_profile',{p_public_id:publicId})
   if(error||!data||data.public_id!==publicId)throw Error()
   if(current===detailGeneration.current)setDetail(data)
  }catch{if(current===detailGeneration.current)setDetailError('This profile is no longer available.')}
 },[])
 useEffect(()=>{
  if(!selected)return
  loadDetail(selected)
  const focus=()=>loadDetail(selected)
  window.addEventListener('focus',focus)
  return()=>{detailGeneration.current++;window.removeEventListener('focus',focus)}
 },[selected,loadDetail])
 const close=()=>{detailGeneration.current++;setSelected(null);setDetail(null);setDetailError('');refresh()}
 if(selected)return <section className="panel mp-detail">
   <div className="mp-actions"><button type="button" className="secondary-button" onClick={close}>← Drivers</button><span className="mp-kicker">MEMBER PROFILE</span></div>
   {detailError?<p className="mp-error" role="alert">{detailError}</p>:!detail?<p className="mp-muted">Loading driver profile…</p>:<>
     <Identity driver={detail} large/><RacingFields driver={detail}/>
     {detail.mine&&<div className="mp-actions"><button className="secondary-button" type="button" onClick={()=>openMemberAccount('profile')}>Edit my profile</button></div>}
   </>}
   <p className="mp-muted">Visible only to registered, signed-in members.</p>
 </section>
 const pages=Math.max(1,Math.ceil((data?.total||0)/24))
 return <section className="mp-workspace">
   <div className="panel mp-toolbar"><div><span className="mp-kicker">MEMBERS ONLY</span><h2>Pitwall drivers</h2><p className="mp-muted">Explore the driver profiles of the ExOPITWALL community.</p></div><button className="secondary-button" type="button" onClick={()=>openMemberAccount('profile')}>My driver profile</button></div>
   <div className="panel mp-search">
     <label htmlFor="mp-search">Find a driver</label>
     <input id="mp-search" type="search" maxLength={100} value={search} placeholder="Search display names or simulators…" onChange={e=>{generation.current++;setSearch(e.target.value);setData(null);setPage(1)}}/>
     <p className="mp-muted" role="status">{loading?'Loading profiles…':data?data.total+' member profile'+(data.total===1?'':'s'):''}</p>
   </div>
   {error?<div className="panel"><p className="mp-error" role="alert">{error}</p><button className="secondary-button" onClick={refresh}>Try again</button></div>:!data&&!loading?<p className="mp-muted">No profiles to display.</p>:data?.profiles.length?<div className="mp-grid">{data.profiles.map(driver=><article key={driver.public_id} className="mp-card">
     <Identity driver={driver}/><RacingFields driver={driver}/>
     <button className="secondary-button" type="button" onClick={()=>{setDetail(null);setSelected(driver.public_id)}}>View profile</button>
   </article>)}</div>:data?<div className="panel mp-empty"><h3>{search.trim()?'No matching drivers':'No member profiles yet'}</h3><p className="mp-muted">{search.trim()?'Try a different name or simulator.':'Profiles appear here once members save their profile and acknowledge the member visibility rules.'}</p>{!search.trim()&&<button className="mp-primary" onClick={()=>openMemberAccount('profile')}>Set up my profile</button>}</div>:null}
   {pages>1&&<div className="mp-pagination"><span>Page {data.page} of {pages}</span><div className="mp-actions"><button className="secondary-button" disabled={loading||page<=1} onClick={()=>setPage(page-1)}>Previous</button><button className="secondary-button" disabled={loading||page>=pages} onClick={()=>setPage(page+1)}>Next</button></div></div>}
 </section>
}
