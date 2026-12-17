import type { License, PrismaClient } from '@prisma/client';
import type { Request, Response } from 'express';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const TTL_MS = 25 * 60 * 60 * 1000;
const HEARTBEAT_MS = 15_000;
const MAX_STREAMS = 2_000;
const MAX_PER_LICENSE = 8;

type Binding = Pick<License, 'id' | 'email' | 'numeroConta' | 'systemId' | 'offerCode'>;
type Ticket = { id: number; binding: string; expires: number };

function fingerprint(row: Binding) {
  return createHash('sha256').update(JSON.stringify([
    row.email, row.numeroConta, row.systemId, row.offerCode,
  ])).digest('hex');
}

function signature(payload: string) {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret || secret.length < 32) return null;
  return createHmac('sha256', secret).update('oraculo-events-v1:').update(payload).digest();
}

export function issueOraculoEventTicket(row: Binding): string | null {
  const ticket: Ticket = { id: row.id, binding: fingerprint(row), expires: Date.now() + TTL_MS };
  const payload = Buffer.from(JSON.stringify(ticket)).toString('base64url');
  const mac = signature(payload);
  return mac ? payload + '.' + mac.toString('base64url') : null;
}

function readTicket(header: string): Ticket | null {
  const match = /^Bearer ([A-Za-z0-9_-]{1,512})\.([A-Za-z0-9_-]{43})$/.exec(header);
  if (!match) return null;
  const payload = match[1]!;
  const expected = signature(payload);
  const provided = Buffer.from(match[2]!, 'base64url');
  if (!expected || expected.length !== provided.length || !timingSafeEqual(expected, provided)) return null;
  try {
    const ticket = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Ticket;
    return Number.isSafeInteger(ticket.id) && ticket.id > 0 && ticket.expires > Date.now() ? ticket : null;
  } catch {
    return null;
  }
}

export function createOraculoLicenseStream(prisma: PrismaClient) {
  type Stream = { res: Response; ticket: Ticket };
  const streams = new Map<number, Set<Stream>>();
  let count = 0;
  let generation = 0;
  let queued = false;

  function invalidCode(row: License | null | undefined, ticket: Ticket) {
    if (!row || fingerprint(row) !== ticket.binding || row.statusLicenca !== 'ativa') return 'LICENSE_INACTIVE';
    if (row.dataExpiracao && row.dataExpiracao.getTime() <= Date.now()) return 'LICENSE_EXPIRED';
    return null;
  }

  function revoke(res: Response, code: string) {
    res.end('event: license.revoked\ndata: ' + JSON.stringify({ code }) + '\n\n');
  }

  async function recheck() {
    const ids = [...streams.keys()];
    if (!ids.length) return;
    const rows = await prisma.license.findMany({ where: { id: { in: ids } } });
    const byId = new Map(rows.map(row => [row.id, row]));
    for (const id of ids) {
      for (const stream of streams.get(id) ?? []) {
        const code = invalidCode(byId.get(id), stream.ticket);
        if (code && !stream.res.writableEnded) revoke(stream.res, code);
      }
    }
  }

  // License writes from the panel, payment callbacks and account binding use this Prisma client.
  prisma.$use(async (params, next) => {
    const result = await next(params);
    if (params.model === 'License' && /^(update|updateMany|delete|deleteMany|upsert)$/.test(params.action)) {
      generation++;
      if (count && !queued) {
        queued = true;
        setImmediate(() => {
          queued = false;
          void recheck().catch(() => {
            // Reconnect and verify against the database if delivery failed.
            for (const group of streams.values()) for (const stream of group) stream.res.end();
          });
        });
      }
    }
    return result;
  });

  return async (req: Request, res: Response) => {
    const ticket = readTicket(req.get('authorization') ?? '');
    if (!ticket) return res.sendStatus(401);
    if (count >= MAX_STREAMS || (streams.get(ticket.id)?.size ?? 0) >= MAX_PER_LICENSE) return res.sendStatus(429);

    let row: License | null;
    let observed: number;
    try {
      do {
        observed = generation;
        row = await prisma.license.findUnique({ where: { id: ticket.id } });
        if (res.destroyed) return;
      } while (observed !== generation);
    } catch {
      return res.sendStatus(503);
    }
    if (count >= MAX_STREAMS || (streams.get(ticket.id)?.size ?? 0) >= MAX_PER_LICENSE) return res.sendStatus(429);

    res.set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    const code = invalidCode(row, ticket);
    if (code) return revoke(res, code);

    const stream = { res, ticket };
    const group = streams.get(ticket.id) ?? new Set<Stream>();
    group.add(stream);
    streams.set(ticket.id, group);
    count++;
    const heartbeat = setInterval(() => {
      if (Date.now() >= ticket.expires || !res.write(': keepalive\n\n')) res.end();
    }, HEARTBEAT_MS);
    res.once('close', () => {
      clearInterval(heartbeat);
      if (group.delete(stream)) count--;
      if (!group.size) streams.delete(ticket.id);
    });
    res.write(': connected\n\n');
  };
}

export async function studyAccess(prisma: PrismaClient, header: string) {
  const ticket = readTicket(header);
  if (!ticket) return false;
  const row = await prisma.license.findUnique({where:{id:ticket.id}});
  return !!row && fingerprint(row) === ticket.binding && row.statusLicenca === 'ativa' &&
    (!row.dataExpiracao || row.dataExpiracao.getTime() > Date.now());
}
