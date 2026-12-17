import { useEffect, useRef, useState } from 'react';

export function OraculoIntelligence({ authHeaders }: { authHeaders: () => Record<string, string> }) {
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
        const res = await fetch('/api/admin/oraculo/study/count', {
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
      const res = await fetch('/api/admin/oraculo/study', { headers: authHeaders(), cache: 'no-store' });
      if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) throw new Error();
      const link = document.createElement('a');
      link.href = URL.createObjectURL(await res.blob());
      link.download = 'sombra-' + location.hostname + '.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    } catch {
      setError('Não foi possível baixar o arquivo. Confira sua sessão e tente novamente.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-content admin-content--stack">
      <section className="admin-form">
        <h2>Histórico do modo sombra</h2>
        <p>O arquivo reúne as simulações encerradas do Especialista de todos os usuários deste servidor.
          Operações reais não estão incluídas.</p>
        <p role="status">{count === null ? (error ? '' : 'Consultando histórico…') :
          count === 0 ? 'Nenhuma simulação recebida até agora.' :
          count === 1 ? '1 simulação recebida.' : count.toLocaleString('pt-BR') + ' simulações recebidas.'}</p>
        {error && <p role="alert">{error}</p>}
        <div style={{display:'flex', gap:12, flexWrap:'wrap'}}>
          <button type="button" className="btn-primary" disabled={busy || count === 0} onClick={() => void download()}>
            {busy ? 'Baixando…' : 'Baixar histórico completo (JSON)'}
          </button>
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => setRefresh(n => n + 1)}>Atualizar</button>
        </div>
      </section>
    </div>
  );
}
