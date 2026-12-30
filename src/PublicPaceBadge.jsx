import {useEffect,useState} from 'react'
import {supabase} from './supabase'
export default function PublicPaceBadge({publicId}){
 const [badge,setBadge]=useState(null)
 useEffect(()=>{let active=true;setBadge(null);supabase.rpc('exo_public_pace_badge',{p_public_id:publicId}).then(({data,error})=>{if(active&&!error&&data?.count>0)setBadge(data)}).catch(()=>{});return()=>{active=false}},[publicId])
 if(!badge)return null
 return <span className={'mp-pace-badge rank-'+String(badge.label).toLowerCase()} aria-label={'Pace Rating '+badge.label}>Pace Rating · {badge.label}</span>
}
