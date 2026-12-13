import { Router } from 'express';
import { resolveBizParam } from '../middlewares/authMiddleware.js';
import {
  getBusinesses,
  getBusinessSummary,
  createBusiness,
  updateBusiness,
  deleteBusiness,
  clearBusinessData,
  getStaff,
  addStaff,
  removeStaff,
} from '../controllers/businessController.js';
import { getGroups, createGroup, renameGroup, deleteGroup, addFloor, renameFloor, deleteFloor } from '../controllers/groupController.js';
import { getPlans, createPlan, updatePlan } from '../controllers/planController.js';
import { getRooms, createRoom, updateRoom, deleteRoom } from '../controllers/roomController.js';
import { getMembers, createMember } from '../controllers/memberController.js';
import { getDashboardData } from '../controllers/dashboardController.js';
import { getReport } from '../controllers/reportController.js';
import { getAttendanceDay, markAttendance, markAllPresent, checkinLink, importAttendance, getNotComing } from '../controllers/attendanceController.js';
import { getExpenses, createExpense, deleteExpense } from '../controllers/expenseController.js';
import { getCatalogue, createCatalogueItem, updateCatalogueItem, deleteCatalogueItem, getSales, exportSalesCsv } from '../controllers/catalogueController.js';
import { getEnquiries, createEnquiry, updateEnquiry, deleteEnquiry } from '../controllers/enquiryController.js';
import { productRoutes } from '../addons/productRoutes.js';
import { storeRoutes } from '../addons/storeRoutes.js';
import { inventoryRoutes } from '../addons/inventoryRoutes.js';
import { exportPaymentsCsv, exportBalancesCsv, exportDuesCsv, exportExpensesCsv, exportBackupJson } from '../controllers/exportController.js';

export const businessRoutes = Router();

businessRoutes.param('bizId', resolveBizParam);

// Businesses
businessRoutes.get('/', getBusinesses);
businessRoutes.get('/summary', getBusinessSummary);
businessRoutes.post('/', createBusiness);
businessRoutes.patch('/:bizId', updateBusiness);
businessRoutes.delete('/:bizId', deleteBusiness);
businessRoutes.post('/:bizId/clear-data', clearBusinessData);

// Staff
businessRoutes.get('/:bizId/staff', getStaff);
businessRoutes.post('/:bizId/staff', addStaff);
businessRoutes.delete('/:bizId/staff/:userId', removeStaff);

// Groups
businessRoutes.get('/:bizId/groups', getGroups);
businessRoutes.post('/:bizId/groups', createGroup);
businessRoutes.patch('/:bizId/groups/:groupId', renameGroup);
businessRoutes.delete('/:bizId/groups/:groupId', deleteGroup);
businessRoutes.post('/:bizId/groups/:groupId/floors', addFloor); // hostel floors
businessRoutes.patch('/:bizId/groups/:groupId/floors/:floorId', renameFloor);
businessRoutes.delete('/:bizId/groups/:groupId/floors/:floorId', deleteFloor);

// Plans
businessRoutes.get('/:bizId/plans', getPlans);
businessRoutes.post('/:bizId/plans', createPlan);
businessRoutes.patch('/:bizId/plans/:planId', updatePlan);

// Rooms
businessRoutes.get('/:bizId/rooms', getRooms);
businessRoutes.post('/:bizId/rooms', createRoom);
businessRoutes.patch('/:bizId/rooms/:roomId', updateRoom);
businessRoutes.delete('/:bizId/rooms/:roomId', deleteRoom);

// Members (collection level)
businessRoutes.get('/:bizId/members', getMembers);
businessRoutes.post('/:bizId/members', createMember);

// Dashboard
businessRoutes.get('/:bizId/dashboard', getDashboardData);

// Attendance (staff marking) and the gym check-in QR
businessRoutes.get('/:bizId/attendance', getAttendanceDay);
businessRoutes.put('/:bizId/attendance', markAttendance);
businessRoutes.post('/:bizId/attendance/all-present', markAllPresent);
businessRoutes.post('/:bizId/checkin-link', checkinLink);
businessRoutes.post('/:bizId/attendance/import', importAttendance); // biometric machine export
businessRoutes.get('/:bizId/attendance/not-coming', getNotComing);

// Money report (any period) and expenses
businessRoutes.get('/:bizId/report', getReport);
businessRoutes.get('/:bizId/expenses', getExpenses);
businessRoutes.post('/:bizId/expenses', createExpense);
businessRoutes.delete('/:bizId/expenses/:expenseId', deleteExpense);

// Catalogue: PT packs, services and products, charged once
businessRoutes.get('/:bizId/catalogue', getCatalogue);
businessRoutes.post('/:bizId/catalogue', createCatalogueItem);
businessRoutes.patch('/:bizId/catalogue/:itemId', updateCatalogueItem);
businessRoutes.delete('/:bizId/catalogue/:itemId', deleteCatalogueItem);
businessRoutes.get('/:bizId/sales', getSales);
businessRoutes.get('/:bizId/export/sales.csv', exportSalesCsv);

// Enquiries: people who asked about joining
businessRoutes.get('/:bizId/enquiries', getEnquiries);
businessRoutes.post('/:bizId/enquiries', createEnquiry);
businessRoutes.patch('/:bizId/enquiries/:enquiryId', updateEnquiry);
businessRoutes.delete('/:bizId/enquiries/:enquiryId', deleteEnquiry);

// CSV Exports
businessRoutes.get('/:bizId/export/payments.csv', exportPaymentsCsv);
businessRoutes.get('/:bizId/export/balances.csv', exportBalancesCsv);
businessRoutes.get('/:bizId/export/dues.csv', exportDuesCsv);
businessRoutes.get('/:bizId/export/expenses.csv', exportExpensesCsv);
businessRoutes.get('/:bizId/export/backup.json', exportBackupJson);


// Add-ons (switched on per business by the platform admin)
businessRoutes.use('/:bizId/elqivo', productRoutes); // Product QR: the ELQIVO app
businessRoutes.use('/:bizId/store', storeRoutes);    // Store QR: public page with review/social links
businessRoutes.use('/:bizId/inventory', inventoryRoutes); // Shop inventory: the QEVION app

export default businessRoutes;
