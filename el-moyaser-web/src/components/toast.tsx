'use client';
import { useEffect, useState } from 'react';

type Kind = 'success' | 'error' | 'info';
interface Item { id: number; kind: Kind; text: string }

let push: ((kind: Kind, text: string) => void) | null = null;
let seq = 0;

export const toast = {
  success: (text: string) => push?.('success', text),
  error: (text: string) => push?.('error', text),
  info: (text: string) => push?.('info', text)
};

/** Live region so screen readers announce results */
export function Toaster() {
  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => {
    push = (kind, text) => {
      const id = ++seq;
      setItems((l) => [...l, { id, kind, text }]);
      setTimeout(() => setItems((l) => l.filter((i) => i.id !== id)), kind === 'error' ? 7000 : 4000);
    };
    return () => { push = null; };
  }, []);
  const color: Record<Kind, string> = { success: 'border-s-success', error: 'border-s-danger', info: 'border-s-info' };
  return (
    <div aria-live="polite" role="status" className="no-print pointer-events-none fixed bottom-4 end-4 z-[100] flex w-[min(92vw,380px)] flex-col gap-2">
      {items.map((i) => (
        <div key={i.id} className={`pointer-events-auto card border-s-4 px-4 py-3 text-sm font-semibold ${color[i.kind]}`}>{i.text}</div>
      ))}
    </div>
  );
}
