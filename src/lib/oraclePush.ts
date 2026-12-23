export async function phoneSubscription(publicKey:string){
  if(!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)){
    throw Error('Use um navegador com notificações. No iPhone, abra pela Tela de Início.')
  }
  if(await Notification.requestPermission()!=='granted')throw Error('Permita as notificações para vincular o celular.')
  const reg=await navigator.serviceWorker.getRegistration('/oraculo/')
  if(!reg?.active||reg.scope!==location.origin+'/oraculo/'||!publicKey)throw Error('Atualize a página e tente novamente.')
  const key=Uint8Array.from(atob(publicKey.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))
  const old=await reg.pushManager.getSubscription()
  if(old){
    const prior=new Uint8Array(old.options.applicationServerKey||new ArrayBuffer(0))
    if(prior.length===key.length&&key.every((v,i)=>v===prior[i]))return old
    await old.unsubscribe()
  }
  return reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key})
}