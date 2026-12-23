// Kept out of App.jsx on purpose: when App.jsx changes, hot reload re-runs it, and a
// context created there would be a new object that already-loaded pages don't see
// (they'd get null). Contexts that live here stay the same object.
import { createContext, useContext } from 'react';

export const BizContext = createContext(null);
export const useBiz = () => useContext(BizContext);

export const ThemeContext = createContext(null);
export const useTheme = () => useContext(ThemeContext);

/** Colour themes of the signed-in app: the colours are in themes.css, the choice is made in Settings. */
export const COLORS = [
  { key: 'blue', label: 'Blue', swatch: '#1F5FBF' },
  { key: 'teal', label: 'Teal', swatch: '#0F6B5C' },
  { key: 'plum', label: 'Plum', swatch: '#7B2D5E' },
  { key: 'bronze', label: 'Bronze', swatch: '#A8600A' },
];
export const savedColor = () => {
  let key = null;
  try { key = localStorage.getItem('color'); } catch { /* private mode */ }
  return COLORS.some((c) => c.key === key) ? key : 'blue';
};
