import { logError } from './logger.js';
import { isProductionRuntime } from './runtime.js';
import {
  getTokenFromReq,
  getTokenFromAuthHeader,
  verifyAuthToken,
  type UserRole,
  type JwtUserPayload,
} from './auth.js';
import { checkApiAccess, grantFunctionFor, meetsMinimumRole, type ApiResource } from './rbac.js';
import { grantSwitchedOff } from './roleFunctionGrants.js';
import { liveUserOf } from './liveUser.js';

export type ApiRes = {
  setHeader?: (name: string, value: string | string[]) => void;
  status: (code: number) => {
    json: (body: unknown) => void;
    end?: (chunk?: string | Buffer) => void;
  };
};

/** HTTP redirect — ใช้กับ OAuth callback/start (Location + Set-Cookie) */
export function sendRedirect(
  res: ApiRes,
  location: string,
  cookies?: string | string[],
): void {
  if (cookies) {
    res.setHeader?.('Set-Cookie', cookies);
  }
  res.setHeader?.('Location', location);
  const out = res.status(302);
  if (out.end) {
    out.end();
  } else {
    out.json({ redirect: location });
  }
}

export type ApiReq = {
  method?: string;
  body?: unknown;
  query?: Record<string, unknown>;
  headers?: Record<string, string | string[] | undefined>;
};

export type AuthedReq = ApiReq & { user: JwtUserPayload };

export function sendError(
  res: ApiRes,
  code: number,
  error: string,
  message?: string,
  extra?: Record<string, unknown>,
): void {
  res.status(code).json({
    error,
    ...(message ? { message } : {}),
    ...extra,
  });
}

export function handleApiError(
  res: ApiRes,
  e: unknown,
  context: string,
  fields?: Record<string, unknown>,
): void {
  const detail = e instanceof Error ? e.message : String(e);
  const stack = e instanceof Error ? e.stack : undefined;
  logError(context, { ...fields, message: detail, stack });
  if (isProductionRuntime()) {
    res.status(500).json({ error: 'Internal server error' });
    return;
  }
  res.status(500).json({ error: 'Internal server error', message: detail });
}


function meetsRole(userRole: UserRole, allowed: UserRole[]): boolean {
  return allowed.some((r) => meetsMinimumRole(userRole, r));
}

/** ไม่มี/หมดอายุ session — ข้อความนี้ขึ้นบนจอของคนใช้ */
export const SESSION_GONE_TEXT = 'หลุดจากระบบแล้ว เข้าสู่ระบบใหม่อีกครั้ง';

/**
 * Wrap a handler that requires a valid JWT. Optionally require minimum role(s).
 */
export function withAuth<T extends ApiReq>(
  handler: (req: AuthedReq, res: ApiRes) => Promise<void>,
  options?: { roles?: UserRole[] },
): (req: ApiReq, res: ApiRes) => Promise<void> {
  const allowed = options?.roles;

  return async (req: ApiReq, res: ApiRes) => {
    const token =
      getTokenFromReq(req) || (!isProductionRuntime() ? getTokenFromAuthHeader(req) : null);
    if (!token) {
      // คำนี้ขึ้นบนจอตรง ๆ (ป๊อปสั่งโพสต์ 8 ธ.ค. 2569 ขึ้นข้อความอังกฤษตอนหลุดระบบ) ⇒ เป็นคำไทยที่บอกว่าต้องทำอะไร
      return sendError(res, 401, 'Unauthorized', SESSION_GONE_TEXT);
    }
    try {
      const user = verifyAuthToken(token);
      // บัญชีถูกปิด/ลบ = ออก · role เปลี่ยน = ใช้ role ใหม่ (ตรวจทั้งระบบ 10 พ.ย. 2569 · `liveUser.ts`)
      // เทสต์ที่จำลองฐานเป็นลำดับไม่ต้องเจอคำถามนี้ — เปิดเองด้วย JARVIS_LIVE_USER_CHECK=1
      if (!process.env.VITEST || process.env.JARVIS_LIVE_USER_CHECK === '1') {
        const live = await liveUserOf(user.sub);
        if (live === null || (live !== 'unknown' && !live.active)) {
          return sendError(res, 401, 'Unauthorized', 'บัญชีนี้ถูกปิดแล้ว');
        }
        if (live !== 'unknown') user.role = live.role;
      }
      if (allowed && allowed.length > 0 && !meetsRole(user.role, allowed)) {
        return sendError(res, 403, 'Forbidden', 'บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้');
      }
      await handler({ ...req, user }, res);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (message.includes('jwt') || message.includes('token') || message.includes('secret')) {
        return sendError(res, 401, 'Unauthorized', SESSION_GONE_TEXT);
      }
      return handleApiError(res, e, 'withAuth');
    }
  };
}

/**
 * Authenticated route with centralized RBAC (api/_lib/rbac.ts).
 * Backend is the authority — returns 403 when role is insufficient.
 */
export function withRbac(
  handler: (req: AuthedReq, res: ApiRes) => Promise<void>,
  resource: ApiResource,
  options?: { hintFromReq?: (req: ApiReq) => string | undefined },
): (req: ApiReq, res: ApiRes) => Promise<void> {
  return withAuth(async (req, res) => {
    const method = (req.method || 'GET').toUpperCase();
    const hint = options?.hintFromReq?.(req);
    const access = checkApiAccess(req.user.role, resource, method, hint);
    if (!access.ok) {
      return sendError(res, 403, 'Forbidden', access.message);
    }
    // ปิดสิทธิ์ไว้ในหน้า "บทบาทและสิทธิ์" = ล็อกที่นี่ด้วย (ตรวจทั้งระบบ 10 พ.ย. 2569 · `grantSwitchedOff`)
    const fn = grantFunctionFor(resource, method);
    if (fn && (await grantSwitchedOff(req.user.role, fn))) {
      return sendError(res, 403, 'Forbidden', 'ฟังก์ชันนี้ถูกปิดสำหรับบทบาทของคุณ');
    }
    await handler(req, res);
  });
}

/** @deprecated Use withRbac(handler, resource) — kept for gradual migration. */
export function withAuthDataRoute(
  handler: (req: AuthedReq, res: ApiRes) => Promise<void>,
): (req: ApiReq, res: ApiRes) => Promise<void> {
  return async (req: ApiReq, res: ApiRes) => {
    const m = (req.method || 'GET').toUpperCase();
    const isWrite = m === 'POST' || m === 'PUT' || m === 'PATCH' || m === 'DELETE';
    const roles: UserRole[] = isWrite ? ['supervisor', 'admin'] : ['opl', 'sale', 'staff', 'supervisor', 'admin'];
    const inner = withAuth(handler, { roles });
    return inner(req, res);
  };
}

/** @deprecated Use withRbac(handler, resource) — kept for gradual migration. */
export function withAuthStaffCreateSupervisorMutate(
  handler: (req: AuthedReq, res: ApiRes) => Promise<void>,
): (req: ApiReq, res: ApiRes) => Promise<void> {
  return async (req: ApiReq, res: ApiRes) => {
    const m = (req.method || 'GET').toUpperCase();
    const roles: UserRole[] =
      m === 'PATCH' || m === 'PUT' || m === 'DELETE' ? ['supervisor', 'admin'] : ['opl', 'sale', 'staff', 'supervisor', 'admin'];
    const inner = withAuth(handler, { roles });
    return inner(req, res);
  };
}
