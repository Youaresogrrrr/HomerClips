import { Download } from 'lucide-react';
import { useEffect, useState } from 'react';
import mark from '../../../brand/symbol.svg';
import { call, useStore } from '../api';
import { Bar, Modal } from './ui';

/** Button of the top bar, plus a window shown once per version when HomerClips is open. */
export function UpdatePrompt() {
  const update = useStore('update');
  const recording = !!useStore('state').recording;
  const { version: current } = useStore('info');
  const [closed, setClosed] = useState<string | null>(null);
  const [asked, setAsked] = useState(false);
  const ready = update.status === 'ready';
  const known = ready || update.status === 'downloading';
  // Asked before the end of the download: installs as soon as it is there.
  useEffect(() => { if (asked && ready) call('update:install').catch(() => setAsked(false)); }, [asked, ready]);
  useEffect(() => { if (!known) setAsked(false); }, [known]);
  if (!known) return null;
  const version = update.version!;
  const percent = update.percent ?? 0;
  const label = !asked ? 'Mettre à jour' : ready ? 'Installation…' : `Téléchargement ${percent} %`;
  return <>
    <button className="btn primary" title={`HomerClips ${version} est disponible`} onClick={() => setClosed(null)}><Download size={16} />{label}</button>
    {closed !== version && !(recording && !asked) && <Modal label="Mise à jour disponible" className="update" close={() => setClosed(version)}>
      <img src={mark} alt="" />
      <div><h2>HomerClips {version} est disponible</h2><p className="muted">Vous avez la version {current}. HomerClips se ferme pendant l’installation, environ une minute, puis se rouvre tout seul. Vos vidéos et vos réglages sont conservés.</p></div>
      {!ready && <div className="stack" style={{ gap: 8 }}><Bar value={percent / 100} /><p className="muted small">{asked ? `Téléchargement : ${percent} %. L’installation suivra toute seule.` : `Téléchargement : ${percent} %`}</p></div>}
      <div className="row"><button className="btn" onClick={() => setClosed(version)}>Plus tard</button><button className="btn primary" autoFocus disabled={asked} onClick={() => setAsked(true)}><Download size={16} />{asked ? label : 'Mettre à jour maintenant'}</button></div>
      <p className="muted small">« Plus tard » l’installe quand vous quitterez HomerClips.</p>
    </Modal>}
  </>;
}
