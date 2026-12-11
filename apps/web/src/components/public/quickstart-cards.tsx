'use client';

import { useEffect, useRef, type ReactNode } from 'react';

export function QuickstartCards({ children }: { children: ReactNode }) {
  const grid = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function openLinkedCard() {
      const id = window.location.hash.slice(1);
      const card = document.getElementById(id);
      if (card instanceof HTMLDetailsElement && grid.current?.contains(card)) {
        card.open = true;
        card.scrollIntoView({ block: 'start' });
      }
    }

    openLinkedCard();
    window.addEventListener('hashchange', openLinkedCard);
    return () => window.removeEventListener('hashchange', openLinkedCard);
  }, []);

  return <div ref={grid} className="grid grid-cols-1 gap-3">{children}</div>;
}
