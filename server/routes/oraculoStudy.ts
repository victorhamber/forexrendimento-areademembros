import type express from 'express';
import type { PrismaClient } from '@prisma/client';
import { notificationProvider as provider } from '../lib/oraculoFeed.js';
import { checkRateLimit } from '../lib/rateLimitMem.js';
import { studyAccess } from '../forex/oraculoLicenseEvents.js';

function operationalRow(v: Record<string,unknown>) {
  const {strategy,mode,environment,group,event,symbol,at} = v;
  const hex = (x: unknown) => typeof x === 'string' && /^[a-f0-9]{32}$/.test(x);
  const num = (x: unknown) => typeof x === 'number' && Number.isFinite(x);
  if ((strategy !== 'trend' && strategy !== 'especialista') ||
      (environment !== 'demo' && environment !== 'real' && environment !== 'other') ||
      !hex(group) || !hex(event) || typeof symbol !== 'string' || !/^[A-Za-z0-9._#+-]{1,32}$/.test(symbol) ||
      typeof at !== 'number' || !Number.isSafeInteger(at) || at < 1 || at > 4102444800) return null;
  const payload: Record<string,string|number|boolean|null> = {strategy,environment,group:String(group),symbol,at};
  if (mode === 'execution') {
    if (!['buy','sell'].includes(String(v.side)) || typeof v.side !== 'string' ||
        typeof v.currency !== 'string' || !/^[A-Za-z0-9]{1,10}$/.test(v.currency) ||
        !['partial','basket_closed','exit'].includes(String(v.kind)) || typeof v.kind !== 'string' ||
        typeof v.costKnown !== 'boolean' || typeof v.linked !== 'boolean' ||
        !num(v.exitPrice) || !num(v.volume) || !num(v.net) || !num(v.reason)) return null;
    if(strategy === 'trend' && (v.globalScope === 'symbol' || v.globalScope === 'portfolio'))
      payload.globalScope=v.globalScope;
    Object.assign(payload,{mode,side:v.side,currency:v.currency,kind:v.kind,costKnown:v.costKnown,linked:v.linked});
  } else if (mode === 'basket' && strategy === 'trend') {
    if (typeof v.state !== 'string' || !['vazio','equilibrado','preso','risco','quase_alvo'].includes(v.state)
        || !num(v.floating) || typeof v.currency !== 'string' || !/^[A-Za-z0-9]{1,10}$/.test(v.currency)) return null;
    Object.assign(payload,{mode,state:v.state,currency:v.currency});
    for(const k of ['protected','armed','closing','portfolioArmed','portfolioClosing','bleeding']) {
      const b=v[k]; if(typeof b !== 'boolean') return null;
      payload[k]=b;
    }
  } else return null;
  const keys = mode === 'execution' ?
    ['opened','entryPrice','exitPrice','volume','net','reason','swap','fees','profit','atr','sl','tp','trail','spread','bid','ask','globalPeak','globalFloor','closeScore','strength','distance','priceR','breakoutATR','relativeTicks','breakoutLevel','confirmationMinutes'] :
    ['floating','worst','best','buys','sells','buyLots','sellLots','peak','floor','portfolioPeak','portfolioFloor','atr14','closeScore','bid','ask','stuckSeconds','recovery'];
  for(const k of keys) {
    const n=v[k];
    if(n != null && !num(n)) return null;
    payload[k]=typeof n === 'number' ? n : null;
  }
  if(mode === 'execution' && payload.atr != null)
    payload.indicator = strategy === 'especialista' ? 'ATR14 (M15 ou barras locais)' : 'ATR da política LM ou ATR14 da cesta';
  if(mode === 'basket') payload.indicator = 'ATR14 e probabilidade de fechamento da cesta';
  return {id:[provider,strategy,event].join(':'),provider,payload};
}

export function studyRow(value: unknown) {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string,unknown>;
  return operationalRow(v);
}

function selection(strategy: unknown) {
  if (strategy !== 'trend' && strategy !== 'especialista') return null;
  const modes = strategy === 'trend' ? ['execution','basket'] : ['execution'];
  return {provider,payload:{path:['strategy'],equals:strategy},
    OR:modes.map(mode => ({payload:{path:['mode'],equals:mode}}))};
}

export function registerStudy(app: express.Application, prisma: PrismaClient, admin: express.RequestHandler) {
  app.post('/api/oraculo/v1/study', async (req,res) => {
    try {
      if (!checkRateLimit('study_'+req.ip, 120, 60000)) return res.sendStatus(429);
      const rows: unknown = req.body?.rows;
      if (req.body?.provider !== provider || !Array.isArray(rows) || !rows.length || rows.length > 50)
        return res.sendStatus(400);
      // A versão 0.5.114 reenvia a fila até receber 204. Descartar simulações sem gravar.
      const data = rows.filter(row => !(row && typeof row === 'object' &&
        !('mode' in row) && 'variant' in row && 'r' in row)).map(studyRow);
      if (data.some(row => !row)) return res.sendStatus(400);
      if (!await studyAccess(prisma, req.get('authorization') ?? '')) return res.sendStatus(403);
      if (!data.length) return res.sendStatus(204);
      await prisma.oraculoStudy.createMany({data: data.map(row => row!), skipDuplicates:true});
      return res.sendStatus(204);
    } catch { return res.sendStatus(503); }
  });
  app.get('/api/admin/oraculo/study/count', admin, async (req,res) => {
    const filter=selection(req.query.strategy);
    if (!filter) return res.sendStatus(400);
    res.set('Cache-Control', 'no-store');
    try {
      const count = await prisma.oraculoStudy.count({where:filter});
      res.json({count});
    } catch { res.sendStatus(503); }
  });
  app.get('/api/admin/oraculo/study', admin, async (req,res) => {
    const filter=selection(req.query.strategy);
    if (!filter) return res.sendStatus(400);
    try {
      res.set('Cache-Control','no-store').attachment(String(req.query.strategy)+'-'+provider+'.json').type('json');
      let cursor = '';
      res.write('[');
      while (!res.destroyed) {
        const batch = await prisma.oraculoStudy.findMany({where:{...filter,id:{gt:cursor}},
          orderBy:{id:'asc'}, take:500, select:{id:true,payload:true}});
        if (!batch.length) break;
        const part = (cursor ? ',' : '') + batch.map(row => JSON.stringify(row.payload)).join(',');
        cursor = batch[batch.length-1]!.id;
        if (!res.write(part)) await new Promise<void>(resolve => {
          const done = () => { res.off('drain',done); res.off('close',done); resolve(); };
          res.once('drain',done); res.once('close',done);
        });
      }
      res.end(']');
    } catch { res.destroy(); }
  });
}
