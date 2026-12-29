const { contextBridge, ipcRenderer } = require("electron");
const channels = [
  "start",
  "open",
  "folder",
  "tree",
  "save",
  "rename",
  "draft",
  "paste",
  "image",
  "settings",
  "ask",
  "exit",
];
const api = Object.fromEntries(
  channels.map((name) => [
    name,
    (...args) => ipcRenderer.invoke(name, ...args),
  ]),
);
api.onAction = (fn) => ipcRenderer.on("action", (_event, action) => fn(action));
contextBridge.exposeInMainWorld("moye", api);
