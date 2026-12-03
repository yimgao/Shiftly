import { createContext, useMemo, useState, type ReactNode } from 'react';
import { isBlankQuery } from './searchUtils';

export type SearchValue = {
  query: string;
  setQuery: (q: string) => void;
  /** True when the query is empty or whitespace-only (nothing to filter by). */
  isEmpty: boolean;
  clear: () => void;
};

export const SearchContext = createContext<SearchValue | null>(null);

export function SearchProvider({ children }: { children: ReactNode }) {
  const [query, setQuery] = useState('');

  const value = useMemo<SearchValue>(
    () => ({
      query,
      setQuery,
      isEmpty: isBlankQuery(query),
      clear: () => setQuery(''),
    }),
    [query]
  );

  return <SearchContext.Provider value={value}>{children}</SearchContext.Provider>;
}
