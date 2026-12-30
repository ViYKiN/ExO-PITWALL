import {useEffect,useRef} from 'react'
import Membership from './Membership'

export default function MembershipModal({userId,onClose,returnFocus}){
 const dialog=useRef(null)
 useEffect(()=>{
  dialog.current?.focus()
  const onKey=e=>{
   if(e.key==='Escape'){e.preventDefault();onClose();return}
   if(e.key!=='Tab')return
   const controls=[...dialog.current.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])')]
   if(!controls.length){e.preventDefault();return}
   const first=controls[0],last=controls.at(-1)
   if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}
   else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
  }
  document.addEventListener('keydown',onKey)
  return()=>{document.removeEventListener('keydown',onKey);returnFocus?.focus?.()}
 },[])
 return <div className="membership-overlay" onMouseDown={e=>{if(e.target===e.currentTarget)onClose()}}>
  <div className="membership-dialog" ref={dialog} role="dialog" aria-modal="true" aria-label="Membership options" tabIndex={-1}>
   <button type="button" className="secondary-button membership-modal-close" onClick={onClose} aria-label="Close membership">Close ×</button>
   <Membership userId={userId}/>
  </div>
 </div>
}
