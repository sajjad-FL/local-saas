import jwt from 'jsonwebtoken';
import { Business, Member, User } from '../models/index.js';
import { accessFor, levelNeeded, LEVELS } from '../services/staffService.js';

export const signToken = (user) =>
  jwt.sign({ userId: user._id }, process.env.JWT_SECRET, { expiresIn: '30d' });

export function requireAuth(req, res, next) {
  try {
    const token = (req.headers.authorization || '').replace('Bearer ', '');
    req.userId = jwt.verify(token, process.env.JWT_SECRET).userId;
    next();
  } catch {
    res.status(401).json({ error: 'unauthorized' });
  }
}

// Platform admin only. The role is read from the database on every request, so removing it takes effect at once.
export async function requireAdmin(req, res, next) {
  try {
    const user = await User.findById(req.userId).select('role');
    if (user?.role !== 'admin') return res.status(403).json({ error: 'admins only' });
    next();
  } catch (err) {
    next(err);
  }
}

// A business paused by the platform admin: nothing works until it's resumed
const paused = (biz, res) => res.status(403).json({ error: 'this business is paused', suspended: true, reason: biz.suspendedReason || null });

// Write operations disabled by platform admin: owner/staff can view everything, but cannot add/edit/delete/notify
const isWriteMethod = (req) => !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
export const readOnlyBlocked = (biz, res) => res.status(403).json({
  error: biz?.readOnlyReason
    ? `View-only mode: ${biz.readOnlyReason}. Write operations are disabled.`
    : 'View-only mode: Write operations are disabled by admin. You can only view data.',
  readOnly: true,
  reason: biz?.readOnlyReason || null,
});

async function checkWriteAllowed(req, res, biz) {
  if (biz.writeEnabled !== false || !isWriteMethod(req)) return true;
  const user = await User.findById(req.userId).select('role');
  if (user?.role === 'admin') return true;
  readOnlyBlocked(biz, res);
  return false;
}

// Ownership filter: business is owned by user or user is in staffIds
export const mine = (userId) => ({ $or: [{ ownerId: userId }, { staffIds: userId }] });

// Staff only get what their access level allows; owners pass straight through
async function checkAccess(req, res, biz) {
  req.access = await accessFor(biz, req.userId);
  const need = levelNeeded(req.method, req.originalUrl);
  if (req.access.level < need) {
    res.status(403).json({ error: `your access (${LEVELS[req.access.level]}) can't do this — ask the owner`, accessDenied: true });
    return false;
  }
  return true;
}

// Route param resolver for :bizId
export async function resolveBizParam(req, res, next, id) {
  try {
    const biz = await Business.findOne({ _id: id, ...mine(req.userId) });
    if (!biz) return res.status(404).json({ error: 'business not found' });
    if (biz.status === 'suspended') return paused(biz, res);
    if (!(await checkWriteAllowed(req, res, biz))) return;
    if (!(await checkAccess(req, res, biz))) return;
    req.business = biz;
    next();
  } catch (err) {
    next(err);
  }
}

// Route param resolver for :memberId
export async function resolveMemberParam(req, res, next, id) {
  try {
    const member = await Member.findById(id);
    const biz = member && await Business.findOne({ _id: member.businessId, ...mine(req.userId) });
    if (!biz) return res.status(404).json({ error: 'member not found' });
    if (biz.status === 'suspended') return paused(biz, res);
    if (!(await checkWriteAllowed(req, res, biz))) return;
    if (!(await checkAccess(req, res, biz))) return;
    req.member = member;
    req.business = biz;
    next();
  } catch (err) {
    next(err);
  }
}

