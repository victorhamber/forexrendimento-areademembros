import { automationOf, closeOf, snapshot } from '../server/routes/oracleLive.ts'

const base = {
  balance: 1000, equity: 990, gain: 2, loss: 5, orders: 0, total: 1,
  currency: 'USD', running: true, paused: false, goals: [],
  symbols: ['ETHUSDm'],
  positions: [{ symbol: 'ETHUSDm', side: 'BUY', lots: 0.1, profit: 1.2 }],
}

const old = snapshot(base)
if (!old || old.positions[0].ticket) throw new Error('retrato antigo sem ticket deveria continuar válido')

const withTicket = snapshot({
  ...base,
  positions: [{ symbol: 'ETHUSDm', side: 'BUY', lots: 0.1, profit: 1.2, ticket: 77 }],
})
if (!withTicket || withTicket.positions[0].ticket !== 77) throw new Error('retrato com ticket deveria aceitar o bilhete')

if (snapshot({
  ...base,
  positions: [{ symbol: 'ETHUSDm', side: 'BUY', lots: 0.1, profit: 1.2, ticket: 0 }],
})) throw new Error('ticket inválido deveria recusar o retrato')

const close = closeOf({ id: 'a'.repeat(32), ticket: 77, symbol: 'ETHUSDm', side: 'BUY', lots: 0.1 })
if (!close || close.ticket !== 77) throw new Error('fechamento válido deveria passar')
if (closeOf({ id: 'a'.repeat(32), ticket: 77, symbol: 'ETHUSDm', side: 'buy', lots: 0.1 })) {
  throw new Error('lado minúsculo não é o lado do retrato')
}

const automation = automationOf({ id: 'b'.repeat(32), enabled: false })
if (!automation || automation.enabled !== false) throw new Error('automação válida deveria passar')
if (automationOf({ id: 'b'.repeat(32), enabled: 'no' })) throw new Error('enabled precisa ser booleano')

console.log('ok')
