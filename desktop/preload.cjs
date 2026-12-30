// What LiferOS's own pages may ask of the desktop app, and nothing else (the window is sandboxed and isolated):
// making a PDF from a page LiferOS drew (a CV or a letter), with real text, without the print window.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('liferosDesktop', {
  printPdf: (html, options) => ipcRenderer.invoke('liferos:print-pdf', String(html), { paper: options && options.paper === 'letter' ? 'letter' : 'a4' }),
});
