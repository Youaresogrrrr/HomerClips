import { contextBridge, ipcRenderer } from 'electron';

const REQUESTS = /^(state|settings|system|library|capture|overlay|games|detections|jobs|media|notices|storage|update):[a-z]+$/;
const EVENTS = new Set(['state', 'settings', 'library', 'jobs', 'detections', 'notices', 'toast', 'levels', 'games', 'apps', 'update', 'overlay', 'crosshair', 'sound', 'audio:config']);

contextBridge.exposeInMainWorld('hc', {
  call: (name: string, ...args: unknown[]) => (REQUESTS.test(name) ? ipcRenderer.invoke(name, ...args) : Promise.reject(new Error('Demande inconnue'))),
  on: (name: string, listener: (data: unknown) => void) => {
    if (!EVENTS.has(name)) return () => {};
    const handler = (_event: unknown, data: unknown) => listener(data);
    ipcRenderer.on(name, handler);
    return () => ipcRenderer.off(name, handler);
  },
  audio: {
    pcm: (id: string, data: ArrayBuffer) => ipcRenderer.send('audio:pcm', id, data),
    status: (status: unknown) => ipcRenderer.send('audio:status', status),
  },
});
