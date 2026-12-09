// Navigation from inside an open sheet: the sheet's history entry is removed first, so back from the
// next page does not land on a duplicate, and a `replace` replaces the page itself.
import { useNavigate, type NavigateOptions, type To } from 'react-router';
import { leaveSheet } from './sheetHistory.ts';

export function useSheetNavigate(): (to: To, options?: NavigateOptions) => void {
  const navigate = useNavigate();
  return (to, options) => {
    void leaveSheet().then(() => navigate(to, options));
  };
}
