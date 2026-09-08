const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cnarcade', {
  getConfig: () => ipcRenderer.invoke('config:get'),
  saveConfig: (partial) => ipcRenderer.invoke('config:save', partial),
  setHomeKey: (accelerator) => ipcRenderer.invoke('home:set-key', accelerator),
  pickExecutable: () => ipcRenderer.invoke('dialog:pick-executable'),
  extractExeIcon: (exePath) => ipcRenderer.invoke('icon:extract-from-exe', exePath),
  pickImage: (opts) => ipcRenderer.invoke('image:pick-and-encode', opts),
  launchItem: (item) => ipcRenderer.invoke('launch:item', item),
  goHome: () => ipcRenderer.invoke('go-home'),
  quitApp: () => ipcRenderer.invoke('app:quit'),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  onReturnedHome: (cb) => {
    const listener = () => cb();
    ipcRenderer.on('did-return-home', listener);
    return () => ipcRenderer.removeListener('did-return-home', listener);
  },
});
