import {useMemo,useState} from 'react'
import JSZip from 'jszip'
import {useDriverPro,ProGate} from './ProAccess'
import {compareSetups} from './setupCompare.js'
import './SetupComparison.css'

async function loadSetup(pack,filename){
 const json=pack.name.toLowerCase().endsWith('.zip')
  ?await (await JSZip.loadAsync(pack.originalFile)).file(filename)?.async('string')
  :await pack.originalFile.text()
 if(!json)throw Error('Could not read the selected setup.')
 return JSON.parse(json)
}

function changeDescription(row){
 if(!row.changed)return 'No change'
 if(row.difference.startsWith('+'))return `↑ ${row.difference.slice(1)} higher`
 if(row.difference.startsWith('−'))return `↓ ${row.difference.slice(1)} lower`
 return 'Changed'
}

const wheelHeadings=new Set(['LEFT FRONT','RIGHT FRONT','LEFT REAR','RIGHT REAR'])

function ComparisonCard({card,wheel=false}){
 return <div className={wheel?'setup-compare-wheel':'setup-compare-card'}>
  {wheel&&<h3 className="setup-compare-wheel-heading">{card.heading}</h3>}
  <div className="setup-compare-pair">
  <div className="setup-compare-card-title"><h3>{wheel?'Setup A':card.heading}</h3></div>
  <div className="setup-compare-card-title"><h3>{wheel?'Setup B':card.heading}</h3></div>
  {card.rows.map(row=><div className="setup-compare-setting-pair" key={row.key}>
   <div className="setup-compare-setting"><span className="setup-compare-setting-label">{row.label}</span><strong>{row.left}</strong></div>
   <div className="setup-compare-setting"><span className="setup-compare-setting-label">{row.label}</span><strong className={row.changed?'is-changed':''}>{row.right}</strong>{row.changed&&<small className="setup-compare-delta">{changeDescription(row)}</small>}</div>
  </div>)}
  </div>
 </div>
}

function ComparisonCards({cards}){
 return cards.map((card,index)=>{
  if(!wheelHeadings.has(card.heading))return <ComparisonCard key={card.key} card={card}/>
  if(cards.slice(0,index).some(previous=>wheelHeadings.has(previous.heading)))return null
  return <div className="setup-compare-wheel-grid" key="wheels">
   {cards.filter(item=>wheelHeadings.has(item.heading)).map(item=><ComparisonCard key={item.key} card={item} wheel/>)}
  </div>
 })
}

export default function SetupComparison({packs,userId,onBack}){
 const pro=useDriverPro(userId)
 const [left,setLeft]=useState(''),[right,setRight]=useState('')
 const [onlyChanged,setOnlyChanged]=useState(false),[result,setResult]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 const options=useMemo(()=>packs.flatMap(pack=>pack.files.map(filename=>({key:`${pack.id}:${filename}`,pack,filename,label:pack.name===filename?filename:`${pack.name} / ${filename.split('/').pop()}`}))),[packs])
 const selectedLeft=options.some(option=>option.key===left)?left:''
 const selectedRight=options.some(option=>option.key===right)?right:''
 const compare=async()=>{
  const a=options.find(option=>option.key===selectedLeft),b=options.find(option=>option.key===selectedRight)
  setResult(null);setError('')
  if(!a||!b||a.key===b.key){setError('Select two different saved setup files.');return}
  setBusy(true)
  try{const result=compareSetups(await loadSetup(a.pack,a.filename),await loadSetup(b.pack,b.filename));if(result.error)setError(result.error);else setResult(result)}
  catch{setError('Could not read both ACC setup files. Check the uploaded files.')}
  finally{setBusy(false)}
 }
 return <section className="panel setup-comparison">
  <div className="panel-heading"><div><span className="eyebrow">EXOPITWALL PRO</span><h2>Setup Comparison</h2></div></div>
  {pro.allowed?<>
   <p>Compare two uploaded ACC setups for the same car and track BOP type. Values and differences use the same ACC conversions as Setup Viewer.</p>
   {options.length<2?<p>Upload at least two setup files above to compare them.</p>:<><div className="setup-compare-pickers">
    <label>Setup A<select value={selectedLeft} onChange={e=>{setLeft(e.target.value);setResult(null)}}><option value="">Choose setup</option>{options.map(option=><option key={option.key} value={option.key}>{option.label}</option>)}</select></label>
    <label>Setup B<select value={selectedRight} onChange={e=>{setRight(e.target.value);setResult(null)}}><option value="">Choose setup</option>{options.map(option=><option key={option.key} value={option.key}>{option.label}</option>)}</select></label>
   </div><button type="button" className="primary-button" disabled={busy} onClick={compare}>{busy?'Comparing…':'Compare selected setups'}</button></>}
   {error&&<p role="alert" className="account-error">{error}</p>}
   {result&&selectedLeft&&selectedRight&&<>
    <label className="setup-compare-toggle"><input type="checkbox" checked={onlyChanged} onChange={e=>setOnlyChanged(e.target.checked)}/> Show Differences Only</label>
    <p>{result.groups.reduce((count,group)=>count+group.cards.reduce((sum,card)=>sum+card.rows.filter(row=>row.changed).length,0),0)} changed settings</p>
    <div className="setup-compare-column-heads"><strong>Setup A</strong><strong>Setup B</strong></div>
    {result.groups.map(group=>{
     const cards=group.cards.map(card=>({...card,rows:onlyChanged?card.rows.filter(row=>row.changed):card.rows})).filter(card=>card.rows.length)
     return cards.length?<details key={group.key} className="setup-compare-group" open><summary>{group.title} <small>{group.cards.reduce((sum,card)=>sum+card.rows.filter(row=>row.changed).length,0)} changed</small></summary><div className="setup-compare-cards"><ComparisonCards cards={cards}/></div></details>:null
    })}
   </>}
  </>:<ProGate feature="Setup Comparison" access={pro} onBack={onBack}/>}
 </section>
}
