import {Eye,EyeOff,RefreshCw,ArrowUpRight,ArrowDownRight,Unlink,Layers,Target,Bell,Copy,Pause} from 'lucide-react'
import './OracleLive.css'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { memberFetch } from '../lib/memberSession'

import { phoneSubscription } from '../lib/oraclePush'

type Live={publicKey:string,alerts:boolean,failed:boolean,linked:boolean,pending:boolean,age:number|null,accounts?:{account:string}[],data:null|{
  closed?:{day:number,week:number,month:number}|null,
  balance:number,equity:number,currency:string,total:number,orders:number,running:boolean,paused:boolean,
  goals:string[],gain:number,loss:number,positions:{symbol:string,side:string,lots:number,profit:number}[]
}}
const url='/api/me/oraculo/live'
export function OracleLive({authHeaders}:{authHeaders:()=>Record<string,string>}){
  const [live,set]=useState<Live|null>(null)
  const [code,show]=useState('')
  const [error,warn]=useState('')
  const [problem,report]=useState('Consultando vínculo…')
  const [busy,lock]=useState(false)
  const panel=useRef<HTMLElement>(null)
  useLayoutEffect(()=>{
    panel.current?.closest('.app-main')?.scrollTo({top:0,behavior:'instant'})
  },[])
  const auth=useRef(authHeaders)
  auth.current=authHeaders
  const current=useRef<AbortController|null>(null)
  const known=useRef(0)
  const [checking,check]=useState(false)
  const [last,stamp]=useState('')
  const [received,source]=useState('')
  async function refresh(mode:'auto'|'manual'|'after'='auto'){
    if(mode==='auto'&&current.current)return
    const controller=new AbortController()
    current.current?.abort()
    current.current=controller
    if(mode==='manual'){
      check(true)
      warn('')
    }
    const timeout=setTimeout(()=>controller.abort(),8000)
    try{
      const r=await memberFetch(url+'?t='+Date.now(),{
        headers:auth.current(),cache:'no-store',signal:controller.signal
      })
      if(!r.ok)throw Error(String(r.status))
      if(!r.headers.get('content-type')?.includes('application/json'))throw Error('portal')
      const value:Live=await r.json()
      if(controller!==current.current)return
      if(typeof value?.linked!=='boolean')throw Error()
      report('')
      const accounts=Array.isArray(value.accounts)?value.accounts.length:value.linked?1:0
      if(value.linked&&(known.current===0||accounts>known.current))show('')
      known.current=value.linked?accounts:0
      const now=Date.now()
      const time=(ms:number)=>new Date(ms).toLocaleTimeString('pt-BR',{hour12:false})
      stamp(time(now))
      source(value.age==null?'':time(now-value.age))
      if(mode!=='manual')warn(previous=>previous.startsWith('Consulta concluída')||previous.startsWith('Vínculo confirmado')?'':previous)
      if(mode==='manual')warn(value.linked
        ? value.data?'Consulta concluída.':'Vínculo confirmado. Aguardando dados do computador.'
        :'Consulta concluída. Nenhum computador vinculado.')
      set(value)
    }catch(e){
      if(controller!==current.current)return
      set(previous=>previous?.data?{...previous,age:null}:null)
      warn('')
      report(e instanceof Error && e.message==='portal'
        ? 'Este servidor ainda está entregando a área de membros no lugar dos dados do Oráculo. Avise o suporte.'
        : e instanceof Error && e.message==='503'
        ? 'Vínculo indisponível no servidor. Avise o suporte sobre o erro 503.'
        : 'Não foi possível consultar o vínculo. Toque em Atualizar para tentar de novo.')
    }finally{
      clearTimeout(timeout)
      if(controller===current.current){
        current.current=null
        check(false)
      }
    }
  }
  useEffect(()=>{
    const resume=()=>{if(!document.hidden)void refresh()}
    void refresh()
    const timer=setInterval(resume,code||(live?.linked&&!live.data)?3000:10000)
    window.addEventListener('online',resume)
    document.addEventListener('visibilitychange',resume)
    window.addEventListener('pageshow',resume)
    return ()=>{
      clearInterval(timer)
      window.removeEventListener('online',resume)
      document.removeEventListener('visibilitychange',resume)
      window.removeEventListener('pageshow',resume)
      current.current?.abort()
      current.current=null
    }
  },[code,live?.linked,!!live?.data])
  useEffect(()=>{
    if(!code)return
    const t=setTimeout(()=>{show('');warn('O código expirou. Gere outro para continuar.')},300000)
    return ()=>clearTimeout(t)
  },[code])
  const d=live?.data
  const fresh=live?.age!=null&&live.age<=30000
  const status=d?.paused?'Pausa confirmada':d?.running?'Automação ligada':'Automação desligada'
  async function action(path:string){
    if(busy)return
    lock(true)
    warn('')
    try{
      let body:string|undefined
      if(path==='/pair'){
        if(live?.linked)body='{}'
        else try{body=JSON.stringify({subscription:await phoneSubscription(live?.publicKey||'')})}
        catch(e){warn(e instanceof Error?e.message:'Confira as permissões do navegador.');return}
      }
      const r=await memberFetch(url+path,{method:path?'POST':'DELETE',headers:{...auth.current(),'Content-Type':'application/json'},body})
      if(r.status===429){warn('Limite de tentativas. Aguarde cinco minutos.');return}
      if(r.status===409&&path==='/pair'){warn('Não foi possível gerar o código agora. Tente de novo em instantes.');return}
      if(!r.ok)throw Error(String(r.status))
      if(!path){set(null);record([]);report('Vínculo encerrado.')}
      show((await r.json()).code||'')
      await refresh('after')
    }catch{warn('Pedido sem confirmação. Atualize e confira o vínculo.')}finally{lock(false)}
  }
  const [testing,testBusy]=useState(false)
  const [feedback,inform]=useState('')
  async function testAlert(){
    if(testing)return
    testBusy(true)
    inform('Enviando teste…')
    try{
      if(!('Notification' in window)||Notification.permission!=='granted'||!('serviceWorker' in navigator)){
        inform('Permita notificações para o Oráculo nas configurações deste aparelho.')
        return
      }
      const reg=await navigator.serviceWorker.getRegistration('/oraculo/')
      const sub=reg?.scope===location.origin+'/oraculo/'?await reg.pushManager.getSubscription():null
      if(!sub){inform('Abra o app instalado no aparelho vinculado e confira as permissões.');return}
      const res=await memberFetch(url+'/test-alert',{method:'POST',headers:{...auth.current(),'Content-Type':'application/json'},
        body:JSON.stringify({endpoint:sub.endpoint})})
      if(res.status===409){inform('Este aparelho não corresponde ao vínculo atual. Confira o pareamento.');return}
      if(res.status===429){inform('Aguarde um minuto antes de repetir o teste.');return}
      if(!res.ok||!(await res.json()).ok)throw Error()
      inform('Teste enviado. Se o aviso chegou sem som, confira o volume de notificações e o modo Não Perturbe.')
    }catch{inform('Não foi possível confirmar o envio. Confira a conexão e tente novamente.')}
    finally{testBusy(false)}
  }
  const [hidden,hide]=useState(false)
  const [tab,select]=useState<'positions'|'goals'>('positions')
  const [points,record]=useState<number[]>([])
  useEffect(()=>{
    if(!live)return
    if(!live.linked){record([]);return}
    if(live.data&&live.age!=null&&live.age<=30000){
      const equity=live.data.equity
      record(prev=>[...prev.slice(-59),equity])
    }
  },[live])
  const money=(v:number)=>hidden?'••••':v.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})
  const signed=(v:number)=>hidden?'••••':(v>0?'+':'')+money(v)
  const low=Math.min(...points), high=Math.max(...points)
  const path=points.map((v,i)=>[i*300/Math.max(1,points.length-1),high===low?35:65-(v-low)*60/(high-low)].join(',')).join(' ')
  const floating=d?.positions.reduce((s,p)=>s+p.profit,0)??0
  const [period,choosePeriod]=useState<'day'|'week'|'month'>('day')
  const net=d?.closed?.[period]
  const closedMoney=(v:number)=>v===0&&!hidden?"+0,00":signed(v)
  const periods=[['day','Hoje'],['week','7 dias'],['month','30 dias']] as const
  const refreshButton=<button className="quiet" disabled={checking||busy} onClick={()=>void refresh('manual')}><RefreshCw size={16}/>{checking?'Atualizando…':'Atualizar'}</button>
  return <section ref={panel} className="oracle-live" aria-label="Oráculo ao vivo">
    {!live?<div className="surface"><p>{problem}</p>{refreshButton}</div>:!live.linked?
      <div className="surface pairing">
        <div className="art"></div>
        <small>PRIMEIRO ACESSO</small>
        <h1>Vincule seu computador</h1>
        <p>No Oráculo do computador, abra <b>Inteligência → Celular</b> e digite os seis números.</p>
        {code&&<div className="pin"><code>{code}</code><small>Uso único · válido por 5 minutos</small>
        <button className="quiet" onClick={async()=>{
          try{await navigator.clipboard.writeText(code);warn('Código copiado.')}
          catch{warn('Selecione o código e copie manualmente.')}
        }}><Copy size={16}/>Copiar código</button></div>}
        <button className="primary" disabled={busy} onClick={()=>action('/pair')}><Bell size={18}/>{busy?'Aguarde…':code?'Gerar novo código':'Permitir notificações e gerar código'}</button>
        <p className="hint">Fechamentos, oportunidades do indicador e marketing. Resultados podem aparecer na tela bloqueada.</p>
        {refreshButton}
      </div>:!d?<div className="surface"><h2>Computador vinculado</h2>
        <p>{live.age==null?'O servidor ainda não recebeu uma leitura nesta sessão.':'Computador sem atualização desde '+received+'.'}</p>
        <p>Confira se o MT5 está conectado e se o Oráculo mostra “Sincronizado” em Inteligência → Celular. A reconexão é automática.</p>
        <p className="times">Última consulta às {last}</p>{refreshButton}</div>:<>
      <div className="row status">
        <span className={fresh&&d.running&&!d.paused?'good':'wait'}><i/>{fresh?status:'Dados desatualizados'}</span>{refreshButton}
      </div>
      <section className="surface hero">
        <div className="row"><small>PATRIMÔNIO · {d.currency}</small>
          <button className="quiet" aria-label={hidden?'Mostrar valores':'Ocultar valores'} onClick={()=>hide(!hidden)}>{hidden?<EyeOff size={20}/>:<Eye size={20}/>}</button>
        </div>
        <h1>{money(d.equity)}</h1>
        <div className="chart">
          {points.length>1&&!hidden?<svg viewBox="0 0 300 74" role="img" aria-label="Patrimônio nas últimas leituras desta sessão" preserveAspectRatio="none">
            <defs><linearGradient id="fill" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#4bd8ff" stopOpacity=".32"/><stop offset="1" stopColor="#4bd8ff" stopOpacity="0"/></linearGradient></defs>
            <polygon points={'0,74 '+path+' 300,74'} fill="url(#fill)"/>
            <polyline points={path} fill="none" stroke="#65e2ff" strokeWidth="2.5" vectorEffect="non-scaling-stroke"/>
          </svg>:<span>{hidden?'Valores ocultos':'Aguardando a próxima leitura do patrimônio'}</span>}
        </div>
        <small className="caption">Nesta sessão · {points.length} de até 60 leituras</small>
        <div className="stats">
          <div>Saldo<b>{money(d.balance)}</b></div>
          <div>Flutuante{d.total>100?' (100 posições)':''}<b className={hidden?'':floating<0?'negative':'good'}>{signed(floating)}</b></div>
        </div>
      </section>
      <div className="times">{received&&<span>Dados às {received}</span>}{last&&<span>Consulta às {last}</span>}</div>
      <section className="surface closed-results" aria-label="Resultados fechados">
        <h2>Fechados · dia da corretora</h2>
        <div className="tabs" role="group" aria-label="Período dos fechamentos">
          {periods.map(([key,label])=><button key={key} aria-pressed={period===key}
            onClick={()=>choosePeriod(key)}>{label}</button>)}
        </div>
        <div aria-live="polite">
          {net==null?<p>Aguardando histórico do Oráculo 0.5.130 ou superior.</p>:<>
            <strong className={hidden||net===0?'':net>0?'good':'negative'}>{closedMoney(net)} {d.currency}</strong>
            {d.balance>0&&<p>{closedMoney(net/d.balance*100)}% da banca</p>}
          </>}
        </div>
        <small>Todos os ativos · resultado líquido do Oráculo</small>
      </section>
      <div className="tabs">
        <button aria-pressed={tab==='positions'} onClick={()=>select('positions')}><Layers size={16}/>Posições · {d.total}</button>
        <button aria-pressed={tab==='goals'} onClick={()=>select('goals')}><Target size={16}/>Metas</button>
      </div>
      <section className="surface detail">
       {tab==='positions'?<>
        <div className="row"><h2>Em negociação</h2><span>{d.orders} pendente{d.orders===1?'':'s'}</span></div>
        {!d.total&&<p>Nenhuma posição aberta.</p>}
        {d.positions.map((p,i)=><div className="row trade" key={i}>
          <span className={p.side==='BUY'?'buy':'sell'}>{p.side==='BUY'?<ArrowUpRight/>:<ArrowDownRight/>}</span>
          <div><b>{p.symbol}</b><p>{p.side==='BUY'?'Compra':'Venda'} · {hidden?'••':p.lots} lote</p></div>
          <strong className={hidden?'':p.profit<0?'negative':'good'}>{signed(p.profit)}</strong>
        </div>)}
        {d.total>100&&<p>Exibindo as primeiras 100 posições.</p>}
       </>:<>
         <h2>Limites do dia</h2>
         <div className="stats"><div>Ganho<b>{d.gain}%</b></div><div>Perda<b>{d.loss}%</b></div></div>
         <p>{d.goals.join(', ')||'Nenhuma meta informada como atingida.'}</p>
       </>}
      </section>
      {live.pending?<p role="status">Pausa solicitada. Aguarde a confirmação do computador.</p>:d.paused?<p>Para retomar, use o computador.</p>:
        <button className="pause" disabled={busy||!fresh} onClick={()=>{if(confirm('Pausar novas entradas automáticas e solicitar a retirada das pendentes geridas? As saídas continuam e a retomada é pelo computador.'))void action('/pause')}}><Pause size={17}/>Pausar novas entradas</button>}
    </>}
    {live?.linked&&<section className="surface pairing">
      <h2>Outro computador</h2>
      <p>Gere um código para vincular outro Oráculo neste e-mail. Os computadores já vinculados continuam conectados.</p>
      <p>No Oráculo do computador, abra <b>Inteligência → Celular</b> e digite os seis números.</p>
      {code&&<div className="pin"><code>{code}</code><small>Uso único · válido por 5 minutos</small>
      <button className="quiet" onClick={async()=>{
        try{await navigator.clipboard.writeText(code);warn('Código copiado.')}
        catch{warn('Selecione o código e copie manualmente.')}
      }}><Copy size={16}/>Copiar código</button></div>}
      <button className="primary" disabled={busy} onClick={()=>action('/pair')}>{busy?'Aguarde…':code?'Gerar novo código':'Gerar código'}</button>
    </section>}
    {live?.linked&&<section className="surface detail">
      <h2>Notificações</h2>
      <p>O som segue os ajustes do celular.</p>
      <button className="quiet" disabled={testing||busy||!live.alerts} onClick={testAlert}><Bell size={16}/>Testar notificação</button>
      {!live.alerts&&<p>Ative as notificações e refaça o vínculo neste aparelho.</p>}
      {feedback&&<p role="status">{feedback}</p>}
    </section>}
    {live&&problem&&<p role="alert">{problem}</p>}
    {live?.failed&&<p role="alert">Falha na entrega dos alertas. Confira as permissões e refaça o vínculo.</p>}
    {error&&<p role="status">{error}</p>}
    {(live?.linked||code)&&<button className="quiet disconnect" disabled={busy||live?.pending} onClick={()=>{if(confirm(live?.linked?'Encerrar todos os vínculos deste e-mail? A automação nos computadores continua como está.':'Cancelar este código?'))void action('')}}><Unlink size={15}/>{live?.linked?'Desvincular computadores':code?'Cancelar código':'Desvincular computador'}</button>}
  </section>
}