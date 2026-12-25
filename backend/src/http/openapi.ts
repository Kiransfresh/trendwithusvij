import { z } from 'zod';
import type { Router } from 'express';
import { config } from '../config.js';
import { documented } from './route.js';

const json = (s: z.ZodType) => { const { $schema: _, ...r } = z.toJSONSchema(s, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>; return r; };
export function buildOpenApi(prefixOf: (tag: string) => string) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const d of documented) {
    const p = (prefixOf(d.tag) + d.path).replace(/:(\w+)/g, '{$1}');
    const params = (['path', 'query'] as const).flatMap((where) => {
      const s = where === 'path' ? d.params : d.query;
      const j = s ? (json(s) as { properties?: Record<string, unknown>; required?: string[] }) : {};
      return Object.entries(j.properties ?? {}).map(([name, schema]) => ({ name, in: where, required: where === 'path' || !!j.required?.includes(name), schema }));
    });
    const body = d.multipart ? { 'multipart/form-data': { schema: { type: 'object', properties: d.multipart, required: Object.keys(d.multipart) } } } : d.body ? { 'application/json': { schema: json(d.body) } } : undefined;
    const err = (description: string) => ({ description, content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } });
    (paths[p] ??= {})[d.method] = {
      tags: [d.tag], summary: d.summary, operationId: `${d.method}${p.replace(/[^a-zA-Z0-9]+(.)?/g, (_, c) => (c ?? '').toUpperCase())}`,
      ...(d.auth === 'public' ? {} : { security: [{ [d.auth === 'user' ? 'userToken' : 'adminToken']: [] }] }),
      ...(typeof d.auth === 'object' ? { description: `Requires the \`${d.auth.admin}\` permission.` } : {}),
      ...(params.length ? { parameters: params } : {}), ...(body ? { requestBody: { required: true, content: body } } : {}),
      responses: { [d.status ?? 200]: { description: 'Success (204 when there is no content)' }, 400: err('Invalid input'), ...(d.auth === 'public' ? {} : { 401: err('Not signed in'), 403: err('Not permitted') }), 429: err('Too many requests') },
    };
  }
  return {
    openapi: '3.1.0', info: { title: 'TREND WITH US API', version: '1.0.0', description: 'Media management and authorized downloads by KVKM SOLUTIONS.' },
    servers: [{ url: `${config.PUBLIC_URL}/api/v1` }], paths,
    components: {
      securitySchemes: { userToken: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, adminToken: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
      schemas: { Error: { type: 'object', required: ['error'], properties: { error: { type: 'object', required: ['code', 'message'], properties: { code: { type: 'string' }, message: { type: 'string' }, details: {} } } } } },
    },
  };
}
export const spec = () => buildOpenApi((tag) => (tag.startsWith('Admin') ? '/admin' : tag === 'Authentication' ? '/auth' : ''));
export const mountOpenApi = (r: Router) => { const doc = spec(); r.get('/openapi.json', (_q, s) => { s.json(doc); }); };
