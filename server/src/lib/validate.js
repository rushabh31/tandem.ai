// zod helpers for request validation; failures become 400 { error: { code: 'validation', message } }.
import { z } from 'zod';
import { badRequest } from '../errors.js';
import { isDate, isTime } from './time.js';

export function parse(schema, value) {
  const r = schema.safeParse(value ?? {});
  if (!r.success) {
    const i = r.error.issues[0];
    throw badRequest(`${i.path.join('.') || 'body'}: ${i.message}`);
  }
  return r.data;
}

export const zDate = z.string().refine(isDate, 'expected YYYY-MM-DD');
export const zTime = z.string().refine(isTime, 'expected HH:MM');
export const zId = z.string().min(3).max(64).regex(/^[a-z]+_[0-9a-z]+$/i, 'bad id');
export const zTitle = z.string().trim().min(1).max(200);
