import {useCallback,useEffect,useRef,useState} from 'react'
import {useCloud} from './Cloud'
import DriverProMembership,{DriverProBadge} from './DriverProMembership.jsx'
import {supabase} from './supabase'
import PublicDriverLaps,{InviteFromProfile} from './PublicDriverLaps'
import {MemberPictureReport} from './ProfilePictureReports'
import PublicPaceBadge from './PublicPaceBadge'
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
function Identity({driver,large=false,picture}){
 return <div className={'mp-identity '+(large?'mp-identity-large':'')}><span className="mp-avatar" aria-hidden="true">{picture?.image?<img src={'data:image/jpeg;base64,'+picture.image} alt=""/>:initials(driver.display_name)}</span><div><strong>{driver.display_name}</strong>{driver.driver_pro===true&&<DriverProBadge/>}<small>{nationality(driver.nationality)}</small></div></div>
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
 const [pictures,setPictures]=useState({}),[detailPicture,setDetailPicture]=useState(null)
 const [followingOnly,setFollowingOnly]=useState(false),[followBusy,setFollowBusy]=useState(false),[followError,setFollowError]=useState('')
 const followLock=useRef(false)
 const generation=useRef(0),detailGeneration=useRef(0)
 const refresh=useCallback(async()=>{
  const current=++generation.current
  setLoading(true);setError('');setPictures({})
  try{
   const {data,error}=await supabase.rpc('list_member_driver_profiles_v2',{p_search:search.trim(),p_page:page,p_following_only:followingOnly})
   if(error||!Array.isArray(data?.profiles))throw Error()
   if(current===generation.current){setData(data);if(data.page!==page)setPage(data.page)}
   if(data.profiles.length){const result=await supabase.rpc('get_member_profile_pictures',{p_ids:data.profiles.map(d=>d.public_id)});if(current===generation.current){if(!result.error)setPictures(result.data||{});else setError('Could not load profile pictures. Please try again.')}}
  }catch{if(current===generation.current){setData(null);setError('Could not load member profiles. Please try again.')}}
  finally{if(current===generation.current)setLoading(false)}
 },[page,search,followingOnly])
 useEffect(()=>{
  const timer=setTimeout(refresh,200)
  window.addEventListener('focus',refresh)
  const interval=setInterval(refresh,60000)
  const saved=()=>refresh()
  window.addEventListener('exo-member-profile-saved',saved)
  return()=>{clearTimeout(timer);clearInterval(interval);generation.current++;window.removeEventListener('focus',refresh);window.removeEventListener('exo-member-profile-saved',saved)}
 },[refresh])
 const loadDetail=useCallback(async(publicId)=>{
  const current=++detailGeneration.current
  setDetailError('')
  try{
   const {data,error}=await supabase.rpc('get_member_driver_profile_v2',{p_public_id:publicId})
   if(error||!data||data.public_id!==publicId)throw Error()
   if(current===detailGeneration.current)setDetail(data)
   const picture=await supabase.rpc('get_member_profile_pictures',{p_ids:[publicId]});if(current===detailGeneration.current){setDetailPicture(picture.error?null:picture.data?.[publicId]||null);if(picture.error)setDetailError('Could not load the profile picture. Reopen the profile to try again.')}
  }catch{if(current===detailGeneration.current){setDetail(null);setDetailPicture(null);setDetailError('This profile is no longer available.')}}
 },[])
 useEffect(()=>{
  if(!selected)return
  loadDetail(selected)
  const focus=()=>loadDetail(selected)
  window.addEventListener('focus',focus)
  const timer=setInterval(focus,60000)
  return()=>{detailGeneration.current++;window.removeEventListener('focus',focus);clearInterval(timer)}
 },[selected,loadDetail])
 async function toggleFollow(){
  if(!detail||detail.mine||followLock.current)return
  const publicId=detail.public_id
  followLock.current=true;setFollowBusy(true);setFollowError('')
  try{
   const {data,error}=await supabase.rpc('set_my_driver_follow',{p_public_id:publicId,p_follow:!detail.is_following})
   if(error||data?.public_id!==publicId)throw Error()
   detailGeneration.current++
   setDetail(current=>current?.public_id===publicId?{...current,...data}:current)
   refresh()
  }catch{setFollowError('Could not update your following list. Please try again.')}
  finally{followLock.current=false;setFollowBusy(false)}
 }
 const close=()=>{detailGeneration.current++;setSelected(null);setDetail(null);setDetailPicture(null);setDetailError('');setFollowError('');refresh()}
 if(selected)return <section className="panel mp-detail">
   <div className="mp-actions"><button type="button" className="secondary-button" disabled={followBusy} onClick={close}>← Drivers</button><span className="mp-kicker">MEMBER PROFILE</span></div>
   {detailError?<p className="mp-error" role="alert">{detailError}</p>:!detail?<p className="mp-muted">Loading driver profile…</p>:<>
     <Identity driver={detail} large picture={detailPicture}/>
     <PublicPaceBadge publicId={detail.public_id}/>
     {detail.mine&&<DriverProMembership userId={userId} compact/>}
     <div className="mp-follow-row"><strong>{detail.follower_count??0} {(detail.follower_count??0)===1?'follower':'followers'}</strong>{!detail.mine&&<button className={detail.is_following?'secondary-button':'mp-primary'} type="button" aria-pressed={!!detail.is_following} disabled={followBusy} onClick={toggleFollow}>{followBusy?'Saving…':detail.is_following?'Unfollow':'Follow'}</button>}</div>
     {followError&&<p className="mp-error" role="alert">{followError}</p>}
     <RacingFields driver={detail}/>
     <PublicDriverLaps key={detail.public_id} publicId={detail.public_id}/>
     {!detail.mine&&<InviteFromProfile key={detail.public_id} publicId={detail.public_id}/>}
     {detailPicture&&<MemberPictureReport key={detailPicture.revision} driver={detail} picture={detailPicture}/>}
     {detail.mine&&<div className="mp-actions"><button className="secondary-button" type="button" onClick={()=>openMemberAccount('profile')}>Edit my profile</button></div>}
   </>}
   <p className="mp-muted">Visible only to registered, signed-in members.</p>
 </section>
 const pages=Math.max(1,Math.ceil((data?.total||0)/24))
 return <section className="mp-workspace">
   <div className="panel mp-toolbar"><div><span className="mp-kicker">MEMBERS ONLY</span><h2>Pitwall drivers</h2><p className="mp-muted">Explore the driver profiles of the ExOPITWALL community.</p></div><button className="secondary-button" type="button" onClick={()=>openMemberAccount('profile')}>My driver profile</button></div>
   <div className="mp-tabs" aria-label="Driver directory">
     {[['All drivers',false],['Following',true]].map(([label,only])=><button type="button" key={label} className={'secondary-button '+(followingOnly===only?'mp-tab-active':'')} aria-pressed={followingOnly===only} onClick={()=>{if(followingOnly!==only){generation.current++;setData(null);setPage(1);setFollowingOnly(only)}}}>{label}</button>)}
   </div>
   <div className="panel mp-search">
     <label htmlFor="mp-search">Find a driver</label>
     <input id="mp-search" type="search" maxLength={100} value={search} placeholder="Search display names or simulators…" onChange={e=>{generation.current++;setSearch(e.target.value);setData(null);setPage(1)}}/>
     <p className="mp-muted" role="status">{loading?'Loading profiles…':data?data.total+' member profile'+(data.total===1?'':'s'):''}</p>
   </div>
   {error?<div className="panel"><p className="mp-error" role="alert">{error}</p><button className="secondary-button" onClick={refresh}>Try again</button></div>:!data&&!loading?<p className="mp-muted">No profiles to display.</p>:data?.profiles.length?<div className="mp-grid">{data.profiles.map(driver=><article key={driver.public_id} className="mp-card">
     <Identity driver={driver} picture={pictures[driver.public_id]}/><div className="mp-card-follow">{driver.follower_count??0} {(driver.follower_count??0)===1?'follower':'followers'}</div><RacingFields driver={driver}/>
     <button className="secondary-button" type="button" onClick={()=>{setDetail(null);setDetailPicture(null);setSelected(driver.public_id)}}>View profile</button>
   </article>)}</div>:data?<div className="panel mp-empty"><h3>{search.trim()?'No matching drivers':followingOnly?'You are not following anyone yet':'No member profiles yet'}</h3><p className="mp-muted">{search.trim()?'Try a different name or simulator.':followingOnly?'Open a driver profile and select Follow to add them here.':'Profiles appear here once members save their profile and acknowledge the member visibility rules.'}</p>{!search.trim()&&!followingOnly&&<button className="mp-primary" onClick={()=>openMemberAccount('profile')}>Set up my profile</button>}</div>:null}
   {pages>1&&<div className="mp-pagination"><span>Page {data.page} of {pages}</span><div className="mp-actions"><button className="secondary-button" disabled={loading||page<=1} onClick={()=>setPage(page-1)}>Previous</button><button className="secondary-button" disabled={loading||page>=pages} onClick={()=>setPage(page+1)}>Next</button></div></div>}
 </section>
}
