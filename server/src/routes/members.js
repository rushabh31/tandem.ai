// Member management (API.md "Members"): admins add, edit and remove people; everyone edits their own name and look.
import { z } from 'zod';
import { parse, zId } from '../lib/validate.js';

const Provider = z.enum(['google', 'microsoft']);
const Name = z.string().trim().min(1).max(40);
const Initial = z.string().trim().min(1).max(2);
const Color = z.number().int().min(1).max(12);
const Email = z.string().trim().min(3).max(254);
const Role = z.enum(['admin', 'member']);

const CreateBody = z.object({ name: Name, provider: Provider, email: Email, initial: Initial.optional(), color: Color.optional(), role: Role.optional() }).strict();
const PatchBody = z.object({ name: Name, initial: Initial, color: Color, role: Role, provider: Provider, email: Email }).partial().strict();
const RemoveBody = z.object({ reassignTo: z.union([z.literal('anyone'), zId]).optional() }).strict();
const IdParam = z.object({ id: zId });

export default async function memberRoutes(app, { ctx }) {
  const M = ctx.members;
  const out = (row, req) => ({ member: M.serialize(row, req.memberId) });

  app.post('/api/members', async (req) => out(M.create(req.memberId, parse(CreateBody, req.body)), req));

  app.patch('/api/members/:id', async (req) => {
    const { id } = parse(IdParam, req.params);
    return out(M.update(req.memberId, id, parse(PatchBody, req.body)), req);
  });

  app.post('/api/members/:id/remove', async (req) => {
    const { id } = parse(IdParam, req.params);
    const { reassignTo } = parse(RemoveBody, req.body);
    const moved = M.remove(req.memberId, id, { reassignTo: reassignTo || 'anyone' });
    return { ok: true, moved };
  });
}
