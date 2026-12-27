import {timingSafeEqual} from 'node:crypto'
crypto.subtle.timingSafeEqual=timingSafeEqual
import {DatabaseSync} from 'node:sqlite'
import assert from 'node:assert/strict'
import {Mobile} from './.test-dist/mobile.mjs'
const db=new DatabaseSync(':memory:')
const sql={exec(q,...args){const rows=db.prepare(q).all(...args);return {toArray:()=>rows}}}
const owner=crypto.randomUUID()
const mobile=new Mobile({storage:{sql}},{RELAY:{},RINGPERMIT_AGENT_TOKEN:crypto.randomUUID(),RINGPERMIT_OWNER_TOKEN:owner},{rate(){}})
const post=(path,t)=>mobile.route(new Request('https://test.invalid/mobile'+path,{method:'POST',headers:{Authorization:'Bearer '+t}}),path)
const now=Date.now()
Date.now=()=>now
const invite=await (await post('/invite',owner)).json()
assert.equal(invite.expires_in,300)
Date.now=()=>now+300000
assert.equal((await post('/pair',invite.code)).status,401)
console.log('PASS invitation expired at 300 seconds, simulated clock and SQLite adapter')
