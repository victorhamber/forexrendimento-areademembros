import { ArrowUpRight } from 'lucide-react'
import './download.css'

export function OracleDownload(){
  return <section className="oracle-download">
    <img src="/oraculo/icon-192.png" alt="" width="64" height="64"/>
    <div><h2>Oráculo para Android</h2>
      <p>Baixe o aplicativo no celular Android para acompanhar as operações e receber os alertas. A versão para iPhone chega em breve. O robô continua no computador, com o MT5 conectado.</p>
    </div>
    <a href="https://go.trajettu.com/apk-oraculo" target="_blank" rel="noopener">Baixar aplicativo Android <ArrowUpRight size={18}/></a>
  </section>
}