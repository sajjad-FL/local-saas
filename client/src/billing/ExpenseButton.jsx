import { lazy, Suspense, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { can, ADD } from '../api.js';
import { useBiz } from '../contexts.js';

// The form is the one on the Money page; it loads only when it is opened.
const AddExpense = lazy(() => import('../pages/MoneyReport.jsx').then((m) => ({ default: m.AddExpense })));

/** "Add expense" for the shop pages. The amount shows in Shop reports. */
export default function ExpenseButton({ className = 'btn-secondary', onSaved, children = 'Add expense' }) {
  const biz = useBiz();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  if (!can(biz, ADD)) return null; // see-only staff
  const saved = () => {
    setOpen(false);
    for (const key of ['qv-report', 'report', 'expenses', 'dashboard']) queryClient.invalidateQueries({ queryKey: [key, biz._id] });
    onSaved?.();
  };
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>{children}</button>
      {open && <Suspense fallback={null}><AddExpense biz={biz} onClose={() => setOpen(false)} onSaved={saved} /></Suspense>}
    </>
  );
}
