import {useState} from 'react'
import './CommunityWelcome.css'

const key='exo-community-welcome-v1'
export default function CommunityWelcome(){
 const [open,setOpen]=useState(()=>{try{return sessionStorage.getItem(key)!=='seen'}catch{return true}})
 if(!open)return null
 const continueToSite=()=>{try{sessionStorage.setItem(key,'seen')}catch{}setOpen(false)}
 return <div className="community-welcome-overlay">
  <section className="community-welcome panel" role="dialog" aria-modal="true" aria-labelledby="community-welcome-title">
   <div className="eyebrow">ExOPITWALL COMMUNITY</div>
   <h2 id="community-welcome-title">Honesty. Accuracy. Fairness.</h2>
   <p>ExOPITWALL is built around a community of drivers who share a passion for sim racing, regardless of experience or ability.</p>
   <p>Please ensure the information you provide, including your driver identity, lap times and racing data, is honest and as accurate as possible.</p>
   <p>Accurate information helps keep our leaderboards fair, improves the reliability of our tools and allows everyone to get the most out of ExOPITWALL.</p>
   <h3>Protecting our community</h3>
   <p>We want honest and respectful members to feel welcome, supported and confident that their achievements are valued.</p>
   <p className="community-warning">To protect those members, ExOPITWALL staff take cheating, deliberate dishonesty and repeated disruptive behaviour seriously and will issue appropriate punishments where necessary.</p>
   <button type="button" className="primary-button" onClick={continueToSite}>Understood — Continue</button>
  </section>
 </div>
}
