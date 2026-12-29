// SPDX-License-Identifier: GPL-3.0-only
// Availability is a UI policy, not a replacement for account or database checks.
// Leave simData, stored simulator IDs, filters and backup schemas unchanged.
export const ACC='Assetto Corsa Competizione'
export const PC_PREVIEW='__acc_pc_coming_soon__'
export const supportedSimulators=[
 {value:ACC,label:'ACC — Console',platform:'PS5 / Xbox Series X|S',available:true},
 {value:PC_PREVIEW,label:'ACC — PC',platform:'PC',available:false},
 {value:'Le Mans Ultimate',label:'Le Mans Ultimate',available:false},
 {value:'iRacing',label:'iRacing',available:false},
 {value:'Gran Turismo 7',label:'Gran Turismo 7',available:false},
]
export const supportedPlatforms=['PS5','Xbox','PC']
const isStoredSimulator=value=>supportedSimulators.some(item=>item.value===value&&value!==PC_PREVIEW)
export function canSelectSimulator(value,current=''){
 return value===ACC||(value===current&&isStoredSimulator(value))
}
export function canSelectPlatform(value,current=''){
 return value==='PS5'||value==='Xbox'||(value==='PC'&&value===current)
}
export function simulatorOptions(current='',savedAcc=false){
 return supportedSimulators.map(item=>{
  const disabled=!canSelectSimulator(item.value,current)
  return {...item,disabled,label:item.available?(savedAcc&&current===ACC?'ACC — Saved selection':item.label):item.label+(disabled?' — Coming soon':' — Saved selection')}
 })
}
export function simulatorPreferenceOptions(current=[],savedAcc=false){
 return simulatorOptions().map(item=>current.includes(item.value)?simulatorOptions(item.value,savedAcc).find(option=>option.value===item.value):item)
}
export function platformOptions(current=''){
 return supportedPlatforms.map(value=>{
  const disabled=!canSelectPlatform(value,current)
  return {value,disabled,label:value==='PC'?value+(disabled?' — Coming soon':' — Saved selection'):value}
 })
}
// Legacy edits may retain a known saved choice, never introduce a new unavailable choice.
export function validSimulatorEdit(value,original=''){return canSelectSimulator(value,original)}
export function validPlatformEdit(value,original=''){return canSelectPlatform(value,original)}
export function validPreferenceEdit(values,original,canSelect){
 return Array.isArray(values)&&values.every(value=>canSelect(value,Array.isArray(original)&&original.includes(value)?value:''))
}
