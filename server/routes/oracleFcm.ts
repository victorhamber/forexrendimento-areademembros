import jwt from 'jsonwebtoken'

export type Device={token:string,binding:string}
export function validDevice(d:any):d is Device{
  return typeof d?.token==='string'&&/^[A-Za-z0-9:_-]{30,4096}$/.test(d.token)
    && typeof d.binding==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(d.binding)
}

let cached:{value:string,until:number}|undefined
let pending:Promise<string>|undefined
async function authorize(){
  const email=process.env.ORACULO_FCM_EMAIL
  const key=process.env.ORACULO_FCM_PRIVATE_KEY?.replace(/\\n/g,'\n')
  if(!key||!email||!email.endsWith('@oraculo-monitor.iam.gserviceaccount.com'))throw Error('FCM não configurado')
  const url='https://oauth2.googleapis.com/token'
  const assertion=jwt.sign({scope:'https://www.googleapis.com/auth/firebase.messaging'},key,
    {algorithm:'RS256',issuer:email,audience:url,expiresIn:3600})
  const r=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
    body:new URLSearchParams({assertion,grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer'})})
  if(!r.ok)throw Error('FCM OAuth')
  const data=await r.json() as any
  if(typeof data.access_token!=='string')throw Error('FCM OAuth')
  cached={value:data.access_token,until:Date.now()+3300000}
  return cached.value
}
export async function sendAndroid(device:Device,id:string,sound:string,title:string,body:string){
  if(!validDevice(device)||!process.env.ORACULO_FCM_EMAIL)return
  if(typeof title!=='string'||!title||title.length>96||typeof body!=='string'||!body||body.length>250)return
  try{
    const access=cached&&Date.now()<cached.until?cached.value:await(pending??=authorize().finally(()=>{pending=undefined}))
    const r=await fetch('https://fcm.googleapis.com/v1/projects/oraculo-monitor/messages:send',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
      headers:{Authorization:'Bearer '+access,'Content-Type':'application/json'},
      body:JSON.stringify({message:{token:device.token,data:{id,sound,binding:device.binding,title,body},
        android:{priority:'HIGH',ttl:'90s'}}})
    })
    if(r.status===401)cached=undefined
    if(!r.ok)console.warn('Oráculo Android · falha FCM',r.status)
    await r.body?.cancel()
  }catch{console.warn('Oráculo Android · envio indisponível')}
}
