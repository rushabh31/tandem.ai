// HTTP errors with the API.md shape: { error: { code, message } } (+ extra top-level fields, e.g. task on 409).
export class HttpError extends Error {
  constructor(status, code, message, extra) {
    super(message || code);
    this.status = status;
    this.code = code;
    this.extra = extra || null;
  }
}
export const badRequest = (message, code = 'validation') => new HttpError(400, code, message);
export const notFound = (what = 'not_found') => new HttpError(404, 'not_found', what);
export const conflict = (task) => new HttpError(409, 'conflict', 'This task changed since you loaded it.', { task });
export const forbidden = (message = 'Only an admin can do that.') => new HttpError(403, 'forbidden', message);
export const aiOff = () => new HttpError(503, 'ai_off', 'The assistant is off.');

export function errorBody(code, message, extra) {
  return Object.assign({ error: { code, message: message || code } }, extra || {});
}
