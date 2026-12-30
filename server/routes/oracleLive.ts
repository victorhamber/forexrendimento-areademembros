import type { PrismaClient } from '@prisma/client'
import { createCipheriv, createDecipheriv, createHmac } from 'node:crypto'

import { validDevice } from './oracleFcm.js'
const lifetime=30*86400000
const ticketTtl=45000
function keyFor(id:string){
  return createHmac('sha256',process.env.JWT_SECRET!.trim()).update('live-pairing-v1:'+id).digest()
}
function seal(id:string,value:unknown){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',keyFor(id),iv)
  return Buffer.concat([iv,cipher.update(JSON.stringify(value)),cipher.final(),cipher.getAuthTag()]).toString('base64')
}
function openBinding(id:string,value:string){
  const bytes=Buffer.from(value,'base64')
  const cipher=createDecipheriv('aes-256-gcm',keyFor(id),bytes.subarray(0,12))
  cipher.setAuthTag(bytes.subarray(-16))
  return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()]).toString())
}
import { vapid, publicKey, subscribe, dispatch, monitorAlerts, testNotification, type Channel } from './oraclePush.js'
import type { Application } from 'express'
import { randomBytes, randomInt, createHash } from 'node:crypto'
import { resolveUserId, resolveUserEmail } from '../auth/resolveUser.js'
import { checkRateLimit } from '../lib/rateLimitMem.js'

type Ticket={id:string,symbol:string,side:'buy'|'sell',lot:number,sl:boolean,tp:boolean,trail:boolean}
type Close={id:string,ticket:number,symbol:string,side:'BUY'|'SELL',lots:number}
type Automation={id:string,enabled:boolean}
type TicketResult={id:string,ok:boolean,text:string}
function names(value:unknown){
  if(value===undefined)return [] as string[]
  if(!Array.isArray(value)||value.length>40)return null
  const out:string[]=[]
  for(const name of value){
    if(typeof name!=='string'||!name||name.length>64)return null
    if(!out.includes(name))out.push(name)
  }
  return out
}
export function ticketOf(b:any):Ticket|null{
  if(!b||typeof b.id!=='string'||!/^[a-f0-9]{32}$/.test(b.id)
    ||typeof b.symbol!=='string'||!b.symbol||b.symbol.length>64
    ||(b.side!=='buy'&&b.side!=='sell')
    ||typeof b.sl!=='boolean'||typeof b.tp!=='boolean'||typeof b.trail!=='boolean'
    ||(b.trail&&!b.sl)||!Number.isFinite(b.lot))return null
  const lot=Math.round(b.lot*100)/100
  if(lot<0.01||lot>100)return null
  return {id:b.id,symbol:b.symbol,side:b.side,lot,sl:b.sl,tp:b.tp,trail:b.trail}
}
export function closeOf(b:any):Close|null{
  if(!b||typeof b.id!=='string'||!/^[a-f0-9]{32}$/.test(b.id)
    ||!Number.isSafeInteger(b.ticket)||b.ticket<=0
    ||typeof b.symbol!=='string'||!b.symbol||b.symbol.length>64
    ||(b.side!=='BUY'&&b.side!=='SELL')||!Number.isFinite(b.lots))return null
  const lots=Math.round(b.lots*100)/100
  if(lots<0.01||lots>100)return null
  return {id:b.id,ticket:b.ticket,symbol:b.symbol,side:b.side,lots}
}
export function automationOf(b:any):Automation|null{
  if(!b||typeof b.id!=='string'||!/^[a-f0-9]{32}$/.test(b.id)||typeof b.enabled!=='boolean')return null
  return {id:b.id,enabled:b.enabled}
}
function resultOf(b:any):TicketResult|null{
  if(!b||typeof b.id!=='string'||!/^[a-f0-9]{32}$/.test(b.id)||typeof b.ok!=='boolean'
    ||typeof b.text!=='string'||!b.text||b.text.length>240)return null
  return {id:b.id,ok:b.ok,text:b.text}
}
export function snapshot(b:any) {
  if (!b || ![b.balance,b.equity,b.gain,b.loss].every(Number.isFinite)
      || ![b.orders,b.total].every(n=>Number.isSafeInteger(n)&&n>=0)
      || typeof b.currency!=='string'|| b.currency.length>16
      || typeof b.running!=='boolean'||typeof b.paused!=='boolean'
      || !Array.isArray(b.goals)||b.goals.length>20||!b.goals.every((g:unknown)=>typeof g==='string'&&g.length<=60)
      || !Array.isArray(b.positions)||b.positions.length!==Math.min(100,b.total)) return null
  const symbols=names(b.symbols)
  if(!symbols)return null
  const positions=[]
  for(const p of b.positions){
    if(!p||typeof p.symbol!=='string'||p.symbol.length>64||!['BUY','SELL'].includes(p.side)
      ||!Number.isFinite(p.profit)||!Number.isFinite(p.lots)||p.lots<=0)return null
    if(p.ticket!==undefined&&(!Number.isSafeInteger(p.ticket)||p.ticket<=0))return null
    positions.push(p.ticket===undefined
      ?{symbol:p.symbol,side:p.side,lots:p.lots,profit:p.profit}
      :{symbol:p.symbol,side:p.side,lots:p.lots,profit:p.profit,ticket:p.ticket})
  }
  const {balance,equity,gain,loss,orders,total,currency,running,paused,goals}=b
  const closed=b.closed&&[b.closed.day,b.closed.week,b.closed.month].every(Number.isFinite)
    ? {day:b.closed.day,week:b.closed.week,month:b.closed.month}:null
  const account=accountOf(b.account)
  return {balance,equity,gain,loss,orders,total,currency,running,paused,goals,positions,closed,symbols,account}
}
const hash=(v:string)=>createHash('sha256').update(v).digest('hex')
function accountOf(value:unknown){
  const text=typeof value==='number'&&Number.isSafeInteger(value)?String(value):typeof value==='string'?value.trim():''
  return /^\d{1,20}$/.test(text)?text:''
}
type Session={userId:string,account:string,channel:Channel,email:string,key:string,expires:number,claimed:boolean,pending:boolean,updated:number,data:ReturnType<typeof snapshot>,ticket:Ticket|null,ticketAt:number,ticketResult:TicketResult|null,close:Close|null,closeAt:number,closeResult:TicketResult|null,automation:Automation|null,automationAt:number,automationResult:TicketResult|null}
function blank():Pick<Session,'ticket'|'ticketAt'|'ticketResult'|'close'|'closeAt'|'closeResult'|'automation'|'automationAt'|'automationResult'>{
  return {ticket:null,ticketAt:0,ticketResult:null,close:null,closeAt:0,closeResult:null,automation:null,automationAt:0,automationResult:null}
}
function busyCommand(s:Session){
  return !!(s.ticket||s.close||s.automation)
}
export function registerOracleLive(app: Application,deliver?:typeof import('web-push').sendNotification,db?:PrismaClient){
  const sessions=new Map<string,Session>()
  const keys=new Map<string,string>()
  const owners=new Map<string,Set<string>>()
  // Somente a credencial protegida é persistida. Dados da conta ficam em memória.
  let initialized:Promise<void>|undefined
  function remember(key:string,session:Session){
    sessions.set(key,session)
    const owned=owners.get(session.userId)??new Set<string>()
    owned.add(key)
    owners.set(session.userId,owned)
    if(session.claimed)keys.set(session.key,key)
  }
  function claimed(userId:string){
    const list:Session[]=[]
    for(const key of owners.get(userId)??[]){
      const session=lookupKey(key)
      if(session?.claimed)list.push(session)
    }
    return list
  }
  function chosen(userId:string,account:string){
    const list=claimed(userId)
    return list.find(session=>session.account===account)??list.find(session=>!account&&!session.account)??list.sort((a,b)=>b.updated-a.updated)[0]
  }
  function pendingOf(userId:string){
    return lookupKey('pending:'+userId)
  }
  async function load(){
    if(!db)return
    await db.oraclePairing.deleteMany({where:{expires:{lte:new Date()}}})
    await db.oracleAccountPairing.deleteMany({where:{expires:{lte:new Date()}}})
    const legacy=await db.oraclePairing.findMany({where:{expires:{gt:new Date()}}})
    for(const row of legacy){
      let saved
      try{saved=openBinding(row.userId,row.binding)}catch{continue}
      remember(row.digest,{userId:row.userId,account:accountOf(saved.account),channel:{android:validDevice(saved.android)?saved.android:undefined,sub:subscribe(saved.sub)??undefined,signing:saved.signing,seen:new Set()},email:saved.email,key:row.digest,claimed:true,
        pending:false,updated:0,data:null,expires:row.expires.getTime(),...blank()})
    }
    const rows=await db.oracleAccountPairing.findMany({where:{expires:{gt:new Date()}}})
    for(const row of rows){
      let saved
      try{saved=openBinding(row.userId,row.binding)}catch{continue}
      remember(row.digest,{userId:row.userId,account:accountOf(row.account)||accountOf(saved.account),channel:{android:validDevice(saved.android)?saved.android:undefined,sub:subscribe(saved.sub)??undefined,signing:saved.signing,seen:new Set()},email:saved.email,key:row.digest,claimed:true,
        pending:false,updated:0,data:null,expires:row.expires.getTime(),...blank()})
    }
  }
  if(db)app.use(['/api/me/oraculo/live','/api/oraculo/live'],async (_req,res,next)=>{
    if(!process.env.JWT_SECRET?.trim())return res.sendStatus(503)
    try{await (initialized??=load())}
    catch{initialized=undefined;return res.sendStatus(503)}
    next()
  })
  async function revoke(id:string){
    for(const key of [...(owners.get(id)??[])])clear(key)
    await db?.oraclePairing.deleteMany({where:{userId:id}})
    await db?.oracleAccountPairing.deleteMany({where:{userId:id}})
  }
  function clear(id:string){
    const s=sessions.get(id)
    if(s){
      delete s.channel.sub
      keys.delete(s.key)
      owners.get(s.userId)?.delete(id)
    }
    sessions.delete(id)
  }
  function expireTicket(s:Session){
    if(s.ticket&&Date.now()-s.ticketAt>ticketTtl){
      s.ticketResult={id:s.ticket.id,ok:false,text:'Pedido expirado. O computador não confirmou a tempo.'}
      s.ticket=null
    }
    if(s.close&&Date.now()-s.closeAt>ticketTtl){
      s.closeResult={id:s.close.id,ok:false,text:'Pedido expirado. O computador não confirmou a tempo.'}
      s.close=null
    }
    if(s.automation&&Date.now()-s.automationAt>ticketTtl){
      s.automationResult={id:s.automation.id,ok:false,text:'Pedido expirado. O computador não confirmou a tempo.'}
      s.automation=null
    }
  }
  function lookupKey(id:string){
    const s=sessions.get(id)
    if(s && s.expires>Date.now()){
      if(s.data && Date.now()-s.updated>120000)s.data=null
      expireTicket(s)
      return s
    }
    if(s)clear(id)
    return undefined
  }
  function lookup(id:string){
    return chosen(id,'')??pendingOf(id)
  }
  setInterval(()=>{for(const id of [...sessions.keys()])lookupKey(id)},30000).unref()
  if(db)setInterval(()=>{
    void db.oraclePairing.deleteMany({where:{expires:{lte:new Date()}}}).catch(()=>{})
    void db.oracleAccountPairing.deleteMany({where:{expires:{lte:new Date()}}}).catch(()=>{})
  },3600000).unref()
  app.all(['/api/me/oraculo/live','/api/me/oraculo/live/:action'],async (req,res)=>{
    res.set('Cache-Control','no-store')
    if(!process.env.JWT_SECRET?.trim())return res.sendStatus(503)
    const id=resolveUserId(req), email=resolveUserEmail(req)?.trim().toLowerCase()
    if(!id||!email)return res.sendStatus(401)
    if(!checkRateLimit('oracle-member:'+id,90,60000))return res.sendStatus(429)
    const wanted=accountOf(req.query.account)
    const linked=claimed(id).filter(session=>session.email===email)
    const s=chosen(id,wanted)??pendingOf(id)
    const events=req.get('X-Oraculo-Monitor')==='android'?linked.flatMap(session=>monitorAlerts(session.channel)) :[]
    if(req.method==='GET')return res.json({publicKey,
      ...(events.length?{events}:{}),alerts:linked.some(session=>!!session.channel.sub),failed:linked.some(session=>!!session.channel.error),linked:linked.length>0,pending:linked.some(session=>session.pending),
      accounts:linked.map(session=>({account:session.account,age:session.updated?Date.now()-session.updated:null,running:!!session.data?.running,paused:!!session.data?.paused})),
      account:s?.claimed?s.account:'',
      data:s?.claimed?s.data??null:null,age:s?.claimed&&s.updated?Date.now()-s.updated:null,
      ticket:s?.ticket??null,ticket_result:s?.ticketResult??null,
      close:s?.close??null,close_result:s?.closeResult??null,
      automation:s?.automation??null,automation_result:s?.automationResult??null})
    if(req.method==='DELETE'){await revoke(id);return res.json({ok:true})}
    if(req.method!=='POST')return res.sendStatus(405)
    if(req.path.endsWith('/android')){
      if(!linked.length||!validDevice(req.body))return res.sendStatus(400)
      const {token,binding}=req.body,android={token,binding}
      for(const session of linked){
        if(session.channel.android?.token===token&&session.channel.android.binding===binding)continue
        if(db){
          const saved=seal(id,{sub:session.channel.sub,signing:session.channel.signing,email:session.email,android,account:session.account})
          const modern=await db.oracleAccountPairing.updateMany({where:{userId:id,digest:session.key},data:{binding:saved,account:session.account}})
          if(!modern.count){
            const legacy=await db.oraclePairing.updateMany({where:{userId:id,digest:session.key},data:{binding:saved}})
            if(!legacy.count)return res.sendStatus(409)
          }
        }
        session.channel.android=android
      }
      return res.json({registered:true})
    }
    if(req.path.endsWith('/test-alert')){
      if(!s?.claimed||!s.channel.sub||s.email!==email||req.body?.endpoint!==s.channel.sub.endpoint)return res.sendStatus(409)
      if(!checkRateLimit('oracle-test:'+id,3,60000))return res.sendStatus(429)
      const ok=await testNotification(s.channel,randomBytes(16).toString('hex'),deliver)
      return ok?res.json({ok:true}):res.sendStatus(502)
    }
    if(req.path.endsWith('/pair')){
      if(!checkRateLimit('pair-issue:'+id,5,300000))return res.sendStatus(429)
      const android=req.get('X-Oraculo-Monitor')==='android'
      const current=linked[0]
      const sub=subscribe(req.body?.subscription)??current?.channel.sub
      if(!sub&&!android&&!current)return res.sendStatus(400)
      const previous=pendingOf(id)
      if(previous){
        keys.delete(previous.key)
        clear('pending:'+id)
      }
      let code='',key=''
      for(let i=0;i<20;i++){
        code=String(randomInt(1000000)).padStart(6,'0')
        key=hash(code)
        if(!keys.has(key))break
      }
      if(keys.has(key))return res.sendStatus(503)
      remember('pending:'+id,{userId:id,account:'',channel:{android:current?.channel.android,sub,signing:vapid,seen:new Set()},key,email,expires:Date.now()+300000,claimed:false,pending:false,updated:0,data:null,...blank()})
      keys.set(key,'pending:'+id)
      return res.json({code})
    }
    const target=chosen(id,accountOf(req.body?.account) || wanted)
    if(req.path.endsWith('/ticket')){
      if(!target?.claimed||target.email!==email||!target.data||Date.now()-target.updated>30000)return res.sendStatus(409)
      const ticket=ticketOf(req.body)
      if(!ticket)return res.sendStatus(400)
      if(!target.data.symbols.includes(ticket.symbol)||busyCommand(target)||target.ticketResult?.id===ticket.id)return res.sendStatus(409)
      if(!checkRateLimit('oracle-ticket:'+id,8,60000))return res.sendStatus(429)
      target.ticket=ticket
      target.ticketAt=Date.now()
      target.ticketResult=null
      return res.json({ok:true,id:ticket.id})
    }
    if(req.path.endsWith('/close')){
      if(!target?.claimed||target.email!==email||!target.data||Date.now()-target.updated>30000)return res.sendStatus(409)
      const close=closeOf(req.body)
      if(!close)return res.sendStatus(400)
      const live=target.data.positions.find(p=>p.ticket===close.ticket)
      if(!live||live.symbol!==close.symbol||live.side!==close.side||Math.abs(live.lots-close.lots)>1e-9
        ||busyCommand(target)||target.closeResult?.id===close.id)return res.sendStatus(409)
      if(!checkRateLimit('oracle-ticket:'+id,8,60000))return res.sendStatus(429)
      target.close=close
      target.closeAt=Date.now()
      target.closeResult=null
      return res.json({ok:true,id:close.id})
    }
    if(req.path.endsWith('/automation')){
      if(!target?.claimed||target.email!==email||!target.data||Date.now()-target.updated>30000)return res.sendStatus(409)
      const automation=automationOf(req.body)
      if(!automation)return res.sendStatus(400)
      if(busyCommand(target)||target.automationResult?.id===automation.id)return res.sendStatus(409)
      if(!checkRateLimit('oracle-ticket:'+id,8,60000))return res.sendStatus(429)
      target.automation=automation
      target.automationAt=Date.now()
      target.automationResult=null
      return res.json({ok:true,id:automation.id})
    }
    if(!req.path.endsWith('/pause')||!target?.data||Date.now()-target.updated>30000)return res.sendStatus(409)
    target.pending=!target.data.paused
    return res.json({ok:true})
  })
  app.post('/api/oraculo/live/:action',async (req,res)=>{
    res.set('Cache-Control','no-store')
    const claim=req.params.action==='claim'
    const token=req.headers.authorization?.match(/^Bearer ([0-9]{6}|[a-f0-9]{64})$/)?.[1]
    if(!token||token.length!==(claim?6:64))return res.sendStatus(401)
    const email=typeof req.body?.email==='string'?req.body.email.trim().toLowerCase():''
    if(claim){
      if(!email||email.length>320)return res.sendStatus(401)
      if(!checkRateLimit('claim-ip:'+req.ip,60,300000)||
         !checkRateLimit('claim-email:'+hash(email),8,300000))return res.sendStatus(429)
    }
    const slot=keys.get(hash(token)),s=slot?lookupKey(slot):undefined
    const id=s?.userId
    if(!s||!id||(claim&&(s.claimed||email!==s.email)))return res.sendStatus(401)
    if(!checkRateLimit('oracle-device:'+id,40,60000))return res.sendStatus(429)
    if(claim){
      const account=accountOf(req.body?.account)
      const previous=claimed(id).find(session=>session.account===account)
      if(!s.channel.android){
        const donor=claimed(id).find(session=>session.channel.android)
        if(donor)s.channel.android=donor.channel.android
      }
      if(!s.channel.sub){
        const donor=claimed(id).find(session=>session.channel.sub)
        if(donor){s.channel.sub=donor.channel.sub;s.channel.signing=donor.channel.signing??s.channel.signing}
      }
      // Consumir antes do primeiro await e preservar o canal do navegador.
      keys.delete(s.key)
      sessions.delete('pending:'+id)
      owners.get(id)?.delete('pending:'+id)
      const secret=randomBytes(32).toString('hex')
      s.key=hash(secret)
      s.account=account
      s.expires=Date.now()+lifetime
      const digest=s.key
      if(db){
        const binding=seal(id,{sub:s.channel.sub,signing:s.channel.signing,email:s.email,android:s.channel.android,account})
        const values={digest,binding,expires:new Date(s.expires)}
        await db.oracleAccountPairing.upsert({where:{userId_account:{userId:id,account}},
          create:{userId:id,account,...values},update:values})
        if(previous)await db.oraclePairing.deleteMany({where:{userId:id,digest:previous.key}})
      }
      if(previous)clear(previous.key)
      s.claimed=true
      remember(digest,s)
      return res.json({token:secret,push:true})
    }
    if(req.params.action!=='update'||!s.claimed)return res.sendStatus(403)
    const data=snapshot(req.body)
    if(!data)return res.sendStatus(400)
    if(data.account&&s.account&&data.account!==s.account)return res.sendStatus(409)
    if(data.account&&!s.account){
      const clash=claimed(id).find(session=>session!==s&&session.account===data.account)
      if(clash)return res.sendStatus(409)
      s.account=data.account
      if(db){
        await db.oraclePairing.deleteMany({where:{userId:id,digest:s.key}})
        const binding=seal(id,{sub:s.channel.sub,signing:s.channel.signing,email:s.email,android:s.channel.android,account:s.account})
        await db.oracleAccountPairing.upsert({where:{digest:s.key},create:{userId:id,account:s.account,digest:s.key,binding,expires:new Date(s.expires)},update:{account:s.account,binding}})
      }
    }
    s.updated=Date.now()
    s.data=data
    if(s.expires-s.updated<lifetime-3600000){
      const expires=s.updated+lifetime
      if(db){
        const modern=await db.oracleAccountPairing.updateMany({where:{userId:id,digest:s.key},data:{expires:new Date(expires)}})
        const legacy=modern.count?modern:await db.oraclePairing.updateMany({where:{userId:id,digest:s.key},data:{expires:new Date(expires)}})
        if(!legacy.count||sessions.get(s.key)!==s){if(sessions.get(s.key)===s)clear(s.key);return res.sendStatus(401)}
      }
      s.expires=expires
    }
    if(data.paused)s.pending=false
    const reported=resultOf(req.body?.ticket_result)
    if(reported&&((s.ticket&&s.ticket.id===reported.id)||(s.ticketResult&&s.ticketResult.id===reported.id))){
      s.ticketResult=reported
      if(s.ticket?.id===reported.id)s.ticket=null
    }
    const closed=resultOf(req.body?.close_result)
    if(closed&&((s.close&&s.close.id===closed.id)||(s.closeResult&&s.closeResult.id===closed.id))){
      s.closeResult=closed
      if(s.close?.id===closed.id)s.close=null
    }
    const automated=resultOf(req.body?.automation_result)
    if(automated&&((s.automation&&s.automation.id===automated.id)||(s.automationResult&&s.automationResult.id===automated.id))){
      s.automationResult=automated
      if(s.automation?.id===automated.id)s.automation=null
    }
    expireTicket(s)
    dispatch(s.channel,req.body.closures,deliver,s.account)
    return res.json({pause:s.pending,push:true,ticket:s.ticket,close:s.close,automation:s.automation})
  })
}
