import { useEffect, useRef, useState } from 'react';

type Props = {authHeaders: () => Record<string, string>};

export function OraculoIntelligence(props: Props) {
  return <div className="admin-content admin-content--stack">
    <History {...props} strategy="especialista" title="Especialista" />
    <History {...props} strategy="trend" title="Oráculo Trend" />
  </div>;
}

function History({authHeaders,strategy,title}: Props & {strategy:string; title:string}) {
  const [count, setCount] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [days,setDays]=useState('0');
  const [fresh,setFresh]=useState(false);
  const [info,setInfo]=useState('');
  const [notice,setNotice]=useState('');
  const [batch,setBatch]=useState<{token:string;confirmed:boolean}|null>(null);
  const query=new URLSearchParams({strategy,days,fresh:fresh?'1':'0'}).toString();
  const headers = useRef(authHeaders);
  headers.current = authHeaders;

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    setCount(null);
    void (async () => {
      try {
        const res = await fetch('/api/admin/oraculo/study/count?'+query, {
          headers: headers.current(), signal: controller.signal, cache: 'no-store'
        });
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (!Number.isSafeInteger(data.count) || data.count < 0) throw new Error();
        if (!controller.signal.aborted) {
          setCount(data.count);
          setInfo('Dados da estratégia · ' + (data.bytes/1048576).toFixed(2) +
            ' MiB · Última limpeza automática · ' + (data.lastRun ? new Date(data.lastRun).toLocaleString('pt-BR') : 'aguardando'));
        }
      } catch {
        if (!controller.signal.aborted) setError('Não foi possível consultar o histórico. Atualize para tentar novamente.');
      }
    })();
    return () => controller.abort();
  }, [refresh,query]);

  async function download() {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/admin/oraculo/study?'+query, { headers: authHeaders(), cache: 'no-store' });
      if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) throw new Error();
      const token=res.headers.get('X-Study-Export');
      if (!token) throw new Error();
      const link = document.createElement('a');
      link.href = URL.createObjectURL(await res.blob());
      link.download = strategy + '-' + location.hostname + '.json';
      link.click();
      setBatch({token,confirmed:false});
      setNotice('Confira se o arquivo foi salvo antes de confirmar.');
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    } catch {
      setError('Não foi possível baixar o arquivo. Confira sua sessão e tente novamente.');
    } finally {
      setBusy(false);
    }
  }

  async function confirmBatch(remove:boolean) {
    if (!batch || (remove && !window.confirm('Excluir apenas os registros deste download? Cestas com atividade recente e sem fechamento serão preservadas.'))) return;
    setBusy(true);
    setError('');
    try {
      const res=await fetch('/api/admin/oraculo/study/confirm',{
        method:'POST',headers:{...authHeaders(),'Content-Type':'application/json'},
        body:JSON.stringify({strategy,token:batch.token,remove})
      });
      if (!res.ok) throw new Error();
      const result=await res.json();
      setBatch(remove || !result.count ? null : {...batch,confirmed:true});
      setNotice(result.count + (remove ? ' registros excluídos.' : ' registros marcados como baixados.'));
      setRefresh(n=>n+1);
    } catch {setError('Não foi possível confirmar a ação. Atualize e confira o histórico.');}
    finally {setBusy(false);}
  }

  return (
    <section className="admin-form">
        <h2>{title}</h2>
        <p>{strategy === 'especialista'
          ? 'Saídas confirmadas pelo MT5, preços de execução, custos e dados do rompimento disponíveis.'
          : 'Saídas confirmadas no MT5 e amostras da cesta, flutuante, proteção, recuperação e trailing global.'}</p>
        <p>Dados deste servidor. Sem simulações. O tipo de conta acompanha as execuções. Uma operação pode gerar várias saídas.</p>
        <p>{strategy==='trend' ? 'Amostras por 7 dias, proteção e transições por 15 dias. ' : ''}Execuções por 30 dias após o recebimento.</p>
        <p>{info}</p>
        <div style={{display:'flex',gap:16,flexWrap:'wrap',alignItems:'center'}}>
          <label>Recebimento <select disabled={busy} value={days} onChange={e=>setDays(e.target.value)}>
            <option value="0">Todo o histórico disponível</option>
            {[7,15,30].map(n=><option key={n} value={n}>Últimos {n} dias</option>)}
          </select></label>
          <label><input type="checkbox" disabled={busy} checked={fresh} onChange={e=>setFresh(e.target.checked)} /> Somente novos</label>
        </div>
        <p role="status">{count === null ? (error ? '' : 'Consultando histórico…') :
          count === 0 ? 'Nenhum registro recebido até agora.' :
          count === 1 ? '1 registro recebido.' : count.toLocaleString('pt-BR') + ' registros recebidos.'}</p>
        {error && <p role="alert">{error}</p>}
        <div style={{display:'flex', gap:12, flexWrap:'wrap'}}>
          <button type="button" className="btn-primary" disabled={busy || !count} onClick={() => void download()}>
            {busy ? 'Baixando…' : 'Baixar ' + title + ' (JSON)'}
          </button>
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => setRefresh(n => n + 1)}>Atualizar</button>
          {batch && <button type="button" disabled={busy} className="btn-secondary"
            onClick={()=>void confirmBatch(batch.confirmed)}>
            {batch.confirmed ? 'Excluir lote baixado' : 'Confirmar que salvei o arquivo'}
          </button>}
        </div>
        {notice && <p role="status">{notice}</p>}
    </section>
  );
}
