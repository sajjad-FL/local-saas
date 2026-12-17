import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { User, Business, Member, Payment, AdminLog } from '../models/index.js';
import { ADDONS } from '../addons/common.js';
import { SHOP_KINDS, applyShopKindDefaults, shopKindOf } from '../addons/shopKinds.js';
import { applyStorePage, ensureSlug, storeView } from '../addons/storeRoutes.js';
import { createAccount } from './authController.js';
import { TYPES, attendanceDefault } from './businessController.js';
import { cleanPhone } from '../services/staffService.js';

// every add-on as true/false, for the admin pages
const addonFlags = (b) => Object.fromEntries(Object.keys(ADDONS).map((k) => [k, !!b.addons?.[k]]));

// Platform admin: sees every business and owner, pauses and resumes service, resets passwords.
// Every change is written to AdminLog.

const monthStart = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), 1); };
const createdAt = (doc) => doc._id.getTimestamp();
const log = (req, action, fields) => AdminLog.create({ adminId: req.userId, action, ...fields });
const cleanReason = (r) => String(r ?? '').trim().slice(0, 200);

// Per-business numbers, computed once for the whole list
async function businessNumbers(ids) {
  const since = monthStart();
  const [members, monthPay, lastPay] = await Promise.all([
    Member.aggregate([{ $match: { businessId: { $in: ids }, status: 'active' } }, { $group: { _id: '$businessId', n: { $sum: 1 } } }]),
    Payment.aggregate([{ $match: { businessId: { $in: ids }, date: { $gte: since } } }, { $group: { _id: '$businessId', total: { $sum: '$amount' } } }]),
    Payment.aggregate([{ $match: { businessId: { $in: ids } } }, { $group: { _id: '$businessId', last: { $max: '$date' } } }]),
  ]);
  const by = (rows, key) => new Map(rows.map((r) => [String(r._id), r[key]]));
  return { members: by(members, 'n'), month: by(monthPay, 'total'), last: by(lastPay, 'last') };
}

const businessRow = (b, nums) => ({
  _id: b._id,
  name: b.name,
  type: b.type,
  status: b.status || 'active',
  suspendedAt: b.suspendedAt || null,
  suspendedReason: b.suspendedReason || null,
  writeEnabled: b.writeEnabled !== false,
  readOnlyAt: b.readOnlyAt || null,
  readOnlyReason: b.readOnlyReason || null,
  addons: addonFlags(b),
  shopKind: shopKindOf(b),
  owner: b.ownerId ? { _id: b.ownerId._id, name: b.ownerId.name, phone: b.ownerId.phone, role: b.ownerId.role } : null,
  staffCount: b.staffIds?.length || 0,
  activeMembers: nums.members.get(String(b._id)) || 0,
  receivedThisMonth: nums.month.get(String(b._id)) || 0,
  lastPayment: nums.last.get(String(b._id)) || null,
  createdAt: createdAt(b),
});

export async function getStats(req, res, next) {
  try {
    const thirtyDaysAgo = mongoose.Types.ObjectId.createFromTime(Math.floor(Date.now() / 1000) - 30 * 86400);
    const [byStatus, byType, readOnlyCount, owners, users, members, month, newBiz] = await Promise.all([
      Business.aggregate([{ $group: { _id: { $ifNull: ['$status', 'active'] }, n: { $sum: 1 } } }]),
      Business.aggregate([{ $group: { _id: '$type', n: { $sum: 1 } } }]),
      Business.countDocuments({ writeEnabled: false, status: { $ne: 'suspended' } }),
      Business.distinct('ownerId'),
      User.countDocuments(),
      Member.countDocuments({ status: 'active' }),
      Payment.aggregate([{ $match: { date: { $gte: monthStart() } } }, { $group: { _id: null, total: { $sum: '$amount' }, n: { $sum: 1 } } }]),
      Business.countDocuments({ _id: { $gte: thirtyDaysAgo } }),
    ]);
    const status = Object.fromEntries(byStatus.map((s) => [s._id, s.n]));
    res.json({
      businesses: (status.active || 0) + (status.suspended || 0),
      active: status.active || 0,
      suspended: status.suspended || 0,
      readOnly: readOnlyCount,
      byType: Object.fromEntries(byType.map((t) => [t._id, t.n])),
      owners: owners.length,
      users,
      activeMembers: members,
      receivedThisMonth: month[0]?.total || 0,
      paymentsThisMonth: month[0]?.n || 0,
      newBusinesses30d: newBiz,
    });
  } catch (err) {
    next(err);
  }
}

// ?q= name / owner name / owner phone, ?status=active|suspended, ?type=gym|..., ?write=enabled|disabled
export async function listBusinesses(req, res, next) {
  try {
    const filter = {};
    if (req.query.status === 'suspended') filter.status = 'suspended';
    if (req.query.status === 'active') filter.status = { $ne: 'suspended' };
    if (req.query.write === 'disabled') filter.writeEnabled = false;
    if (req.query.write === 'enabled') filter.writeEnabled = { $ne: false };
    if (req.query.type) filter.type = req.query.type;
    let list = await Business.find(filter).populate('ownerId', 'name phone').sort({ _id: -1 });
    const q = String(req.query.q || '').trim().toLowerCase();
    if (q) list = list.filter((b) => [b.name, b.ownerId?.name, b.ownerId?.phone].some((v) => String(v || '').toLowerCase().includes(q)));
    const nums = await businessNumbers(list.map((b) => b._id));
    res.json(list.map((b) => businessRow(b, nums)));
  } catch (err) {
    next(err);
  }
}

export async function getBusinessDetail(req, res, next) {
  try {
    const b = await Business.findById(req.params.id).populate('ownerId', 'name phone role').populate('staffIds', 'name phone');
    if (!b) return res.status(404).json({ error: 'business not found' });
    const [nums, members, paid, logs] = await Promise.all([
      businessNumbers([b._id]),
      Member.countDocuments({ businessId: b._id }),
      Payment.aggregate([{ $match: { businessId: b._id } }, { $group: { _id: null, total: { $sum: '$amount' }, n: { $sum: 1 } } }]),
      AdminLog.find({ $or: [{ businessId: b._id }, { userId: b.ownerId?._id }] }).sort('-at').limit(30).populate('adminId', 'name phone'),
    ]);
    res.json({
      ...businessRow(b, nums),
      adminNote: b.adminNote || '',
      upiId: b.upiId || null,
      staff: (b.staffIds || []).map((s) => ({ _id: s._id, name: s.name, phone: s.phone })),
      totalMembers: members,
      receivedAllTime: paid[0]?.total || 0,
      paymentsAllTime: paid[0]?.n || 0,
      log: logs.map((l) => ({ _id: l._id, action: l.action, detail: l.detail, at: l.at, admin: l.adminId?.name || l.adminId?.phone })),
    });
  } catch (err) {
    next(err);
  }
}

export async function suspendBusiness(req, res, next) {
  try {
    const reason = cleanReason(req.body?.reason);
    if (reason.length < 3) return res.status(400).json({ error: 'give a reason: the owner will see it' });
    const b = await Business.findById(req.params.id);
    if (!b) return res.status(404).json({ error: 'business not found' });
    if (b.status === 'suspended') return res.status(400).json({ error: 'already paused' });
    Object.assign(b, { status: 'suspended', suspendedAt: new Date(), suspendedReason: reason });
    await b.save();
    await log(req, 'suspend_business', { businessId: b._id, userId: b.ownerId, detail: reason });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
}

export async function resumeBusiness(req, res, next) {
  try {
    const b = await Business.findById(req.params.id);
    if (!b) return res.status(404).json({ error: 'business not found' });
    if (b.status !== 'suspended') return res.status(400).json({ error: 'not paused' });
    b.status = 'active';
    b.suspendedAt = undefined;
    b.suspendedReason = undefined;
    await b.save();
    await log(req, 'resume_business', { businessId: b._id, userId: b.ownerId });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
}

// Edit a business's basics and its owner's contact: { name?, type?, ownerName?, ownerPhone? }.
// Only fields that are sent and differ are changed; each change is written to the admin log.
// The owner's name and phone belong to their account, so a change shows on all their businesses.
export async function editBusiness(req, res, next) {
  try {
    const body = req.body || {};
    const b = await Business.findById(req.params.id);
    if (!b) return res.status(404).json({ error: 'business not found' });
    const owner = b.ownerId ? await User.findById(b.ownerId) : null;
    const bizChanges = [];
    const ownerChanges = [];

    if (body.name !== undefined) {
      const name = String(body.name ?? '').trim().slice(0, 80);
      if (!name) return res.status(400).json({ error: 'enter the business name' });
      if (name !== b.name) { bizChanges.push(`name: ${b.name} → ${name}`); b.name = name; }
    }
    if (body.type !== undefined && body.type !== b.type) {
      if (!TYPES.includes(body.type)) return res.status(400).json({ error: 'pick a business type' });
      // an owner's outlets are all one type (see createBusiness)
      if (b.ownerId && await Business.exists({ ownerId: b.ownerId, _id: { $ne: b._id }, type: { $ne: body.type } })) {
        return res.status(400).json({ error: "this owner's other businesses are a different type; all of an owner's businesses share one type" });
      }
      bizChanges.push(`type: ${b.type} → ${body.type}`);
      b.type = body.type;
    }
    let newKind = null;
    if (body.shopKind !== undefined && body.shopKind !== shopKindOf(b)) {
      if (!SHOP_KINDS[body.shopKind]) return res.status(400).json({ error: 'pick a shop kind' });
      bizChanges.push(`shop kind: ${SHOP_KINDS[shopKindOf(b)].label} → ${SHOP_KINDS[body.shopKind].label}`);
      b.shopKind = body.shopKind;
      newKind = body.shopKind;
    }
    if ((body.ownerName !== undefined || body.ownerPhone !== undefined) && !owner) {
      return res.status(400).json({ error: 'this business has no owner account to edit' });
    }
    if (body.ownerName !== undefined) {
      const name = String(body.ownerName ?? '').trim().slice(0, 60);
      if (!name) return res.status(400).json({ error: "enter the owner's name" });
      if (name !== owner.name) { ownerChanges.push(`name: ${owner.name || '—'} → ${name}`); owner.name = name; }
    }
    if (body.ownerPhone !== undefined) {
      const phone = cleanPhone(body.ownerPhone);
      if (String(body.ownerPhone ?? '').replace(/\D/g, '').length < 10 || phone.length !== 10) return res.status(400).json({ error: 'phone must be 10 digits' });
      if (phone !== owner.phone) {
        if (owner.role === 'admin') return res.status(400).json({ error: "an admin account's phone can't be changed here" });
        if (await User.exists({ phone, _id: { $ne: owner._id } })) return res.status(409).json({ error: 'another account already uses this phone' });
        ownerChanges.push(`phone: ${owner.phone} → ${phone}`);
        owner.phone = phone;
      }
    }

    if (bizChanges.length) {
      await b.save();
      if (newKind) await applyShopKindDefaults(b._id, newKind);
      await log(req, 'edit_business', { businessId: b._id, userId: b.ownerId, detail: bizChanges.join('; ').slice(0, 300) });
    }
    if (ownerChanges.length) {
      await owner.save();
      await log(req, 'edit_owner', { businessId: b._id, userId: owner._id, detail: ownerChanges.join('; ').slice(0, 300) });
    }
    res.json({ ok: true, changed: bizChanges.length + ownerChanges.length });
  } catch (err) {
    next(err);
  }
}

// Store QR page: the same links the owner edits in Settings (Business.storePage), plus the
// public link the QR opens. publicIsLocal warns when that link only works on this computer/Wi-Fi.
const storeAnswer = (b, req) => {
  const v = storeView(b, req);
  let host = '';
  try { host = new URL(v.publicUrl).hostname; } catch { /* keep '' */ }
  const local = /^(localhost|127\.|0\.0\.0\.0|10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(host);
  return { ...v, enabled: !!b.addons?.storeQr, publicIsLocal: local };
};

export async function getBusinessStore(req, res, next) {
  try {
    const b = await Business.findById(req.params.id);
    if (!b) return res.status(404).json({ error: 'business not found' });
    await ensureSlug(b);
    res.json(storeAnswer(b, req));
  } catch (err) {
    next(err);
  }
}

// { ...storePage fields, enable?: true }: saves the links and, with enable, switches the add-on on.
export async function saveBusinessStore(req, res, next) {
  try {
    const b = await Business.findById(req.params.id);
    if (!b) return res.status(404).json({ error: 'business not found' });
    const changed = applyStorePage(b, req.body || {});
    const turnOn = req.body?.enable === true && !b.addons?.storeQr;
    if (turnOn) b.set('addons.storeQr', true);
    await ensureSlug(b);
    await b.save();
    if (turnOn) await log(req, 'addon_on', { businessId: b._id, userId: b.ownerId, detail: ADDONS.storeQr });
    if (changed.length) await log(req, 'store_links', { businessId: b._id, userId: b.ownerId, detail: changed.join(', ') });
    res.json(storeAnswer(b, req));
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
}

// Toggle write operations for a business (off = view-only mode when payment is pending)
export async function setBusinessWriteAccess(req, res, next) {
  try {
    if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: 'enabled (boolean) is required' });
    const enabled = req.body.enabled;
    const reason = cleanReason(req.body?.reason) || 'Platform fee pending';
    const b = await Business.findById(req.params.id);
    if (!b) return res.status(404).json({ error: 'business not found' });
    b.writeEnabled = enabled;
    if (enabled) {
      b.readOnlyAt = undefined;
      b.readOnlyReason = undefined;
    } else {
      b.readOnlyAt = new Date();
      b.readOnlyReason = reason;
    }
    await b.save();
    await log(req, enabled ? 'enable_write' : 'disable_write', {
      businessId: b._id,
      userId: b.ownerId,
      detail: enabled ? undefined : reason,
    });
    res.json({ ok: true, writeEnabled: enabled });
  } catch (err) {
    next(err);
  }
}

// Switch paid add-ons on or off for one business: { productQr?, storeQr?, shopInventory?: boolean }.
// Turning one off hides its pages and app access at once; the data (products, links) is kept.
export async function setBusinessAddons(req, res, next) {
  try {
    const changes = Object.entries(req.body || {}).filter(([k, v]) => k in ADDONS && typeof v === 'boolean');
    if (!changes.length) return res.status(400).json({ error: `send at least one of ${Object.keys(ADDONS).join(', ')} as true/false` });
    const b = await Business.findById(req.params.id);
    if (!b) return res.status(404).json({ error: 'business not found' });
    for (const [key, on] of changes) {
      if (!!b.addons?.[key] === on) continue;
      b.set(`addons.${key}`, on);
      await log(req, on ? 'addon_on' : 'addon_off', { businessId: b._id, userId: b.ownerId, detail: ADDONS[key] });
    }
    await b.save();
    res.json({ ok: true, addons: addonFlags(b) });
  } catch (err) {
    next(err);
  }
}

// a private note only admins see (e.g. "paid till Dec by bank transfer")
export async function noteBusiness(req, res, next) {
  try {
    const note = String(req.body?.note ?? '').slice(0, 1000);
    const b = await Business.findByIdAndUpdate(req.params.id, { adminNote: note }, { new: true });
    if (!b) return res.status(404).json({ error: 'business not found' });
    await log(req, 'note_business', { businessId: b._id, detail: note.slice(0, 200) });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
}

// Every account, with what it owns; staff-only accounts own nothing
export async function listOwners(req, res, next) {
  try {
    const [users, owned] = await Promise.all([
      User.find().select('name phone role').sort({ _id: -1 }),
      Business.aggregate([{ $group: {
        _id: '$ownerId',
        businesses: { $sum: 1 },
        suspended: { $sum: { $cond: [{ $eq: ['$status', 'suspended'] }, 1, 0] } },
        readOnly: { $sum: { $cond: [{ $eq: ['$writeEnabled', false] }, 1, 0] } },
        names: { $push: '$name' },
      } }]),
    ]);
    const byOwner = new Map(owned.map((o) => [String(o._id), o]));
    const q = String(req.query.q || '').trim().toLowerCase();
    res.json(users
      .map((u) => {
        const o = byOwner.get(String(u._id));
        return {
          _id: u._id, name: u.name, phone: u.phone, role: u.role || 'user', joinedAt: createdAt(u),
          businesses: o?.businesses || 0, suspended: o?.suspended || 0, readOnly: o?.readOnly || 0, businessNames: o?.names || [],
        };
      })
      .filter((u) => !q || [u.name, u.phone, ...u.businessNames].some((v) => String(v || '').toLowerCase().includes(q))));
  } catch (err) {
    next(err);
  }
}

// The only way a business owner gets an account: the admin makes it with the first business,
// and shares the phone + temporary password. { name, phone, businessName, type, addons? }
export async function createOwnerAccount(req, res, next) {
  try {
    const b = req.body || {};
    const name = String(b.name ?? '').trim().slice(0, 60);
    const phone = cleanPhone(b.phone);
    const businessName = String(b.businessName ?? '').trim().slice(0, 80);
    if (!name) return res.status(400).json({ error: "enter the owner's name" });
    if (String(b.phone ?? '').replace(/\D/g, '').length < 10 || phone.length !== 10) return res.status(400).json({ error: 'phone must be 10 digits' });
    if (!businessName) return res.status(400).json({ error: 'enter the business name' });
    if (!TYPES.includes(b.type)) return res.status(400).json({ error: 'pick a business type' });
    const shopKind = b.shopKind == null || b.shopKind === '' ? 'general' : b.shopKind;
    if (!SHOP_KINDS[shopKind]) return res.status(400).json({ error: 'pick a shop kind' });
    if (await User.exists({ phone })) return res.status(409).json({ error: 'an account with this phone already exists — reset its password instead' });
    const { user, tempPassword } = await createAccount({ name, phone });
    const addons = Object.fromEntries(Object.keys(ADDONS).map((k) => [k, b.addons?.[k] === true]));
    const business = await Business.create({ ownerId: user._id, name: businessName, type: b.type, attendanceEnabled: attendanceDefault(b.type), addons, shopKind });
    await applyShopKindDefaults(business._id, shopKind);
    await log(req, 'create_account', { userId: user._id, businessId: business._id, detail: `${businessName} (${b.type}${addons.shopInventory ? `, ${SHOP_KINDS[shopKind].label}` : ''})` });
    for (const [k, on] of Object.entries(addons)) if (on) await log(req, 'addon_on', { businessId: business._id, userId: user._id, detail: ADDONS[k] });
    res.status(201).json({ owner: { _id: user._id, name: user.name, phone: user.phone }, business: { _id: business._id, name: business.name, type: business.type, shopKind }, tempPassword });
  } catch (err) {
    next(err);
  }
}

// Pause or resume every business an owner has, in one go
export async function suspendOwner(req, res, next) {
  try {
    const reason = cleanReason(req.body?.reason);
    if (reason.length < 3) return res.status(400).json({ error: 'give a reason: the owner will see it' });
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'owner not found' });
    if (user.role === 'admin') return res.status(400).json({ error: "admins can't be paused" });
    const r = await Business.updateMany({ ownerId: user._id, status: { $ne: 'suspended' } },
      { status: 'suspended', suspendedAt: new Date(), suspendedReason: reason });
    await log(req, 'suspend_owner', { userId: user._id, detail: `${reason} (${r.modifiedCount} business${r.modifiedCount === 1 ? '' : 'es'})` });
    res.json({ ok: true, paused: r.modifiedCount });
  } catch (err) {
    next(err);
  }
}

export async function resumeOwner(req, res, next) {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'owner not found' });
    const r = await Business.updateMany({ ownerId: user._id, status: 'suspended' },
      { status: 'active', $unset: { suspendedAt: 1, suspendedReason: 1 } });
    await log(req, 'resume_owner', { userId: user._id, detail: `${r.modifiedCount} business${r.modifiedCount === 1 ? '' : 'es'}` });
    res.json({ ok: true, resumed: r.modifiedCount });
  } catch (err) {
    next(err);
  }
}

export async function setOwnerWriteAccess(req, res, next) {
  try {
    if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: 'enabled (boolean) is required' });
    const enabled = req.body.enabled;
    const reason = cleanReason(req.body?.reason) || 'Platform fee pending';
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'owner not found' });
    if (user.role === 'admin') return res.status(400).json({ error: "admins can't be restricted" });
    const update = enabled
      ? { writeEnabled: true, $unset: { readOnlyAt: 1, readOnlyReason: 1 } }
      : { writeEnabled: false, readOnlyAt: new Date(), readOnlyReason: reason };
    const r = await Business.updateMany({ ownerId: user._id }, update);
    await log(req, enabled ? 'enable_owner_write' : 'disable_owner_write', {
      userId: user._id,
      detail: `${enabled ? 'Enabled' : reason} (${r.modifiedCount} business${r.modifiedCount === 1 ? '' : 'es'})`,
    });
    res.json({ ok: true, updated: r.modifiedCount, writeEnabled: enabled });
  } catch (err) {
    next(err);
  }
}

// There's no self-service reset, so support does it: a one-time password shown to the admin once
export async function resetPassword(req, res, next) {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'account not found' });
    if (user.role === 'admin') return res.status(400).json({ error: "admin passwords can't be reset here" });
    // The admin may type the new password; otherwise a temporary one is made up.
    const typed = req.body?.password;
    if (typed !== undefined && (typeof typed !== 'string' || typed.length < 6 || typed.length > 100)) {
      return res.status(400).json({ error: 'password must be 6 to 100 characters' });
    }
    const password = typed ?? crypto.randomBytes(6).toString('base64url').replace(/[-_]/g, 'x').slice(0, 8);
    // A made-up password is always temporary; a typed one is unless the admin says otherwise.
    const mustChange = typed === undefined || req.body?.mustChange !== false;
    user.passwordHash = await bcrypt.hash(password, 10);
    user.mustChangePassword = mustChange; // true: they pick their own at the next sign-in
    await user.save();
    await log(req, 'reset_password', { userId: user._id, detail: typed === undefined ? 'temporary password' : `set by admin${mustChange ? ', change at next login' : ''}` });
    res.json({ tempPassword: password, mustChangePassword: mustChange });
  } catch (err) {
    next(err);
  }
}

export async function getLog(req, res, next) {
  try {
    const logs = await AdminLog.find().sort('-at').limit(200)
      .populate('adminId', 'name phone').populate('businessId', 'name').populate('userId', 'name phone');
    res.json(logs.map((l) => ({
      _id: l._id, action: l.action, detail: l.detail, at: l.at,
      admin: l.adminId?.name || l.adminId?.phone,
      business: l.businessId?.name || null,
      owner: l.userId ? (l.userId.name || l.userId.phone) : null,
    })));
  } catch (err) {
    next(err);
  }
}
