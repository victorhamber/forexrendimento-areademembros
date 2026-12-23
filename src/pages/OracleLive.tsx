import './OracleLive.css'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { memberFetch } from '../lib/memberSession'

type Live={linked:boolean,pending:boolean,age:number|null,data:null|{
  balance:number,equity:number,currency:string,total:number,orders:number,running:boolean,paused:boolean,
  goals:string[],gain:number,loss:number,positions:{symbol:string,side:string,lots:number,profit:number}[]
}}
const url='/api/me/oraculo/live'
export function OracleLive({authHeaders}:{authHeaders:()=>Record<string,string>}){
  const [live,set]=useState<Live|null>(null)
  const [code,show]=useState('')
  const [error,warn]=useState('')
  const [alerts,notify]=useState(false)
  const [problem,report]=useState('Consultando vínculo…')
  const [busy,lock]=useState(false)
  const panel=useRef<HTMLElement>(null)
  useLayoutEffect(()=>{
    panel.current?.closest('.app-main')?.scrollTo({top:0,behavior:'instant'})
  },[])
  const auth=useRef(authHeaders)
  auth.current=authHeaders
  const revision=useRef(0)
  async function refresh(){
    const id=++revision.current
    try{
      const r=await memberFetch(url,{headers:auth.current(),cache:'no-store'})
      if(!r.ok)throw Error(String(r.status))
      const value:Live=await r.json()
      if(id!==revision.current)return
      if(value.linked)show('')
      set(value)
    }catch(e){
      if(id!==revision.current)return
      set(null)
      report(e instanceof Error && e.message==='503'
        ? 'Vínculo indisponível no servidor. Avise o suporte sobre o erro 503.'
        : 'Não foi possível consultar o vínculo. Toque em Atualizar para tentar de novo.')
    }
  }
  useEffect(()=>{
    void refresh()
    const timer=setInterval(refresh,10000)
    return ()=>{clearInterval(timer);revision.current++}
  },[])
  useEffect(()=>{
    if(!code)return
    const t=setTimeout(()=>{show('');warn('O código expirou. Gere outro para continuar.')},300000)
    return ()=>clearTimeout(t)
  },[code])
  const d=live?.data
  const fresh=live?.age!=null&&live.age<=30000
  const status=d?.paused?'Pausa confirmada':d?.running?'Automação ligada':'Automação desligada'
  const summary=fresh&&d?[status,d.total+' posições',d.goals.join(', ')].join(' · '):''
  const prev=useRef('')
  useEffect(()=>{
    if(alerts&&summary&&prev.current&&prev.current!==summary){
      try{new Notification('Oráculo',{body:summary})}catch{notify(false)}
    }
    prev.current=summary
  },[summary,alerts])
  async function action(path:string){
    if(busy)return
    lock(true)
    warn('')
    try{
      const r=await memberFetch(url+path,{method:path?'POST':'DELETE',headers:auth.current()})
      if(!r.ok)throw Error(String(r.status))
      show((await r.json()).code||'')
      await refresh()
    }catch{warn('Pedido sem confirmação. Atualize e confira o vínculo.')}finally{lock(false)}
  }
  return <section ref={panel} className="oracle-live" aria-label="Oráculo ao vivo">
    <h2>Oráculo ao vivo</h2>
    {!live?<p>{problem}</p>:!live.linked?<p>No computador, abra <strong>Inteligência → Celular</strong> no Oráculo e cole o código gerado aqui. Você poderá acompanhar saldo, patrimônio, metas e posições. Mantenha o código em segredo.</p>
      :!d?<p>Aguardando o computador…</p>:<>
      <strong>{fresh?status:'Dados desatualizados'} · {d.currency}</strong>
      <p>Saldo {d.balance.toFixed(2)} · Patrimônio {d.equity.toFixed(2)}</p>
      <p>Ganho {d.gain}% · Perda {d.loss}% · {d.goals.join(', ')||'Nenhuma meta informada como atingida'}</p>
      <p>{d.total} posições · {d.orders} pendentes</p>
      {d.positions.map((p,i)=><div key={i} style={{paddingBlock:8,borderTop:'1px solid #77889955'}}>{p.symbol} · {p.side} · {p.lots} lote · {p.profit.toFixed(2)}</div>)}
      {d.total>100&&<p>Exibindo as primeiras 100 posições.</p>}
      <p>{live.pending?'Pausa solicitada. Aguarde a confirmação no computador.':'A pausa bloqueia novas entradas automáticas e solicita cancelar pendentes geridas. Confira as pendentes no MT5. Retome pelo computador.'}</p>
    </>}
    {code&&<p>Código de uso único por 5 minutos<br/><code style={{wordBreak:'break-all'}}>{code}</code></p>}
    <div className="oracle-actions">
      {!live?.linked&&<button type="button" className="primary" disabled={!live||busy} onClick={()=>action('/pair')}>{code?'Gerar novo código':'Gerar código'}</button>}
      {code&&<button type="button" onClick={async()=>{
        try{await navigator.clipboard.writeText(code);warn('Código copiado.')}
        catch{warn('Selecione o código acima e copie manualmente.')}
      }}>Copiar código</button>}
      {d&&fresh&&!live?.pending&&!d.paused&&<button onClick={()=>action('/pause')}>Pausar entradas</button>}
      {d&&'Notification' in window&&<button onClick={async()=>notify(!alerts&&await Notification.requestPermission()==='granted')}>{alerts?'Silenciar':'Ativar alertas nesta tela'}</button>}
      {(live?.linked||code)&&<button disabled={live?.pending} onClick={()=>action('')}>Desvincular</button>}
      <button onClick={refresh}>Atualizar</button>
    </div>
    {error&&<p role="alert">{error}</p>}
  </section>
}