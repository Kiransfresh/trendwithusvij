export class AppError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}
export const badRequest = (code: string, m: string, d?: unknown) => new AppError(400, code, m, d);
export const unauthorized = (m = 'Please sign in again.') => new AppError(401, 'UNAUTHORIZED', m);
export const forbidden = (code = 'FORBIDDEN', m = 'You do not have permission to do this.') => new AppError(403, code, m);
export const notFound = (what = 'Item') => new AppError(404, 'NOT_FOUND', `${what} not found.`);
export const conflict = (code: string, m: string) => new AppError(409, code, m);
export const unavailable = (code: string, m: string) => new AppError(503, code, m);
