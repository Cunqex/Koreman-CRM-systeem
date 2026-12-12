import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useSession } from '@/features/auth/SessionProvider';
import type { LineConfig } from './pricing';

export type CartLine = LineConfig & { key: string };

type CartState = {
  lines: CartLine[];
  add: (line: LineConfig) => void;
  update: (key: string, line: LineConfig) => void;
  remove: (key: string) => void;
  clear: () => void;
};

const CartContext = createContext<CartState | null>(null);

// De winkelmand is een gemak per gebruiker in deze browser; de bestelling zelf
// staat pas vast als hij is geplaatst.
function storageKey(userId: string | undefined) {
  return `koreman-cart:${userId ?? 'anon'}`;
}

function read(userId: string | undefined): CartLine[] {
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    const parsed = raw ? (JSON.parse(raw) as CartLine[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function write(userId: string | undefined, lines: CartLine[]) {
  try {
    window.localStorage.setItem(storageKey(userId), JSON.stringify(lines));
  } catch {
    // geen opslag beschikbaar: de mand blijft alleen in het geheugen
  }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const { profile } = useSession();
  const userId = profile?.id;
  const [lines, setLines] = useState<CartLine[]>(() => read(userId));

  useEffect(() => {
    setLines(read(userId));
  }, [userId]);

  const persist = useCallback(
    (next: CartLine[]) => {
      setLines(next);
      write(userId, next);
    },
    [userId],
  );

  const value = useMemo<CartState>(
    () => ({
      lines,
      add: (line) => persist([...lines, { ...line, key: crypto.randomUUID() }]),
      update: (key, line) => persist(lines.map((l) => (l.key === key ? { ...line, key } : l))),
      remove: (key) => persist(lines.filter((l) => l.key !== key)),
      clear: () => persist([]),
    }),
    [lines, persist],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart moet binnen CartProvider staan');
  return ctx;
}
