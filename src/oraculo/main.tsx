import {createRoot} from 'react-dom/client'
import {useState,useEffect, type FormEvent} from 'react'
import {Download,LogOut,Share,Smartphone} from 'lucide-react'
import {OracleLive} from '../pages/OracleLive'
import {buildMemberAuthHeaders,clearMemberSessionStorage,registerMemberSessionHandler,isMemberTokenExpired,MEMBER_TOKEN_KEY,MEMBER_EMAIL_KEY,MEMBER_USER_ID_KEY} from '../lib/memberSession'

declare global {
  interface Window {oraclePrompt?:Event & {prompt:()=>Promise<void>}}
}

function Install({enter}:{enter:()=>void}){
  const [installed,done]=useState(false)
  const [ready,enable]=useState(!!window.oraclePrompt)
  const [help,guide]=useState(false)
  useEffect(()=>{
    const available=()=>enable(true),installed=()=>done(true)
    window.addEventListener('oracle-install-ready',available)
    window.addEventListener('appinstalled',installed)
    return ()=>{window.removeEventListener('oracle-install-ready',available); window.removeEventListener('appinstalled',installed)}
  },[])
  const apple=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)
  async function install(){
    const offer=window.oraclePrompt
    if(!offer){guide(true);return}
    delete window.oraclePrompt
    enable(false)
    try{await offer.prompt()}catch{guide(true)}
  }
  return <main className="get-app">
    <section className="surface">
      <div className="art" />
      <img src="/oraculo/icon-192.png" alt="" width="76" height="76"/>
      <h1>Oráculo</h1><strong>App de acompanhamento</strong>
      <p>Veja suas operações e receba alertas no celular. Para operar, mantenha o robô aberto no computador com o MT5 conectado.</p>
      {installed?<p role="status">Instalação concluída. Abra o ícone Oráculo na tela inicial.</p>:<>
        {!apple&&<button className="primary" onClick={install}><Download size={19}/>{ready?'Instalar app de acompanhamento':'Como instalar o app'}</button>}
        {apple?<p><Share size={16}/> No Safari, toque em <b>Compartilhar</b> e depois em <b>Adicionar à Tela de Início</b>. Mantenha a abertura como app ativada.</p>:
        (help||!ready)&&<p>Abra este endereço no Chrome ou Edge. No menu, escolha <b>Instalar aplicativo</b> ou <b>Adicionar à tela inicial</b> e confirme a instalação.</p>}
      </>}
      <button className="quiet" onClick={enter}>Acessar painel pelo navegador</button>
      <p className="next"><Smartphone size={18}/> Depois, abra pelo ícone Oráculo e entre com seu acesso da área de membros.</p>
    </section>
  </main>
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
    if(!confirm('Sair do aplicativo Oráculo?'))return
    if('serviceWorker' in navigator&&'PushManager' in window)void navigator.serviceWorker.getRegistration('/oraculo/').then(r=>r?.scope===location.origin+'/oraculo/'?r.pushManager.getSubscription():null).then(s=>s?.unsubscribe()).catch(()=>{})
    clearMemberSessionStorage();set(null)
  }
  return <main>
    <header className="row"><img src="/oraculo/icon-192.png" width="40" height="40" alt=""/><strong>ORÁCULO</strong>
    {user&&<button className="quiet" onClick={logout}><LogOut size={16}/>Sair</button>}</header>
    {user?<OracleLive key={user} authHeaders={()=>buildMemberAuthHeaders(user)}/>:
      <form onSubmit={login} className="surface login">
        <div className="art"></div><h1>Entre no Oráculo</h1>
        <p>Use seu acesso do Forex Rendimento.</p>
        <label>E-mail<input name="email" type="email" autoComplete="username" required/></label>
        <label>Senha<input name="password" type="password" autoComplete="current-password" required/></label>
        <button className="primary" disabled={busy}>{busy?'Entrando…':'Entrar'}</button>
        {error&&<p role="alert">{error}</p>}
        <a href="https://forexrendimento.com/" target="_blank" rel="noopener">Recuperar senha na área de membros</a>
      </form>}
  </main>
}
const standalone=matchMedia('(display-mode: standalone)').matches||!!(navigator as Navigator&{standalone?:boolean}).standalone
function Launch(){
  const [open,enter]=useState(standalone&&!new URLSearchParams(location.search).has('install'))
  if(open)return <App/>
  return <Install enter={()=>enter(true)}/>
}
createRoot(document.getElementById('root')!).render(<Launch/>)