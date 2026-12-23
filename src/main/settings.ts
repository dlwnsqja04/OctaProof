import { safeStorage } from 'electron';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isProvider, PROVIDER_IDS, PROVIDERS, type ProviderId } from '../shared/providers.ts';
import type { ProviderSettings, Settings } from '../shared/types.ts';

interface Entry { key?: string; model?: string; models?: string[] }
interface Stored { provider: ProviderId; entries: Partial<Record<ProviderId, Entry>> }
export interface SettingsChange { provider?: ProviderId; apiKey?: string; model?: string; models?: string[] }

const MODEL = /^[\w.:-]{1,100}$/;

/** API 키는 운영체제 암호화(맥 키체인, 윈도우 DPAPI)로만 저장한다. 쓸 수 없으면 앱을 끌 때까지만 기억한다. */
export class SettingsStore {
  private stored: Stored | undefined;
  private readonly memory = new Map<ProviderId, string>();
  constructor(private readonly file: string) {}

  private async load(): Promise<Stored> {
    if (this.stored) return this.stored;
    let raw: Partial<Stored> & Entry = {};
    try { raw = JSON.parse(await readFile(this.file, 'utf8')) as typeof raw; } catch { /* 첫 실행이거나 파일이 깨졌으면 기본값으로 시작한다. */ }
    // 1.0 버전은 Claude 설정 하나만 저장했다.
    const entries = raw.entries ?? (raw.key || raw.model ? { anthropic: { key: raw.key, model: raw.model } } : {});
    return this.stored = { provider: isProvider(raw.provider) ? raw.provider : 'anthropic', entries };
  }
  async apiKey(provider: ProviderId): Promise<string> {
    const known = this.memory.get(provider);
    if (known) return known;
    const key = (await this.load()).entries[provider]?.key;
    if (!key) return '';
    try { const value = safeStorage.decryptString(Buffer.from(key, 'base64')); this.memory.set(provider, value); return value; } catch { return ''; }
  }
  async view(): Promise<Settings> {
    const { provider, entries } = await this.load();
    const providers = Object.fromEntries(PROVIDER_IDS.map((id): [ProviderId, ProviderSettings] => {
      const entry = entries[id] ?? {};
      // 1.1.1 이전에 저장한 목록에는 의료용 모델이 섞여 있다.
      const saved = entry.models?.filter((m) => !/healthcare/.test(m));
      const models = saved?.length ? saved : PROVIDERS[id].recommended.map((m) => m.id);
      const model = entry.model && (models.includes(entry.model) || !saved?.length) ? entry.model : models[0];
      return [id, { hasKey: Boolean(entry.key || this.memory.get(id)), keySaved: Boolean(entry.key), model, models }];
    })) as Record<ProviderId, ProviderSettings>;
    return { provider, providers };
  }
  async update(change: SettingsChange): Promise<Settings> {
    const before = await this.load();
    const provider = change.provider ?? before.provider;
    const entry: Entry = { ...before.entries[provider] };
    if (change.model !== undefined) { if (!MODEL.test(change.model)) throw new Error('모델 이름이 올바르지 않습니다.'); entry.model = change.model; }
    if (change.models !== undefined) entry.models = change.models.filter((m) => MODEL.test(m)).slice(0, 200);
    if (change.apiKey !== undefined) {
      const key = change.apiKey.trim();
      const info = PROVIDERS[provider];
      if (key && !info.keyPattern.test(key)) throw new Error(`${info.company} API 키 형식이 아닙니다. ${info.keyHint}인지 확인해 주세요.`);
      if (key) this.memory.set(provider, key); else this.memory.delete(provider);
      delete entry.key;
      delete entry.models;
      if (key && safeStorage.isEncryptionAvailable()) entry.key = safeStorage.encryptString(key).toString('base64');
    }
    const next: Stored = { provider, entries: { ...before.entries, [provider]: entry } };
    await mkdir(path.dirname(this.file), { recursive: true });
    await writeFile(`${this.file}.tmp`, JSON.stringify(next), { mode: 0o600 });
    await rename(`${this.file}.tmp`, this.file);
    this.stored = next;
    return this.view();
  }
}
