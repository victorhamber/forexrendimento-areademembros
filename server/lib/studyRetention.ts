import { Prisma, type PrismaClient } from '@prisma/client';

export function period(q: Record<string,unknown>) {
  const days = Number(q.days ?? 0);
  if (![0,7,15,30].includes(days)) return null;
  return {
    ...(days ? { receivedAt:{gte:new Date(Date.now()-days*86400000)} } : {}),
    ...(q.fresh === '1' ? {exportedAt:null} : {})
  };
}

// Delete only analytical copies. Keep groups with a recent heartbeat and no close.
export function cleanupSql(provider:string, manual?:{strategy:string,token:string}) {
  const eligible = manual ? Prisma.sql`
    s."exportId"=${manual.token} AND s."exportedAt" IS NOT NULL
    AND s.payload->>'strategy'=${manual.strategy}` : Prisma.sql`
    s."receivedAt" <= CURRENT_TIMESTAMP - CASE
      WHEN s.payload->>'mode'='execution' THEN interval '30 days'
      WHEN s.payload->>'state' IN ('preso','risco')
        OR s.payload->>'protected'='true' OR s.payload->>'bleeding'='true'
        OR s.payload->>'important'='true' THEN interval '15 days'
      ELSE interval '7 days' END`;
  return Prisma.sql`
    WITH active AS (
      SELECT payload->>'group' AS grp FROM "OraculoStudy"
      WHERE provider=${provider} AND payload->>'strategy'='trend'
        AND "receivedAt" > CURRENT_TIMESTAMP - interval '48 hours'
      GROUP BY payload->>'group'
      HAVING bool_or(payload->>'mode'='basket')
        AND count(*) FILTER (WHERE payload->>'kind'='basket_closed')=0
    )
    DELETE FROM "OraculoStudy" s WHERE s.provider=${provider} AND ${eligible}
      AND NOT EXISTS (SELECT 1 FROM active WHERE active.grp=s.payload->>'group')`;
}

export function scheduleCleanup(db:PrismaClient, provider:string) {
  async function run() {
    try {
      await db.$transaction(async tx=>{
        const claim=await tx.$executeRaw`
          INSERT INTO "OraculoStudyCleanup" ("provider","lastRun") VALUES (${provider},CURRENT_TIMESTAMP)
          ON CONFLICT ("provider") DO UPDATE SET "lastRun"=CURRENT_TIMESTAMP
          WHERE "OraculoStudyCleanup"."lastRun" <= CURRENT_TIMESTAMP - interval '24 hours'`;
        if (claim) await tx.$executeRaw(cleanupSql(provider));
      },{timeout:60000});
    } catch { console.warn('Limpeza de estudos pendente. Nova tentativa em uma hora.'); }
  }
  setTimeout(run,30000).unref();
  setInterval(run,3600000).unref();
}
