import {createRoot} from 'react-dom/client'
import {useState,useEffect, type FormEvent} from 'react'
import {Download,LogOut,Share,Smartphone} from 'lucide-react'
import {OracleLive} from '../pages/OracleLive'
import {buildMemberAuthHeaders,clearMemberSessionStorage,registerMemberSessionHandler,isMemberTokenExpired,MEMBER_TOKEN_KEY,MEMBER_EMAIL_KEY,MEMBER_USER_ID_KEY} from '../lib/memberSession'

declare global {
  interface Window {oraclePrompt?:Event & {prompt:()=>Promise<void>}}
}

function Install(){
  const [installed,done]=useState(matchMedia('(display-mode: standalone)').matches||!!(navigator as Navigator&{standalone?:boolean}).standalone)
  const [ready,enable]=useState(!!window.oraclePrompt)
  const [help,guide]=useState(false)
  useEffect(()=>{
    const available=()=>enable(true),installed=()=>done(true)
    window.addEventListener('oracle-install-ready',available)
    window.addEventListener('appinstalled',installed)
    return ()=>{window.removeEventListener('oracle-install-ready',available); window.removeEventListener('appinstalled',installed)}
  },[])
  if(installed)return null
  const apple=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)
  return <aside className="install">
    <div className="row"><Smartphone size={20}/><b>Oráculo no seu celular</b>
      <button className="primary" onClick={async()=>{
        if(!window.oraclePrompt){guide(!help);return}
        const offer=window.oraclePrompt
        delete window.oraclePrompt
        enable(false)
        try{await offer.prompt()}catch{guide(true)}
      }}><Download size={16}/>Instalar</button></div>
    {!ready&&(apple||help)&&<p>{apple?<><Share size={15}/> No Safari, toque em Compartilhar e em “Adicionar à Tela de Início”. Abra pelo ícone Oráculo.</>:'Abra esta página no Chrome ou Edge e escolha “Instalar aplicativo” ou “Adicionar à tela inicial” no menu do navegador.'}</p>}
  </aside>
}

function session(){
  const token=localStorage.getItem(MEMBER_TOKEN_KEY)
  return token&&!isMemberTokenExpired(token)?localStorage.getItem(MEMBER_USER_ID_KEY):null
}

function App(){
  const [user,set]=useState(session)
  const [error,warn]=useState('')
  const [busy,lock]=useState(false)
  useEffect(()=>{
    const sync=()=>set(session())
    window.addEventListener('storage',sync)
    const unregister=registerMemberSessionHandler(()=>{clearMemberSessionStorage();set(null);warn('Sessão expirada. Entre novamente.')})
    return ()=>{unregister();window.removeEventListener('storage',sync)}
  },[])
  async function login(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    const data=new FormData(e.currentTarget)
    lock(true);warn('')
    try{
      const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(data))})
      const info=await r.json()
      if(!r.ok||!info.token||!info.id||!info.email){warn('Confira seu e-mail e senha da área de membros.');return}
      clearMemberSessionStorage()
      localStorage.setItem(MEMBER_TOKEN_KEY,info.token)
      localStorage.setItem(MEMBER_USER_ID_KEY,info.id)
      localStorage.setItem(MEMBER_EMAIL_KEY,info.email)
      set(info.id)
    }catch{warn('Sem conexão com o Forex Rendimento. Tente novamente.')}
    finally{lock(false)}
  }
  function logout(){
    if(!confirm('Sair do Oráculo e da área de membros neste navegador?'))return
    if('serviceWorker' in navigator&&'PushManager' in window)void navigator.serviceWorker.getRegistration().then(r=>r?.pushManager.getSubscription()).then(s=>s?.unsubscribe()).catch(()=>{})
    clearMemberSessionStorage();set(null)
  }
  return <main>
    <header className="row"><img src="/oraculo/icon-192.png" width="40" height="40" alt=""/><strong>ORÁCULO</strong>
    {user&&<button className="quiet" onClick={logout}><LogOut size={16}/>Sair</button>}</header>
    <Install/>
    {user?<OracleLive key={user} authHeaders={()=>buildMemberAuthHeaders(user)}/>:
      <form onSubmit={login} className="surface login">
        <div className="art"></div><h1>Entre no Oráculo</h1>
        <p>Use seu acesso do Forex Rendimento.</p>
        <label>E-mail<input name="email" type="email" autoComplete="username" required/></label>
        <label>Senha<input name="password" type="password" autoComplete="current-password" required/></label>
        <button className="primary" disabled={busy}>{busy?'Entrando…':'Entrar'}</button>
        {error&&<p role="alert">{error}</p>}
        <a href="/" target="_blank" rel="noopener">Recuperar senha na área de membros</a>
      </form>}
  </main>
}
createRoot(document.getElementById('root')!).render(<App/>)