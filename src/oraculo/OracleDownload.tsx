import { ArrowUpRight } from 'lucide-react'
import './download.css'

export function OracleDownload(){
  return <section className="oracle-download">
    <img src="/oraculo/icon-192.png" alt="" width="64" height="64"/>
    <div><h2>Oráculo para celular</h2>
      <p>Vincule seu computador e acompanhe as operações pelo app.</p>
    </div>
    <a href="/oraculo/" target="_blank" rel="noopener">Abrir e instalar <ArrowUpRight size={18}/></a>
  </section>
}