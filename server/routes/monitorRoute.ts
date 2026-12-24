import type { Application } from 'express'
import { randomInt } from 'node:crypto'
import { checkRateLimit } from '../lib/rateLimitMem.js'

// Confirma apenas o destino. Este código nunca emite sessão nem substitui a senha.
export function registerMonitorRoute(app:Application, forex:boolean,
  deliver:(email:string,code:string)=>Promise<void>) {
  const pending=new Map<string,{code:string,until:number,tries:number}>()
  const ttl=300000
  setInterval(()=>{for(const [k,v] of pending)if(v.until<=Date.now())pending.delete(k)},60000).unref()
  app.post('/api/auth/monitor-route',(req,res)=>{
    res.set('Cache-Control','no-store')
    const {email,nonce,code}=req.body||{}
    if(typeof email!=='string'||email.length>254||!/^\S+@\S+\.\S+$/.test(email)
      ||typeof nonce!=='string'||!/^[a-f0-9]{32}$/.test(nonce))return res.sendStatus(400)
    const address=email.trim().toLowerCase()
    const ip=req.ip||req.socket.remoteAddress||'unknown'
    if(!checkRateLimit('monitor:ip:'+ip,40,600000))return res.sendStatus(429)
    const key=nonce+':'+address
    if(code!==undefined){
      const record=pending.get(key)
      if(!record||record.until<=Date.now()||record.tries<=0)return res.sendStatus(401)
      record.tries--
      if(typeof code!=='string'||code!==record.code)return res.sendStatus(401)
      pending.delete(key)
      return res.json({verified:true})
    }
    if(!checkRateLimit('monitor:send:'+address,3,600000)||pending.size>=5000)return res.sendStatus(429)
    if(pending.has(key))return res.json({accepted:true})
    const pin=String(forex?randomInt(100000,550000):randomInt(550000,1000000))
    const entry={code:pin,until:Date.now()+ttl,tries:5}
    pending.set(key,entry)
    res.json({accepted:true})
    void deliver(address,pin).catch(()=>{if(pending.get(key)===entry)pending.delete(key)})
  })
}
