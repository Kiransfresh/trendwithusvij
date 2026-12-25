import { Router, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import { badRequest } from '../lib/errors.js';
import { requireAdmin, requireUser, type AdminCtx, type Permission, type UserCtx } from './auth.js';

type Auth = 'public' | 'user' | { admin: Permission };
type Out<S> = S extends z.ZodType ? z.output<S> : undefined;
interface Def<B, Q, P, A extends Auth> {
  method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  path: string; summary: string; tag: string; auth: A;
  /** Other addresses for the same operation. */
  alias?: string[];
  body?: B; query?: Q; params?: P; status?: number;
  before?: RequestHandler[]; multipart?: Record<string, unknown>; rawBody?: boolean;
}
interface Ctx<B, Q, P, A> {
  body: Out<B>; query: Out<Q>; params: Out<P>; req: Request; res: Response;
  user: A extends 'user' ? UserCtx : undefined;
  admin: A extends { admin: Permission } ? AdminCtx : undefined;
}

export const documented: Def<z.ZodType | undefined, z.ZodType | undefined, z.ZodType | undefined, Auth>[] = [];
export const idParams = z.object({ id: z.uuid() });
export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export const paging = (q: { page: number; pageSize: number }) => ({ skip: (q.page - 1) * q.pageSize, take: q.pageSize });

function parse(schema: z.ZodType | undefined, input: unknown, where: string) {
  if (!schema) return undefined;
  const r = schema.safeParse(input ?? {});
  if (r.success) return r.data;
  const fields = r.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
  throw badRequest('VALIDATION_ERROR', fields[0] ? `${fields[0].field || where}: ${fields[0].message}` : 'Invalid input.', fields);
}

/** Registers a handler and its OpenAPI entry together, so the documentation cannot drift from the code. */
export function route<A extends Auth, B extends z.ZodType | undefined = undefined, Q extends z.ZodType | undefined = undefined, P extends z.ZodType | undefined = undefined>(
  router: Router, d: Def<B, Q, P, A>, handler: (c: Ctx<B, Q, P, A>) => Promise<unknown>,
) {
  for (const path of [d.path, ...(d.alias ?? [])]) documented.push({ ...d, path } as never);
  const guards: RequestHandler[] = d.auth === 'public' ? [] : d.auth === 'user' ? [requireUser] : [requireAdmin(d.auth.admin)];
  router[d.method]([d.path, ...(d.alias ?? [])], ...guards, ...(d.before ?? []), async (req, res) => {
    const out = await handler({
      body: parse(d.body, req.body, 'body'), query: parse(d.query, req.query, 'query'), params: parse(d.params, req.params, 'path'),
      req, res, user: res.locals.user, admin: res.locals.admin,
    } as never);
    if (res.headersSent) return;
    if (out === undefined) res.status(204).end();
    else res.status(d.status ?? 200).json(out);
  });
}
