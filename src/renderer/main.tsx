import { createRoot } from 'react-dom/client';
import { App } from './App';
import { connect } from './api';
import './styles.css';

const root = createRoot(document.getElementById('root')!);
connect().then(() => root.render(<App />), (error) => root.render(<p style={{ padding: 40 }}>HomerClips n’a pas pu démarrer : {String(error)}</p>));
