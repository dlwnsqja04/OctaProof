import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { Api, Progress } from '../shared/types.ts';

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = await ipcRenderer.invoke(channel, ...args) as { ok: true; value: T } | { ok: false; message: string };
  if (!result.ok) throw new Error(result.message);
  return result.value;
}

const api: Api = {
  pickTogether: process.platform === 'darwin',
  pick: (kind) => invoke('pick', kind),
  inspect: (paths) => invoke('inspect', paths),
  inspectText: (name, text) => invoke('inspect-text', name, text),
  pathOf: (file) => webUtils.getPathForFile(file),
  commands: (items) => invoke('commands', items),
  measure: (items) => invoke('measure', items),
  start: (request) => invoke('start', request),
  cancel: () => invoke('cancel'),
  current: () => invoke('current'),
  onProgress(listener) { const receive = (_: unknown, progress: Progress) => listener(progress); ipcRenderer.on('progress', receive); return () => { ipcRenderer.off('progress', receive); }; },
  reports: () => invoke('reports'),
  report: (id) => invoke('report', id),
  removeReport: (id) => invoke('remove-report', id),
  exportReport: (id, format) => invoke('export', id, format),
  settings: () => invoke('settings'),
  saveSettings: (change) => invoke('save-settings', change),
  setLanguage: (language) => invoke('set-language', language),
  testKey: () => invoke('test-key'),
  skills: () => invoke('skills'),
  openSkills: () => invoke('open-skills'),
};
contextBridge.exposeInMainWorld('qa', api);
