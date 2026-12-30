const ACC='Assetto Corsa Competizione'
const known=['PS5','Xbox','PC']
export const platformChoices=(game,current='')=>game===ACC?['PS5','Xbox',...(current==='PC'?['PC']:[])]:known
export const singleRegisteredPlatform=(game,registered)=>{
 const compatible=platformChoices(game)
 const choices=[...new Set(Array.isArray(registered)?registered:[])].filter(p=>compatible.includes(p))
 return choices.length===1?choices[0]:''
}
