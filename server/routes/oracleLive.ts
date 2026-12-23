import type { Application } from 'express'
import { randomBytes, createHash } from 'node:crypto'
import { resolveUserId, resolveUserEmail } from '../auth/resolveUser.js'
import { checkRateLimit } from '../lib/rateLimitMem.js'

function snapshot(b:any) {
  if (!b || ![b.balance,b.equity,b.gain,b.loss].every(Number.isFinite)
      || ![b.orders,b.total].every(n=>Number.isSafeInteger(n)&&n>=0)
      || typeof b.currency!=='string'|| b.currency.length>16
      || typeof b.running!=='boolean'||typeof b.paused!=='boolean'
      || !Array.isArray(b.goals)||b.goals.length>20||!b.goals.every((g:unknown)=>typeof g==='string'&&g.length<=60)
      || !Array.isArray(b.positions)||b.positions.length!==Math.min(100,b.total)) return null
  const positions=[]
  for(const p of b.positions){
    if(!p||typeof p.symbol!=='string'||p.symbol.length>64||!['BUY','SELL'].includes(p.side)
      ||!Number.isFinite(p.profit)||!Number.isFinite(p.lots)||p.lots<=0)return null
    positions.push({symbol:p.symbol,side:p.side,lots:p.lots,profit:p.profit})
  }
  const {balance,equity,gain,loss,orders,total,currency,running,paused,goals}=b
  return {balance,equity,gain,loss,orders,total,currency,running,paused,goals,positions}
}
const hash=(v:string)=>createHash('sha256').update(v).digest('hex')
type Session={email:string,key:string,expires:number,claimed:boolean,pending:boolean,updated:number,data:ReturnType<typeof snapshot>}
export function registerOracleLive(app: Application){
  const sessions=new Map<string,Session>()
  const keys=new Map<string,string>()
  function clear(id:string){
    const s=sessions.get(id)
    if(s)keys.delete(s.key)
    sessions.delete(id)
  }
  function lookup(id:string){
    const s=sessions.get(id)
    if(s && s.expires>Date.now())return s
    clear(id)
    return undefined
  }
  setInterval(()=>{for(const id of sessions.keys())lookup(id)},30000).unref()
  app.all(['/api/me/oraculo/live','/api/me/oraculo/live/:action'],(req,res)=>{
    res.set('Cache-Control','no-store')
    if(!process.env.JWT_SECRET?.trim())return res.sendStatus(503)
    const id=resolveUserId(req), email=resolveUserEmail(req)?.trim().toLowerCase()
    if(!id||!email)return res.sendStatus(401)
    if(!checkRateLimit('oracle-member:'+id,60,60000))return res.sendStatus(429)
    const s=lookup(id)
    if(req.method==='GET')return res.json({linked:!!s?.claimed,pending:!!s?.pending,data:s?.data??null,age:s?.updated?Date.now()-s.updated:null})
    if(req.method==='DELETE'){clear(id);return res.json({ok:true})}
    if(req.method!=='POST')return res.sendStatus(405)
    if(req.path.endsWith('/pair')){
      if(s?.pending)return res.sendStatus(409)
      clear(id)
      const code=randomBytes(16).toString('hex'),key=hash(code)
      sessions.set(id,{key,email,expires:Date.now()+300000,claimed:false,pending:false,updated:0,data:null})
      keys.set(key,id)
      return res.json({code})
    }
    if(!req.path.endsWith('/pause')||!s?.data||Date.now()-s.updated>30000)return res.sendStatus(409)
    s.pending=!s.data.paused
    return res.json({ok:true})
  })
  app.post('/api/oraculo/live/:action',(req,res)=>{
    res.set('Cache-Control','no-store')
    const token=req.headers.authorization?.match(/^Bearer ([a-f0-9]{32,64})$/)?.[1]
    const id=token && keys.get(hash(token)),s=id?lookup(id):undefined
    if(!s||!id)return res.sendStatus(401)
    if(!checkRateLimit('oracle-device:'+id,40,60000))return res.sendStatus(429)
    if(req.params.action==='claim'&&!s.claimed&&typeof req.body?.email==='string'&&req.body.email.trim().toLowerCase()===s.email){
      keys.delete(s.key)
      const secret=randomBytes(32).toString('hex')
      s.key=hash(secret)
      keys.set(s.key,id)
      s.claimed=true
      s.expires=Date.now()+120000
      return res.json({token:secret})
    }
    if(req.params.action!=='update'||!s.claimed)return res.sendStatus(403)
    const data=snapshot(req.body)
    if(!data)return res.sendStatus(400)
    s.updated=Date.now()
    s.data=data
    s.expires=s.updated+120000
    if(data.paused)s.pending=false
    return res.json({pause:s.pending})
  })
}
