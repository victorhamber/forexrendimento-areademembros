import type { License, PrismaClient } from '@prisma/client';
import {
  cacheGet,
  cacheSetLicenseValidation,
  invalidateLicenseCacheForEmail,
} from '../lib/licenseValidationCache.js';
import {
  equivalentSystemIds,
  filterLicensesForValidation,
  resolveLicenseForValidation,
} from '../lib/licenseProductMatch.js';
import { assertDesafioAccountAllowed } from '../lib/desafioAccountCheck.js';
import { fireLicenseExpiryUpdatedNotify } from '../lib/licenseAdminNotification.js';
import { log } from '../lib/logger.js';
import { issueOraculoEventTicket } from './oraculoLicenseEvents.js';

const ACTIVE = 'ativa';
const EXPIRED = 'expirada';

function addDurationByPlanFrom(planoRaw: string | null | undefined, base: Date): Date {
  const plano = String(planoRaw || 'mensal').toLowerCase().trim();
  const d = new Date(base);
  const toleranceDays = 3;
  if (plano === 'teste' || plano === 'desafio') {
    d.setDate(d.getDate() + 7 + toleranceDays);
    return d;
  }
  if (plano === 'semestral') {
    d.setDate(d.getDate() + 180 + toleranceDays);
    return d;
  }
  if (plano === 'anual') {
    d.setDate(d.getDate() + 365 + toleranceDays);
    return d;
  }
  if (plano === 'vitalicio') {
    d.setDate(d.getDate() + 18250 + toleranceDays);
    return d;
  }
  d.setDate(d.getDate() + 30 + toleranceDays); // mensal/default
  return d;
}

function isEmailValid(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

type ProductRow = {
  id: number;
  systemId: string | null;
  offerCode: string | null;
  plano: string | null;
  productName: string | null;
};

/** Códigos estáveis para o EA: INACTIVE / EXPIRED / ACCOUNT_MISMATCH / NOT_FOUND removem o expert. */
export type LicenseDenyCode =
  | 'LICENSE_INACTIVE'
  | 'LICENSE_EXPIRED'
  | 'ACCOUNT_MISMATCH'
  | 'ACCOUNT_REQUIRED'
  | 'LICENSE_NOT_FOUND'
  | 'LICENSE_AMBIGUOUS'
  | 'PRODUCT_MISMATCH'
  | 'DESAFIO_BLOCKED'
  | 'VALIDATION_ERROR';

type DenyResult = {
  status: number;
  json: { status: string; message: string; code: LicenseDenyCode };
};

function deny(code: LicenseDenyCode, message: string, status = 403): DenyResult {
  return { status, json: { status: 'error', message, code } };
}

function denyAccountNotConfigured(): DenyResult {
  return deny(
    'ACCOUNT_REQUIRED',
    'Informe o número da conta MetaTrader no painel de validação antes de usar o robô.'
  );
}

function denyAccountMismatch(): DenyResult {
  return deny(
    'ACCOUNT_MISMATCH',
    'A conta MetaTrader não confere com a cadastrada no painel para este produto.'
  );
}

/** Cacheia sucesso e revogações definitivas. */
function shouldCacheLicenseResult(status: number, code?: string): boolean {
  if (status === 200) return true;
  return (
    code === 'LICENSE_INACTIVE' ||
    code === 'LICENSE_EXPIRED' ||
    code === 'ACCOUNT_MISMATCH' ||
    code === 'LICENSE_NOT_FOUND'
  );
}

function cacheLicenseResult(
  email: string,
  numero_conta: string,
  system_id: string,
  status: number,
  json: { code?: string; [k: string]: unknown }
): void {
  if (!shouldCacheLicenseResult(status, json.code)) return;
  cacheSetLicenseValidation(
    email,
    numero_conta,
    system_id,
    status,
    json,
    equivalentSystemIds(system_id)
  );
}

function logLicenseFailure(
  email: string,
  numero_conta: string,
  system_id: string,
  status: number,
  json: { message?: string }
): void {
  if (status === 200) return;
  log(
    'WARN',
    `License validation: email=${email}, account=${numero_conta}, system=${system_id}, http=${status}, message=${json.message || '—'}`
  );
}

/** Verificação estrita: system_id + conta do painel — aplicada em toda validação. */
function assertStrictLicenseAccess(
  license: Pick<License, 'systemId' | 'offerCode' | 'plano' | 'numeroConta'>,
  products: ProductRow[],
  system_id: string,
  numero_conta: string
): DenyResult | null {
  if (!filterLicensesForValidation([license], products, system_id).length) {
    return deny('PRODUCT_MISMATCH', 'Licença não corresponde ao produto/system_id deste robô.');
  }

  const panelAccount = String(license.numeroConta || '').trim();
  if (!panelAccount) return denyAccountNotConfigured();
  if (panelAccount !== numero_conta) return denyAccountMismatch();
  return null;
}

function resolveLicenseDenial(
  forSystem: License[],
  numero_conta: string
): DenyResult | null {
  if (!forSystem.length) return null;

  const withMatchingAccount = forSystem.filter(
    (l) => String(l.numeroConta || '').trim() === numero_conta
  );
  if (withMatchingAccount.length > 1) {
    return deny(
      'LICENSE_AMBIGUOUS',
      'Você tem mais de uma licença ativa para este produto. Vincule cada licença manualmente no painel.',
      400
    );
  }
  if (withMatchingAccount.length === 1) return null;

  if (forSystem.some((l) => !String(l.numeroConta || '').trim())) {
    return denyAccountNotConfigured();
  }
  return denyAccountMismatch();
}

export async function validateLicenseHandler(
  prisma: PrismaClient,
  body: { email?: string; numero_conta?: string; system_id?: string; license_id?: number | string; license_events?: boolean }
) {
  const email = (body.email || '').trim().toLowerCase();
  const numero_conta = String(body.numero_conta || '').trim();
  const system_id = String(body.system_id || '').trim();
  const licenseIdRaw = body.license_id;
  const licenseId =
    licenseIdRaw != null && String(licenseIdRaw).trim() !== ''
      ? parseInt(String(licenseIdRaw), 10)
      : NaN;

  if (!isEmailValid(email)) {
    const result = deny('VALIDATION_ERROR', 'Email format invalid.', 400);
    logLicenseFailure(email, numero_conta, system_id, result.status, result.json);
    return result;
  }
  if (!numero_conta || numero_conta.length < 3) {
    const result = deny('VALIDATION_ERROR', 'Account number must have at least 3 characters.', 400);
    logLicenseFailure(email, numero_conta, system_id, result.status, result.json);
    return result;
  }
  if (!system_id) {
    const result = deny('VALIDATION_ERROR', 'system_id is required.', 400);
    logLicenseFailure(email, numero_conta, system_id, result.status, result.json);
    return result;
  }

  const cacheKey = `license_validation_${email}_${numero_conta}_${system_id}`;
  const wantsEvents = body.license_events === true && system_id.toLowerCase() === 'oraculo';
  const hit = wantsEvents ? undefined : cacheGet(cacheKey);
  if (hit) {
    return { status: hit.status, json: hit.body };
  }

  const products = await prisma.product.findMany({
    select: { id: true, systemId: true, offerCode: true, plano: true, productName: true },
  });

  const allForEmail = await prisma.license.findMany({
    where: { email },
    orderBy: { id: 'desc' },
  });

  let license: License | null = null;
  let accountBound = false;

  if (Number.isFinite(licenseId)) {
    const byId = allForEmail.find((l) => l.id === licenseId) ?? null;
    if (byId && filterLicensesForValidation([byId], products, system_id).length) {
      license = byId;
    }
  }

  if (!license) {
    const eligible = filterLicensesForValidation(allForEmail, products, system_id);
    const resolved = resolveLicenseForValidation(eligible as License[], numero_conta);

    if (resolved.kind === 'picked') {
      license = resolved.license;
    } else if (resolved.kind === 'ambiguous') {
      const result = deny(
        'LICENSE_AMBIGUOUS',
        'Você tem mais de uma licença ativa para este produto. Vincule cada licença manualmente no painel.',
        400
      );
      logLicenseFailure(email, numero_conta, system_id, result.status, result.json);
      return result;
    } else {
      // Primeira vez: licença elegível sem conta → o EA vincula automaticamente.
      const unbound = eligible.filter((l) => {
        if (String(l.numeroConta || '').trim()) return false;
        const st = String(l.statusLicenca || '').toLowerCase();
        return st === ACTIVE || st === EXPIRED;
      });
      if (unbound.length === 1) {
        license = unbound[0] as License;
      } else if (unbound.length > 1) {
        const result = deny(
          'LICENSE_AMBIGUOUS',
          'Você tem mais de uma licença sem conta vinculada para este produto. Vincule cada licença manualmente no painel.',
          400
        );
        logLicenseFailure(email, numero_conta, system_id, result.status, result.json);
        return result;
      } else {
        const denial = resolveLicenseDenial(eligible as License[], numero_conta);
        if (denial) {
          // Soft denies (conta) não entram em cache longo — ver shouldCacheLicenseResult.
          cacheLicenseResult(email, numero_conta, system_id, denial.status, denial.json);
          logLicenseFailure(email, numero_conta, system_id, denial.status, denial.json);
          return denial;
        }
      }
    }
  }

  if (license) {
    const st = String(license.statusLicenca || '').toLowerCase();
    if (st === 'inativa') {
      const result = deny('LICENSE_INACTIVE', 'Licença desativada no painel.');
      cacheLicenseResult(email, numero_conta, system_id, result.status, result.json);
      logLicenseFailure(email, numero_conta, system_id, result.status, result.json);
      return result;
    }

    const desafioDenial = await assertDesafioAccountAllowed(prisma, license, numero_conta, products);
    if (!desafioDenial.ok) {
      const result = deny('DESAFIO_BLOCKED', desafioDenial.message);
      logLicenseFailure(email, numero_conta, system_id, result.status, result.json);
      return result;
    }

    if (!String(license.numeroConta || '').trim()) {
      license = await prisma.license.update({
        where: { id: license.id },
        data: { numeroConta: numero_conta },
      });
      accountBound = true;
      invalidateLicenseCacheForEmail(email);
      log('INFO', `Auto-bind conta MT5: email=${email} license=${license.id} account=${numero_conta}`);
    }

    const denial = assertStrictLicenseAccess(license, products, system_id, numero_conta);
    if (denial) {
      cacheLicenseResult(email, numero_conta, system_id, denial.status, denial.json);
      logLicenseFailure(email, numero_conta, system_id, denial.status, denial.json);
      return denial;
    }
  }

  let result: { status: number; json: Record<string, unknown> };
  if (license && (license.statusLicenca === ACTIVE || license.statusLicenca === EXPIRED)) {
    if (license.statusLicenca === EXPIRED) {
      result = {
        status: 403,
        json: { status: 'error', message: 'Licença expirada.', code: 'LICENSE_EXPIRED' },
      };
    } else {
      const now = new Date();
      // Início da contagem: só começa no primeiro "bind" do EA (validação com sucesso).
      // Compra pode ter acontecido antes, mas o prazo não corre até a primeira ativação real.
      if (!license.dataAtivacao || !license.dataExpiracao) {
        const startedAt = now;
        const expiresAt = addDurationByPlanFrom(license.plano, startedAt);
        const previousDataExpiracao = license.dataExpiracao;
        license = await prisma.license.update({
          where: { id: license.id },
          data: { dataAtivacao: startedAt, dataExpiracao: expiresAt },
        });
        fireLicenseExpiryUpdatedNotify(prisma, license, previousDataExpiracao, 'ea_validation');
        invalidateLicenseCacheForEmail(email);
      }
      if (license.dataExpiracao && license.dataExpiracao < now) {
        await prisma.license.update({ where: { id: license.id }, data: { statusLicenca: EXPIRED } });
        invalidateLicenseCacheForEmail(email);
        result = {
          status: 403,
          json: { status: 'error', message: 'Licença expirada.', code: 'LICENSE_EXPIRED' },
        };
      } else {
        result = {
          status: 200,
          json: {
            status: 'success',
            message: accountBound
              ? 'Licença válida. Conta MetaTrader vinculada automaticamente.'
              : 'Licença válida.',
            code: 'LICENSE_OK',
            system_id: String(license.systemId || system_id).trim(),
            offer_code: String(license.offerCode || '').trim(),
            data_expiracao: license.dataExpiracao?.toISOString() ?? null,
            account_bound: accountBound,
          },
        };
      }
    }
  } else if (license && String(license.statusLicenca || '').toLowerCase() === 'inativa') {
    result = {
      status: 403,
      json: { status: 'error', message: 'Licença desativada no painel.', code: 'LICENSE_INACTIVE' },
    };
  } else {
    // Sem licença elegível para este e-mail/produto — NÃO tratar como "desativada".
    const inactiveForProduct = filterLicensesForValidation(allForEmail, products, system_id).filter(
      (l) => String(l.statusLicenca || '').toLowerCase() === 'inativa'
    );
    if (inactiveForProduct.length) {
      result = {
        status: 403,
        json: { status: 'error', message: 'Licença desativada no painel.', code: 'LICENSE_INACTIVE' },
      };
    } else {
      result = {
        status: 403,
        json: {
          status: 'error',
          message: 'Nenhuma licença ativa encontrada para este e-mail e produto.',
          code: 'LICENSE_NOT_FOUND',
        },
      };
    }
  }

  cacheLicenseResult(email, numero_conta, system_id, result.status, result.json);
  logLicenseFailure(email, numero_conta, system_id, result.status, result.json as { message?: string });
  if (wantsEvents && result.status === 200 && license) {
    const ticket = issueOraculoEventTicket(license);
    if (ticket) return { ...result, json: { ...result.json, license_event_ticket: ticket } };
  }
  return result;
}

export async function grantContentAccessForSystem(prisma: PrismaClient, email: string, systemId: string) {
  if (!systemId) return;
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase().trim() } });
  if (!user) return;
  const contents = await prisma.content.findMany({ where: { licenseSystemId: systemId } });
  for (const c of contents) {
    try {
      await prisma.purchase.create({ data: { userId: user.id, contentId: c.id } });
    } catch {
      /* unique */
    }
    const bonuses = await prisma.content.findMany({ where: { isBonus: true, parentContentId: c.id } });
    if (bonuses.length) {
      await prisma.purchase.createMany({
        data: bonuses.map((b) => ({ userId: user.id, contentId: b.id })),
        skipDuplicates: true,
      });
    }
  }
}

export async function revokeContentAccessForSystem(prisma: PrismaClient, email: string, systemId: string) {
  if (!systemId) return;
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase().trim() } });
  if (!user) return;
  const contents = await prisma.content.findMany({
    where: { licenseSystemId: systemId },
    select: { id: true },
  });
  const ids = [...contents.map((c) => c.id)];
  for (const c of contents) {
    const bonuses = await prisma.content.findMany({ where: { parentContentId: c.id }, select: { id: true } });
    ids.push(...bonuses.map((b) => b.id));
  }
  if (ids.length) {
    await prisma.purchase.deleteMany({ where: { userId: user.id, contentId: { in: ids } } });
  }
}
