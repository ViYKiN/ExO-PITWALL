import {useCallback, useEffect, useRef, useState} from 'react'
import {supabase} from './supabase'
import './Leaderboards.css'

export const leaderboardVisibilityEvent = 'exo-leaderboard-visibility-changed'

export default function LeaderboardVisibility({userId, disabled=false, unsaved=false, onBusy=()=>{}}) {
  const [enabled,setEnabled]=useState(null)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')
  const generation=useRef(0)
  const locked=useRef(false)

  const refresh=useCallback(async()=>{
    if (!userId || locked.current) return
    const current=++generation.current
    try {
      const {data,error}=await supabase.rpc('get_my_leaderboard_visibility')
      if(error || typeof data !== 'boolean') throw new Error()
      if(current===generation.current){setEnabled(data);setError('')}
    } catch {
      if(current===generation.current){setEnabled(null);setError('Could not load leaderboard visibility.')}
    }
  },[userId])

  useEffect(()=>{
    setEnabled(null);setError('');setNotice('')
    if(!userId)return
    refresh()
    const changed=e=>{if(e.detail?.userId===userId)refresh()}
    window.addEventListener(leaderboardVisibilityEvent,changed)
    window.addEventListener('focus',refresh)
    return ()=>{generation.current++;window.removeEventListener(leaderboardVisibilityEvent,changed);window.removeEventListener('focus',refresh)}
  },[userId,refresh])

  async function save(value){
    if(!userId||locked.current||disabled||enabled===null||(value&&unsaved))return
    locked.current=true;generation.current++
    setBusy(true);onBusy(true);setError('');setNotice('')
    try{
      const {data,error}=await supabase.rpc('set_my_leaderboard_visibility',{p_enabled:value})
      if(error){
        if(error.message==='Save your driver name in Driver Profile first.')throw new Error(error.message)
        throw new Error('Could not save leaderboard visibility. Please try again.')
      }
      if(typeof data!=='boolean'||data!==value)throw new Error('Could not confirm your visibility setting. Refresh before trying again.')
      setEnabled(data);setNotice(data?'Your eligible laps can now appear on the member leaderboards.':'Your laps have been removed from the leaderboards.')
      window.dispatchEvent(new CustomEvent(leaderboardVisibilityEvent,{detail:{userId}}))
    }catch(e){setError(e.message)}
    finally{locked.current=false;setBusy(false);onBusy(false)}
  }

  if(!userId)return <p className="lb-visibility-note">Sign in and save your driver profile to share your personal bests.</p>
  return <div className="lb-visibility-control">
    <h3>Leaderboard visibility</h3>
    <p className="lb-visibility-note">Choose whether your saved driver name and eligible lap details appear on the member-only leaderboards. This is separate from your member-only driver profile and uses your driver name. Your journal, setups, Discord details and video evidence stay private.</p>
    {enabled===null?
      error?<button className="secondary-button" type="button" onClick={refresh}>Retry visibility check</button>:<p className="lb-visibility-note">Loading visibility…</p>:
      <label className="lb-visibility-toggle"><input type="checkbox" checked={enabled} disabled={disabled||busy||(unsaved&&!enabled)} onChange={e=>save(e.target.checked)}/><span>{busy?'Saving visibility…':'Show my personal bests to members'}</span></label>
    }
    {unsaved&&!enabled&&<p className="lb-visibility-note">Save your profile changes before sharing laps with members.</p>}
    {error&&<p className="lb-error" role="alert">{error}</p>}
    {notice&&<p className="lb-success" role="status">{notice}</p>}
  </div>
}
