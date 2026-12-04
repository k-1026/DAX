"use client";
import { createContext, useContext, useState } from "react";

type JjiksVisibility = { hidden: boolean; hide: () => void; restore: () => void };
const VisibilityContext = createContext<JjiksVisibility | null>(null);

export function JjiksVisibilityProvider({ children }: { children: React.ReactNode }) {
  const [hidden, setHidden] = useState(false);
  return <VisibilityContext.Provider value={{ hidden, hide: () => setHidden(true), restore: () => setHidden(false) }}>{children}</VisibilityContext.Provider>;
}

export function useJjiksVisibility() {
  const visibility = useContext(VisibilityContext);
  if (!visibility) throw new Error("JjiksVisibilityProvider is required");
  return visibility;
}

export function JjiksRestoreButton() {
  const { hidden, restore } = useJjiksVisibility();
  if (!hidden) return null;
  return <button type="button" onClick={restore} className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-accent/30 bg-accent-soft/40 px-3 py-1 text-xs font-medium text-accent hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"><span aria-hidden="true" className="text-base leading-none">🐭</span>찍스 다시 보기</button>;
}
