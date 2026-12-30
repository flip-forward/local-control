const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('splitflap', {
  listDisplays: () => ipcRenderer.invoke('displays:list'),
  sendRaw: (id, command) => ipcRenderer.invoke('display:send-raw', { id, command }),
  sendBoard: (id, command) => ipcRenderer.invoke('display:send-board', { id, command }),
  getFlaps: (id) => ipcRenderer.invoke('display:get-flaps', id),
  sendCommand: (id, module, command, content) =>
    ipcRenderer.invoke('module:command', { id, module, command, content }),

  offersEffects: (id) => ipcRenderer.invoke('display:offers-effects', id),

  getTimezone: (id, candidates) => ipcRenderer.invoke('display:get-timezone', { id, candidates }),
  setTimezone: (id, zone) => ipcRenderer.invoke('display:set-timezone', { id, zone }),

  pickFirmwareFile: () => ipcRenderer.invoke('firmware:pick'),
  startFirmwareServer: (filePath) => ipcRenderer.invoke('firmware:start', { filePath }),
  stopFirmwareServer: () => ipcRenderer.invoke('firmware:stop'),
  getFirmwareServerInfo: () => ipcRenderer.invoke('firmware:server-info'),
  getFirmwareReleases: (id, force) => ipcRenderer.invoke('firmware:releases', { id, force }),
  prepareFirmwareRelease: (version, flavor) => ipcRenderer.invoke('firmware:prepare-release', { version, flavor }),
  sendFirmwareUpdate: (id, modules, ip, port, ssid, password) =>
    ipcRenderer.invoke('firmware:update', { id, modules, ip, port, ssid, password }),
  sendFirmwareUpdateFromUrl: (id, modules, url, ssid, password) =>
    ipcRenderer.invoke('firmware:update-url', { id, modules, url, ssid, password }),

  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  platform: () => ipcRenderer.invoke('app:platform'),
  openFirewallPort: (port) => ipcRenderer.invoke('firewall:open-port', port),
  addManualDisplay: (display) => ipcRenderer.invoke('display:add-manual', display),
  removeManualDisplay: (id) => ipcRenderer.invoke('display:remove-manual', id),

  onDisplayFound:  (cb) => ipcRenderer.on('display:found',  (_e, d)    => cb(d)),
  onDisplayLost:   (cb) => ipcRenderer.on('display:lost',   (_e, id)   => cb(id)),
  onFirmwareRequested: (cb) => ipcRenderer.on('firmware:requested', (_e, data) => cb(data)),
  onFirmwareAck:       (cb) => ipcRenderer.on('firmware:ack',       (_e, data) => cb(data)),

  fetchDeviceLog: (id, modules, ssid, password) => ipcRenderer.invoke('display:fetch-log', { id, modules, ssid, password }),
  onDeviceLogEntries: (cb) => ipcRenderer.on('device-log:entries', (_e, data) => cb(data)),

  getLogs: () => ipcRenderer.invoke('log:get'),
  onLogEntry: (cb) => ipcRenderer.on('log:entry', (_e, entry) => cb(entry)),
});
