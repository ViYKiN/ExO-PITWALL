import {useEffect,useState} from 'react'
import {supabase} from './supabase'
export {platformChoices,singleRegisteredPlatform} from './platformPolicy.js'
export function useDriverPlatforms(userId){
 const [platforms,setPlatforms]=useState([])
 useEffect(()=>{
  let active=true
  setPlatforms([])
  if(userId)supabase.from('driver_profiles').select('platforms').eq('user_id',userId).maybeSingle()
   .then(({data,error})=>{if(active&&!error)setPlatforms(Array.isArray(data?.platforms)?data.platforms:[])})
  return()=>{active=false}
 },[userId])
 return platforms
}
