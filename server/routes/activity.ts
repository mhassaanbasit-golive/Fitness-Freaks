import { Router } from 'express';
import { db } from '../db/adapter.ts';
import { requireAuth } from '../middleware/auth.ts';
import { isValidYMD, pkDateOfTimestamp } from '../services/dates.ts';

export const activityRouter = Router();

activityRouter.get('/', requireAuth, async (req, res) => {
  const person = typeof req.query.person === 'string' && req.query.person !== 'all' ? req.query.person : null;
  const category = typeof req.query.category === 'string' && req.query.category !== 'all' ? req.query.category : null;
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const from = typeof req.query.from === 'string' && isValidYMD(req.query.from) ? req.query.from : null;
  const to = typeof req.query.to === 'string' && isValidYMD(req.query.to) ? req.query.to : null;

  const rows = await db.query<{
    id: string;
    user_id: string | null;
    user_name: string | null;
    action: string;
    entity_type: string | null;
    entity_id: string | null;
    summary: string;
    meta: string | null;
    created_at: string;
  }>(`SELECT * FROM activity_log ORDER BY created_at DESC LIMIT 1000`);

  const filtered = rows.filter((r) => {
    if (person && (r.user_name ?? '').toLowerCase() !== person.toLowerCase()) return false;
    if (category) {
      const a = r.action;
      if (category === 'payments' && !a.includes('payment')) return false;
      if (category === 'members' && !a.includes('member') && !a.includes('import') && !a.includes('promise')) return false;
      if (category === 'messages' && !a.includes('whatsapp') && !a.includes('email') && !a.includes('message')) return false;
      if (category === 'settings' && !a.includes('setting') && !a.includes('template') && !a.includes('close') && !a.includes('report')) return false;
      if (category === 'security' && !a.includes('login') && !a.includes('logout') && !a.includes('password') && !a.includes('setup') && !a.includes('signout')) return false;
    }
    if (search && !r.summary.toLowerCase().includes(search) && !(r.user_name ?? '').toLowerCase().includes(search)) {
      return false;
    }
    const pkDate = pkDateOfTimestamp(r.created_at);
    if (from && pkDate < from) return false;
    if (to && pkDate > to) return false;
    return true;
  });

  res.json({ ok: true, data: { items: filtered } });
});
