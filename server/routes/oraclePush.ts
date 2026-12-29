import * as webpush from 'web-push'

// Cada vínculo restaurado conserva sua chave de assinatura.
export const vapid=webpush.generateVAPIDKeys()
export const publicKey=vapid.publicKey
type Subscription=import('web-push').PushSubscription
type Alert={id:string,title:string,body:string,sound:string,at:number}
const recent=new WeakMap<Channel,Alert[]>()
export function monitorAlerts(channel:Channel){
  return (recent.get(channel)??[]).filter(alert=>Date.now()-alert.at<90000)
}
import { sendAndroid,type Device } from './oracleFcm.js'
export type Channel={android?:Device,signing?:typeof vapid,sub?:Subscription,seen:Set<string>,error?:boolean}
const destinations=new Set(['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'])

export function subscribe(body:unknown):Subscription|null {
  try{
    const {endpoint,keys} = body as Subscription
    if(typeof endpoint!=='string'||endpoint.length>2048)return null
    const u=new URL(endpoint)
    if(u.protocol!=='https:'||u.port||u.username||u.password||u.hash||
      !(destinations.has(u.hostname)||u.hostname.endsWith('.push.apple.com')||u.hostname.endsWith('.notify.windows.com')))return null
    if(!/^[\w-]{87}$/.test(keys.p256dh)||!/^[\w-]{22}$/.test(keys.auth))return null
    return {endpoint:u.href,keys:{p256dh:keys.p256dh,auth:keys.auth}}
  }catch{return null}
}

export function dispatch(channel:Channel,rows:unknown,deliver=webpush.sendNotification,account=''){
  const sub=channel.sub
  if(!Array.isArray(rows))return
  for(const row of rows.slice(0,10)){
    if(!row||typeof row.id!=='string'||!/^[a-f0-9]{32}$/.test(row.id)||channel.seen.has(row.id))continue
    const text=(v:unknown,n:number)=>typeof v==='string'&&v.length<=n&&!/[\x00-\x1f]/.test(v)
    const notice=row.kind==='marketing'||row.kind==='indicator'
    if(notice?(!text(row.title,96)||!text(row.body,250)):
      ![row.symbol,row.label,row.money].every(v=>text(v,80)))continue
    channel.seen.add(row.id)
    if(channel.seen.size>200)channel.seen.delete(channel.seen.values().next().value!)
    const label=account?' · conta '+account:''
    const title=notice?(row.kind==='marketing'?'Oráculo · Marketing':'Oráculo · Oportunidade'+label):'Oráculo · Fechamento'+label
    const body=notice?[row.title,row.body].filter(Boolean).join(' · '):
      row.symbol+' · '+row.label+' · '+row.money+(row.incomplete?' (custos incompletos)':'')
    const sound=notice?(row.kind==='marketing'?'mensagem':'opportunity'):
        Number.parseFloat(row.money)>0?'profit':'closed'
    const alerts=monitorAlerts(channel)
    alerts.push({id:row.id,title,body,sound,at:Date.now()})
    recent.set(channel,alerts.slice(-50))
    if(channel.android)void sendAndroid(channel.android,row.id,sound,title,body)
    if(sub)void notify(channel,sub,row.id,title,body,deliver)
  }
}

async function notify(channel:Channel,sub:Subscription,id:string,title:string,body:string,deliver:typeof webpush.sendNotification){
  if(channel.sub!==sub)return false
  try{
      await deliver(sub,JSON.stringify({id,title,body}),{
        TTL:90,timeout:8000,urgency:'high',
        vapidDetails:{subject:'https://forexrendimento.com',...(channel.signing??vapid)}
      })
    if(channel.sub===sub)channel.error=false
    return true
  }catch(err:any){
    if(channel.sub===sub){
      channel.error=true
      if([404,410].includes(err?.statusCode))delete channel.sub
    }
    return false
  }
}

export function testNotification(channel:Channel,id:string,deliver=webpush.sendNotification){
  return channel.sub && notify(channel,channel.sub,id,'Oráculo · Teste de notificação',
    'Este é um teste do alerta de fechamento. Nenhuma operação foi realizada.',deliver)
}
