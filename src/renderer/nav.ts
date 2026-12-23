import { createContext, useContext } from 'react';

export type Page = 'home' | 'clips' | 'recordings' | 'editor' | 'autoclip' | 'ai' | 'cloud' | 'games' | 'crosshair' | 'settings';
export interface Route { page: Page; itemId?: string; section?: string; game?: string }
export interface Nav { route: Route; go: (route: Route) => void; play: (id: string) => void; query: string; setQuery: (q: string) => void }
export const NavContext = createContext<Nav>(null!);
export const useNav = () => useContext(NavContext);
