import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'

const read=path=>readFileSync(new URL(`../${path}`,import.meta.url),'utf8')

test('Race Element licence and source links appear in the shared footer, not Setup Garage',()=>{
 const footer=read('src/OpenSourceNotice.jsx'),app=read('src/App.jsx')
 assert.match(footer,/<footer className="open-source-notice"/)
 assert.match(footer,/Race Element.*GPL-3\.0/)
 assert.match(footer,/RiddleTime\/Race-Element/)
 assert.match(footer,/Converter source &amp; credits/)
 assert.doesNotMatch(app,/<OpenSourceNotice garage/)
})

test('source UI text is UTF-8 without known mojibake sequences',()=>{
 const paths=[]
 function walk(dir){for(const item of readdirSync(new URL(`../${dir}/`,import.meta.url),{withFileTypes:true})){
  const path=join(dir,item.name).replaceAll('\\','/')
  if(item.isDirectory()){if(!['assets','setupEngine'].includes(item.name))walk(path)}
  else if(/\.(jsx|js|css)$/.test(item.name))paths.push(path)
 }}
 walk('src')
 for(const path of paths)assert.doesNotMatch(read(path),/(?:Â.|Ã.|â..)/,path)
 assert.match(read('src/V5.jsx'),/Show all circuits[^\n]+>▾<\/button>/)
})

test('Team Hub shows early second-team entry only when server member limit allows it',()=>{
 const ui=read('src/MemberTeamHub.jsx')
 assert.match(ui,/state\.memberLimit\|\|1/)
 assert.match(ui,/memberships\.length<memberLimit&&<details/)
 assert.match(ui,/owned\.length===1\?'Create Second Team':'Create Team'/)
 assert.ok(ui.indexOf('Create Second Team')<ui.indexOf('{managedTeam&&<TeamDetails'))
 assert.match(ui,/Team limits are unavailable until the pending Team Hub database migration is installed/)
})
