import {useMemo,useState} from 'react'
import JSZip from 'jszip'
import {useDriverPro,ProGate} from './ProAccess'
import {compareSetups} from './setupCompare.js'
import './SetupComparison.css'

const shown=value=>value===undefined?'—':String(value)
async function loadSetup(pack,filename){
 const json=pack.name.toLowerCase().endsWith('.zip')
  ?await (await JSZip.loadAsync(pack.originalFile)).file(filename)?.async('string')
  :await pack.originalFile.text()
 if(!json)throw Error('Could not read the selected setup.')
 return JSON.parse(json)
}
export default function SetupComparison({packs,userId}){
 const pro=useDriverPro(userId)
 const [open,setOpen]=useState(false),[left,setLeft]=useState(''),[right,setRight]=useState('')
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
  <div className="panel-heading"><div><span className="eyebrow">EXOPITWALL PRO</span><h2>Setup Comparison</h2></div><button type="button" className="secondary-button" aria-expanded={open} onClick={()=>setOpen(value=>!value)}>{open?'Close comparison':'Compare setups · PRO'}</button></div>
  {open&&(pro.allowed?<>
   <p>Compare two uploaded ACC setups for the same car and track BOP type. Differences are saved game values, not converted measurements.</p>
   {options.length<2?<p>Upload at least two setup files above to compare them.</p>:<><div className="setup-compare-pickers">
    <label>Setup A<select value={selectedLeft} onChange={e=>{setLeft(e.target.value);setResult(null)}}><option value="">Choose setup</option>{options.map(option=><option key={option.key} value={option.key}>{option.label}</option>)}</select></label>
    <label>Setup B<select value={selectedRight} onChange={e=>{setRight(e.target.value);setResult(null)}}><option value="">Choose setup</option>{options.map(option=><option key={option.key} value={option.key}>{option.label}</option>)}</select></label>
   </div><button type="button" className="primary-button" disabled={busy} onClick={compare}>{busy?'Comparing…':'Compare selected setups'}</button></>}
   {error&&<p role="alert" className="account-error">{error}</p>}
   {result&&selectedLeft&&selectedRight&&<><label className="setup-compare-toggle"><input type="checkbox" checked={onlyChanged} onChange={e=>setOnlyChanged(e.target.checked)}/> Show Differences Only</label><p>{result.groups.reduce((count,group)=>count+group.rows.filter(row=>row.changed).length,0)} changed settings</p>
    {result.groups.map(group=>{const rows=onlyChanged?group.rows.filter(row=>row.changed):group.rows;return rows.length?<details key={group.key} className="setup-compare-group"><summary>{group.title} <small>{group.rows.filter(row=>row.changed).length} changed</small></summary><div className="setup-compare-heading"><span>Setting</span><span>Setup A</span><span>Setup B</span><span>Difference</span></div>{rows.map(row=><div key={row.key} className={'setup-compare-row'+(row.changed?' changed':'')}><span>{row.label}</span><span>{shown(row.left)}</span><span>{shown(row.right)}</span><strong>{row.difference===null?(row.changed?'Changed':'—'):row.difference===0?'—':`${row.difference>0?'+':''}${Number(row.difference.toFixed(3))}`}</strong></div>)}</details>:null})}
   </>}
  </>:<ProGate feature="Setup Comparison" access={pro} onBack={()=>setOpen(false)}/>)}
 </section>
}
