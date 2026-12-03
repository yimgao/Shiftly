import { useContext } from 'react';
import { SearchContext, type SearchValue } from './search';

/**
 * Reads the dashboard-wide search query. Requires a <SearchProvider> ancestor.
 */
export function useSearch(): SearchValue {
  const ctx = useContext(SearchContext);
  if (!ctx) {
    throw new Error('useSearch must be used inside a <SearchProvider>');
  }
  return ctx;
}
