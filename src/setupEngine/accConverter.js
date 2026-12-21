// SPDX-License-Identifier: GPL-3.0-only
import { raceCars } from './raceCars.js'
const corners = ['leftFront','rightFront','leftRear','rightRear']
const valid = x => Number.isInteger(x) && x >= 0
const car = s => Object.hasOwn(raceCars,s?.carName) ? raceCars[s.carName] : null
const four = fn => Object.fromEntries(corners.map((c,i)=>[c,fn(i)]))
const call = (s,key,args,raw) => {
  if (!valid(raw)) return null
  const value = car(s)?.[key]?.(...args)
  return Number.isFinite(value) ? value : null
}
const scalar = (s,k,v) => call(s,k,[v],v)
const wheel = (s,k,a,i,first=false) => call(s,k,first?[i,a]:[a,i],a?.[i])
export const convertTyres = s => four(i=>{const v=s?.basicSetup?.tyres?.tyrePressure?.[i];return car(s)&&valid(v)?Number((car(s).pressureMin+v*0.1).toFixed(1)):null})
export const convertCamber = s => four(i=>wheel(s,'Camber',s?.basicSetup?.alignment?.camber,i,true))
export const convertToe = s => four(i=>wheel(s,'Toe',s?.basicSetup?.alignment?.toe,i,true))
export const convertCaster = s => ({leftFront:scalar(s,'Caster',s?.basicSetup?.alignment?.casterLF),rightFront:scalar(s,'Caster',s?.basicSetup?.alignment?.casterRF)})
const direct = x => valid(x)?x:null
const plus = x => valid(x)?x+1:null
export function convertElectronics(s){const e=s?.basicSetup?.electronics;if(!e)return null;return {tractionControl:direct(e.tC1),tractionControl2:direct(e.tC2),abs:direct(e.abs),ecuMap:plus(e.eCUMap),telemetryLaps:direct(e.telemetryLaps)}}
export function convertFuelStrategy(s){const t=s?.basicSetup?.strategy;if(!t)return null;const c=s?.basicSetup?.tyres?.tyreCompound;return {fuel:direct(t.fuel),tyreCompound:c===0?'Dry':c===1?'Wet':null,tyreSet:plus(t.tyreSet),frontBrakePads:plus(t.frontBrakePadCompound),rearBrakePads:plus(t.rearBrakePadCompound),fuelPerLap:Number.isFinite(t.fuelPerLap)?t.fuelPerLap.toFixed(1):null}}

export function convertMechanicalGrip(s){const m=s?.advancedSetup?.mechanicalBalance;if(!m)return null;return {frontARB:scalar(s,'AntiRollBarFront',m.aRBFront),rearARB:scalar(s,'AntiRollBarRear',m.aRBRear),brakePower:scalar(s,'BrakePower',m.brakeTorque),brakeBias:s.carName==='ford_mustang_gt3' ? (valid(m.brakeBias) ? Number((48.5 + m.brakeBias * 0.2).toFixed(1)) : null) : scalar(s,'BrakeBias',m.brakeBias),steerRatio:scalar(s,'SteeringRatio',s?.basicSetup?.alignment?.steerRatio),differentialPreload:scalar(s,'PreloadDifferential',s?.advancedSetup?.drivetrain?.preload),suspension:corners.map((corner,i)=>({corner,wheelRate:wheel(s,'WheelRate',m.wheelRate,i),bumpstopRate:wheel(s,'BumpstopRate',m.bumpStopRateUp,i),bumpstopRange:wheel(s,'BumpstopRange',m.bumpStopWindow,i)}))}}
export function convertDampers(s){const d=s?.advancedSetup?.dampers;if(!d)return [];return corners.map((corner,i)=>({corner,bump:wheel(s,'BumpSlow',d.bumpSlow,i),fastBump:wheel(s,'BumpFast',d.bumpFast,i),rebound:wheel(s,'ReboundSlow',d.reboundSlow,i),fastRebound:wheel(s,'ReboundFast',d.reboundFast,i)}))}
export function convertAero(s){const a=s?.advancedSetup?.aeroBalance;if(!a)return null;return {frontRideHeight:call(s,'RideHeight',[a.rideHeight,0,s.trackBopType],a.rideHeight?.[0]),rearRideHeight:call(s,'RideHeight',[a.rideHeight,1,s.trackBopType],a.rideHeight?.[2]),rearWing:scalar(s,'RearWing',a.rearWing),splitter:scalar(s,'Splitter',a.splitter),frontBrakeDuct:scalar(s,'BrakeDucts',a.brakeDuct?.[0]),rearBrakeDuct:scalar(s,'BrakeDucts',a.brakeDuct?.[1])}}
