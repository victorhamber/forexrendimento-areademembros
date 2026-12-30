import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
process.env.JWT_SECRET=randomBytes(32).toString('hex')
const {registerOracleLive}=await import('../server/routes/oracleLive.ts')
const {signUserToken}=await import('../server/auth/jwt.ts')
let member,desktop
registerOracleLive({all:(_,fn)=>member=fn,post:(_,fn)=>desktop=fn})
const email='mock@example.invalid', user=signUserToken('demo',email)
async function run(fn,token,action,body={}){
 let output
 const res={set(){},sendStatus(n){output=n},json(data){output=data}}
 await fn({get:()=> 'android',query:{},ip:'127.0.0.1',method:action==='live'?'GET':'POST',path:'/'+action,params:{action},body,headers:{authorization:'Bearer '+token}},res)
 return output
}
const snap={balance:10,equity:10,gain:2,loss:5,orders:0,total:0,currency:'USD',running:false,paused:false,goals:[],positions:[]}
async function link(account){
 const {code}=await run(member,user,'pair')
 assert.match(code,/^[0-9]{6}$/)
 const result=await run(desktop,code,'claim',{email,account})
 assert.ok(result.token)
 assert.equal((await run(desktop,result.token,'update',{...snap,account})).pause,false)
 assert.equal(await run(desktop,code,'claim',{email,account}),401)
 return result.token
}
const t=await link('111'),other=await link('222'),newT=await link('111')
assert.equal(await run(desktop,t,'update',{...snap,account:'111'}),401)
assert.equal((await run(desktop,other,'update',{...snap,account:'222'})).pause,false)
assert.equal((await run(member,user,'live')).accounts.length,2)
assert.equal(await run(desktop,newT,'update',{...snap,account:'222'}),409)
console.log('OK')
