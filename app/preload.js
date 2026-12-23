const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mvDesktop', {
  isElectron: true,
  chooseSaveFile: (suggestedName) => ipcRenderer.invoke('mv-choose-save-file', suggestedName),
  saveFile: (filePath, data) => ipcRenderer.invoke('mv-save-file', filePath, data),
  openFile: () => ipcRenderer.invoke('mv-open-file'),
  getDefaultVaultPath: (name) => ipcRenderer.invoke('mv-get-default-vault-path', name)
});