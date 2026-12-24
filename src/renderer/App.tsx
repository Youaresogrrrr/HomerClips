import { Bell, Cloud, CloudOff, Clapperboard, Crosshair, Film, FolderOpen, Gamepad2, House, Mic, MicOff, PanelLeftClose, PanelLeftOpen, Radar, Scissors, Search, Settings2, Sparkles, UserRound, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import logo from '../../brand/logo.svg';
import mark from '../../brand/symbol.svg';
import { act, ago, saveSettings, useStore } from './api';
import { Player } from './components/clips';
import { below, Menu, Status, Toasts, ToneIcon, type Anchor } from './components/ui';
import { UpdatePrompt } from './components/update';
import { NavContext, useNav, type Page, type Route } from './nav';
import { Ai } from './pages/Ai';
import { AutoClip } from './pages/AutoClip';
import { CloudPage } from './pages/CloudPage';
import { CrosshairPage } from './pages/CrosshairPage';
import { Editor } from './pages/Editor';
import { Games } from './pages/Games';
import { Home } from './pages/Home';
import { LibraryPage } from './pages/LibraryPage';
import { SettingsPage } from './pages/SettingsPage';

const NAV: ([Page, string, LucideIcon] | string)[] = [
  ['home', 'Accueil', House],
  'Vidéos', ['clips', 'Mes Clips', Film], ['recordings', 'Enregistrements', Clapperboard], ['editor', 'Éditeur vidéo', Scissors],
  'Automatique',  ['autoclip', 'Auto Clipping', Radar], ['ai', 'Intelligence artificielle', Sparkles], ['cloud', 'Cloud', Cloud],
  'Configuration',  ['games', 'Mes Jeux', Gamepad2], ['crosshair', 'Viseur', Crosshair], ['settings', 'Paramètres', Settings2],
];

export function App() {
  const [route, setRoute] = useState<Route>({ page: 'home' });
  const [query, setQuery] = useState('');
  const [playing, setPlaying] = useState<string | null>(null);
  const { ui } = useStore('settings');
  const go = useCallback((next: Route) => { setPlaying(null); if (next.page !== 'clips' && next.page !== 'recordings') setQuery(''); setRoute(next); }, []);
  const nav = useMemo(() => ({ route, go, play: setPlaying, query, setQuery }), [route, go, query]);
  const collapsed = ui.sidebarCollapsed;
  return (
    <NavContext.Provider value={nav}>
      <div className={`shell ${collapsed ? 'collapsed' : ''}`}>
        <aside className="side">
          <div className="brand"><img src={collapsed ? mark : logo} alt="HomerClips" /></div>
          <nav className="nav" aria-label="Navigation principale">
            {NAV.map((entry, i) => {
              if (typeof entry === 'string') return <h2 key={i}>{entry}</h2>;
              const [page, label, Icon] = entry;
              return <button key={page} title={collapsed ? label : undefined} aria-label={label} aria-current={route.page === page ? 'page' : undefined} onClick={() => go({ page })}><Icon size={18} /><span>{label}</span></button>;
            })}
          </nav>
          <button className="fold" aria-label={collapsed ? 'Agrandir le menu' : 'Réduire le menu'} onClick={() => saveSettings({ ui: { sidebarCollapsed: !collapsed } })}>
            {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}<span>Réduire</span>
          </button>
        </aside>
        <TopBar />
        {route.page === 'editor' ? <main className="page fixed" key="editor"><Editor /></main> : (
          <main className="page" key={route.page}><div className="inner">
            {route.page === 'home' && <Home />}
            {route.page === 'clips' && <LibraryPage type="clip" />}
            {route.page === 'recordings' && <LibraryPage type="recording" />}
            {route.page === 'autoclip' && <AutoClip />}
            {route.page === 'ai' && <Ai />}
            {route.page === 'cloud' && <CloudPage />}
            {route.page === 'games' && <Games />}
            {route.page === 'crosshair' && <CrosshairPage />}
            {route.page === 'settings' && <SettingsPage />}
          </div></main>
        )}
      </div>
      {playing && <Player id={playing} close={() => setPlaying(null)} />}
      <Toasts />
    </NavContext.Provider>
  );
}

function TopBar() {
  const { go, route, query, setQuery } = useNav();
  const state = useStore('state');
  const settings = useStore('settings');
  const notices = useStore('notices');
  const [open, setOpen] = useState<{ name: 'capture' | 'cloud' | 'notices' | 'profile'; at: Anchor } | null>(null);
  const [seen, setSeen] = useState(Date.now());
  const search = useRef<HTMLInputElement>(null);
  const close = useCallback(() => setOpen(null), []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.ctrlKey && e.key === 'f') { e.preventDefault(); search.current?.focus(); search.current?.select(); } };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);
  const label = state.recording ? 'Enregistrement' : state.status === 'active' ? `Replay · ${state.target === 'game' ? state.game?.name : 'Bureau'}` : state.status === 'paused' ? 'En pause' : state.status === 'starting' ? 'Démarrage' : state.status === 'error' ? 'Erreur de capture' : 'En attente d’un jeu';
  const tone = state.recording ? 'rec' : state.status === 'active' ? 'yellow' : state.status === 'error' ? 'red' : '';
  const micOn = settings.audio.mic;
  return (
    <header className="top">
      <label className="search"><Search size={16} />
        <input ref={search} type="search" placeholder="Rechercher une vidéo ou un jeu" aria-label="Rechercher" value={query} onChange={(e) => {
          setQuery(e.target.value);
          if (e.target.value && route.page !== 'clips' && route.page !== 'recordings') { const q = e.target.value; go({ page: 'clips' }); setQuery(q); }
        }} />{!query && <kbd>Ctrl F</kbd>}
      </label>
      <div className="space" />
      <UpdatePrompt />
      <button className="capture-chip" onClick={(e) => setOpen({ name: 'capture', at: below(e) })}><i className={`dot ${tone}`} /><span>{label}</span></button>
      <button className={`icon-btn ${micOn ? 'on' : ''}`} aria-pressed={micOn} aria-label={micOn ? 'Couper le microphone' : 'Activer le microphone'} title={`${micOn ? 'Microphone activé' : 'Microphone coupé'} (${settings.hotkeys.toggleMic})`} onClick={() => saveSettings({ audio: { mic: !micOn } })}>{micOn ? <Mic size={18} /> : <MicOff size={18} />}</button>
      <button className="icon-btn" aria-label="Cloud" title="Cloud" onClick={(e) => setOpen({ name: 'cloud', at: below(e) })}><CloudOff size={18} /></button>
      <button className="icon-btn" aria-label="Notifications" title="Notifications" onClick={(e) => { setOpen({ name: 'notices', at: below(e) }); setSeen(Date.now()); }}><Bell size={18} />{notices[0]?.at > seen && <i className="count" />}</button>
      <button className="icon-btn" aria-label="Profil" title={settings.general.displayName} onClick={(e) => setOpen({ name: 'profile', at: below(e) })}><UserRound size={18} /></button>

      {open?.name === 'capture' && <Menu at={open.at} close={close} className="panel"><div className="stack">
        <Status tone={tone}>{label}</Status>
        {state.error && <p className="small tone-error">{state.error}</p>}
        <p className="muted small">{state.status === 'active' ? `${state.width} × ${state.height}, ${state.fps} i/s, ${state.bufferSeconds} s en mémoire.` : 'Lancez un jeu : HomerClips le reconnaît et active le Replay tout seul.'}</p>
      </div><button className="btn" onClick={() => go({ page: 'settings', section: 'capture' })}>Réglages de capture</button></Menu>}
      {open?.name === 'cloud' && <Menu at={open.at} close={close} className="panel"><Status tone="">Cloud non connecté</Status><p className="muted small" style={{ marginTop: 8 }}>Vos vidéos restent sur ce PC. Aucun service en ligne n’est configuré.</p><button className="btn" onClick={() => go({ page: 'cloud' })}>En savoir plus</button></Menu>}
      {open?.name === 'notices' && <Menu at={open.at} close={close} className="panel">
        {notices.length ? <div className="stack" style={{ maxHeight: 380, overflow: 'auto' }}>{notices.slice(0, 20).map((n) => <div className="row" style={{ alignItems: 'flex-start' }} key={n.id}><ToneIcon tone={n.tone} /><div className="grow"><h3>{n.title}</h3><p className="muted small">{n.body ? `${n.body} · ` : ''}{ago(n.at)}</p></div></div>)}</div> : <p className="muted">Aucune notification.</p>}
        {notices.length > 0 && <button className="btn" onClick={() => act('notices:clear')}>Tout effacer</button>}
      </Menu>}
      {open?.name === 'profile' && <Menu at={open.at} close={close}>
        <p className="muted small" style={{ padding: '6px 10px' }}>{settings.general.displayName} · profil local</p><hr />
        <button onClick={() => go({ page: 'settings', section: 'general' })}><Settings2 size={16} />Modifier le profil</button>
        <button onClick={() => act('storage:open')}><FolderOpen size={16} />Ouvrir le dossier des vidéos</button>
      </Menu>}
    </header>
  );
}
