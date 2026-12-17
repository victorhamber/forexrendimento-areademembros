import type express from 'express';
import type { PrismaClient } from '@prisma/client';
import { notificationProvider as provider } from '../lib/oraculoFeed.js';
import { checkRateLimit } from '../lib/rateLimitMem.js';
import { studyAccess } from '../forex/oraculoLicenseEvents.js';

export function studyRow(value: unknown) {
  if (!value || typeof value !== 'object') return null;
  const { group, variant, symbol, side, opened, closed, r, exit } = value as Record<string, unknown>;
  if (typeof group !== 'string' || !/^[a-f0-9]{32}$/.test(group) ||
      typeof variant !== 'string' || !['referência','qualidade','stop largo','sem trailing'].includes(variant) ||
      typeof symbol !== 'string' || !/^[A-Za-z0-9._#+-]{1,32}$/.test(symbol) ||
      (side !== 'buy' && side !== 'sell') || (exit !== 'stop' && exit !== 'trailing' && exit !== 'take') ||
      typeof opened !== 'number' || typeof closed !== 'number' || !Number.isSafeInteger(opened) ||
      !Number.isSafeInteger(closed) || opened < 1 || closed < opened || closed > 4102444800 ||
      typeof r !== 'number' || !Number.isFinite(r)) return null;
  return { id: [provider,group,variant].join(':'), provider,
    payload: { strategy: 'especialista', mode: 'shadow', group, variant, symbol, side, opened, closed, r, exit } };
}

export function registerStudy(app: express.Application, prisma: PrismaClient, admin: express.RequestHandler) {
  app.post('/api/oraculo/v1/study', async (req,res) => {
    try {
      if (!checkRateLimit('study_'+req.ip, 120, 60000)) return res.sendStatus(429);
      const rows: unknown = req.body?.rows;
      if (req.body?.provider !== provider || !Array.isArray(rows) || !rows.length || rows.length > 50)
        return res.sendStatus(400);
      const data = rows.map(studyRow);
      if (data.some(row => !row)) return res.sendStatus(400);
      if (!await studyAccess(prisma, req.get('authorization') ?? '')) return res.sendStatus(403);
      await prisma.oraculoStudy.createMany({data: data.map(row => row!), skipDuplicates:true});
      return res.sendStatus(204);
    } catch { return res.sendStatus(503); }
  });
  app.get('/api/admin/oraculo/study/count', admin, async (_req,res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const count = await prisma.oraculoStudy.count({where:{provider}});
      res.json({count});
    } catch { res.sendStatus(503); }
  });
  app.get('/api/admin/oraculo/study', admin, async (_req,res) => {
    try {
      res.set('Cache-Control','no-store').attachment('sombra-'+provider+'.json').type('json');
      let cursor = '';
      res.write('[');
      while (!res.destroyed) {
        const batch = await prisma.oraculoStudy.findMany({where:{provider,id:{gt:cursor}},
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
