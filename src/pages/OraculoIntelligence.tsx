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
  const headers = useRef(authHeaders);
  headers.current = authHeaders;

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    setCount(null);
    void (async () => {
      try {
        const res = await fetch('/api/admin/oraculo/study/count?strategy='+strategy, {
          headers: headers.current(), signal: controller.signal, cache: 'no-store'
        });
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (!Number.isSafeInteger(data.count) || data.count < 0) throw new Error();
        if (!controller.signal.aborted) setCount(data.count);
      } catch {
        if (!controller.signal.aborted) setError('Não foi possível consultar o histórico. Atualize para tentar novamente.');
      }
    })();
    return () => controller.abort();
  }, [refresh]);

  async function download() {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/admin/oraculo/study?strategy='+strategy, { headers: authHeaders(), cache: 'no-store' });
      if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) throw new Error();
      const link = document.createElement('a');
      link.href = URL.createObjectURL(await res.blob());
      link.download = strategy + '-' + location.hostname + '.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    } catch {
      setError('Não foi possível baixar o arquivo. Confira sua sessão e tente novamente.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="admin-form">
        <h2>{title}</h2>
        <p>{strategy === 'especialista'
          ? 'Simulações do modo sombra e saídas confirmadas no MT5. Compare pelo grupo quando houver vínculo.'
          : 'Saídas confirmadas no MT5 e amostras da cesta, flutuante, proteção, recuperação e trailing global.'}</p>
        <p>Dados deste servidor. O JSON distingue simulações, execuções e amostras de cesta. O tipo de conta acompanha as execuções. Uma operação pode gerar várias saídas.</p>
        <p role="status">{count === null ? (error ? '' : 'Consultando histórico…') :
          count === 0 ? 'Nenhum registro recebido até agora.' :
          count === 1 ? '1 registro recebido.' : count.toLocaleString('pt-BR') + ' registros recebidos.'}</p>
        {error && <p role="alert">{error}</p>}
        <div style={{display:'flex', gap:12, flexWrap:'wrap'}}>
          <button type="button" className="btn-primary" disabled={busy || count === 0} onClick={() => void download()}>
            {busy ? 'Baixando…' : 'Baixar ' + title + ' (JSON)'}
          </button>
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => setRefresh(n => n + 1)}>Atualizar</button>
        </div>
    </section>
  );
}
