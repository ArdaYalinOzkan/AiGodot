const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("studio", {
  openProject: () => ipcRenderer.invoke("project:open"),
  loadScene: (res) => ipcRenderer.invoke("scene:load", res),
  saveScene: (res) => ipcRenderer.invoke("scene:save", res),
  setAutosave: (seconds) => ipcRenderer.invoke("autosave:set", seconds),
  godotVersion: (path, timeoutSeconds) => ipcRenderer.invoke("godot:version", path, timeoutSeconds),
});
