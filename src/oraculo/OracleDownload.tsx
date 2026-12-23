import { ArrowUpRight } from 'lucide-react'
import './download.css'

export function OracleDownload(){
  return <section className="oracle-download">
    <img src="/oraculo/icon-192.png" alt="" width="64" height="64"/>
    <div><h2>Oráculo para celular</h2>
      <p>Instale o aplicativo com ícone próprio. Abra pelo ícone Oráculo para vincular o computador.</p>
    </div>
    <a href="/instalar-oraculo" target="_blank" rel="noopener">Baixar Oráculo <ArrowUpRight size={18}/></a>
  </section>
}