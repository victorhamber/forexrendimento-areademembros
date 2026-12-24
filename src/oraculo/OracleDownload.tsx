import { ArrowUpRight } from 'lucide-react'
import './download.css'

export function OracleDownload(){
  return <section className="oracle-download">
    <img src="/oraculo/icon-192.png" alt="" width="64" height="64"/>
    <div><h2>Oráculo · App de acompanhamento</h2>
      <p>Acompanhe operações, metas e alertas pelo celular. O robô é instalado e executado no computador.</p>
    </div>
    <a href="/instalar-oraculo" target="_blank" rel="noopener">Instalar app de acompanhamento <ArrowUpRight size={18}/></a>
  </section>
}