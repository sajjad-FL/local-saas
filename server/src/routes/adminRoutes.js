import { Router } from 'express';
import {
  getStats, listBusinesses, getBusinessDetail, editBusiness, getBusinessStore, saveBusinessStore, suspendBusiness, resumeBusiness, noteBusiness, setBusinessAddons,
  setBusinessWriteAccess, listOwners, createOwnerAccount, suspendOwner, resumeOwner, setOwnerWriteAccess, resetPassword, getLog,
} from '../controllers/adminController.js';

// Mounted behind requireAuth + requireAdmin in index.js
export const adminRoutes = Router();

adminRoutes.get('/stats', getStats);
adminRoutes.get('/businesses', listBusinesses);
adminRoutes.get('/businesses/:id', getBusinessDetail);
adminRoutes.patch('/businesses/:id', editBusiness);
adminRoutes.get('/businesses/:id/store', getBusinessStore);
adminRoutes.put('/businesses/:id/store', saveBusinessStore);
adminRoutes.post('/businesses/:id/suspend', suspendBusiness);
adminRoutes.post('/businesses/:id/resume', resumeBusiness);
adminRoutes.post('/businesses/:id/write', setBusinessWriteAccess);
adminRoutes.put('/businesses/:id/note', noteBusiness);
adminRoutes.post('/businesses/:id/addons', setBusinessAddons);
adminRoutes.get('/owners', listOwners);
adminRoutes.post('/owners', createOwnerAccount);
adminRoutes.post('/owners/:id/suspend', suspendOwner);
adminRoutes.post('/owners/:id/resume', resumeOwner);
adminRoutes.post('/owners/:id/write', setOwnerWriteAccess);
adminRoutes.post('/owners/:id/reset-password', resetPassword);
adminRoutes.get('/log', getLog);

export default adminRoutes;
