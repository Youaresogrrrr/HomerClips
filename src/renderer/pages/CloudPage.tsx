import { CloudOff, FolderOpen, HardDrive } from 'lucide-react';
import { act, bytes, useStore } from '../api';
import { Bar, Empty } from '../components/ui';

export function CloudPage() {
  const info = useStore('info');
  const { storage } = useStore('settings');
  return <>
    <div className="head"><div><h1>Cloud</h1><p>La sauvegarde en ligne n’est pas encore disponible dans HomerClips.</p></div></div>
    <Empty icon={CloudOff} title="Aucun service connecté">Il faut un serveur et un compte HomerClips pour envoyer des vidéos en ligne. Tant qu’ils n’existent pas, rien ne quitte ce PC.</Empty>
    <section className="card stack"><div className="spread"><div className="row grow"><HardDrive size={20} className="tone-info" /><div className="grow"><h2>Stockage sur ce PC</h2><p className="muted cut">{storage.folder}</p></div></div><button className="btn" onClick={() => act('storage:open')}><FolderOpen size={16} />Ouvrir le dossier</button></div>
      <Bar calm value={1 - info.diskFree / info.diskTotal} /><p className="muted small">{bytes(info.libraryBytes)} de vidéos HomerClips, {bytes(info.diskFree)} libres sur {bytes(info.diskTotal)}.</p></section>
  </>;
}
