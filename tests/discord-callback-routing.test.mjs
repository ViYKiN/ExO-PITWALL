import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

test('Vercel serves the existing Discord callback component for the registered redirect path',()=>{
 const config=JSON.parse(readFileSync(new URL('../vercel.json',import.meta.url),'utf8'))
 assert.deepEqual(config.rewrites,[{source:'/discord-link',destination:'/index.html'}])
 const client=readFileSync(new URL('../src/discordReturn.js',import.meta.url),'utf8')
 const app=readFileSync(new URL('../src/main.jsx',import.meta.url),'utf8')
 assert.match(client,/pathname\.replace\(\/\\\/\$\/, ''\) !== '\/discord-link'/)
 assert.match(client,/history\.replaceState/)
 assert.match(app,/discordReturn \? <DiscordLinkCallback \/>/)
})
