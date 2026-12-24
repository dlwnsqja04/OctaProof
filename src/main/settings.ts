import { safeStorage } from 'electron';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isProvider, PROVIDER_IDS, PROVIDERS, type ProviderId } from '../shared/providers.ts';
import type { ProviderSettings, Settings } from '../shared/types.ts';
import { isLanguage, language, say, setLanguage, type Language } from '../shared/lang.ts';

interface Entry { key?: string; model?: string; models?: string[] }
interface Stored { language?: Language; provider: ProviderId; entries: Partial<Record<ProviderId, Entry>> }
export interface SettingsChange { provider?: ProviderId; apiKey?: string; model?: string; models?: string[] }

const MODEL = /^[\w.:-]{1,100}$/;

/** API 키는 운영체제 암호화(맥 키체인, 윈도우 DPAPI)로만 저장한다. 쓸 수 없으면 앱을 끌 때까지만 기억한다. */
export class SettingsStore {
  private stored: Stored | undefined;
  private existed = false;
  private readonly memory = new Map<ProviderId, string>();
  constructor(private readonly file: string) {}

  private async load(): Promise<Stored> {
    if (this.stored) return this.stored;
    let raw: Partial<Stored> & Entry = {};
    try { raw = JSON.parse(await readFile(this.file, 'utf8')) as typeof raw; this.existed = true; } catch { /* 첫 실행이거나 파일이 깨졌으면 기본값으로 시작한다. */ }
    // 1.0 버전은 Claude 설정 하나만 저장했다.
    const entries = raw.entries ?? (raw.key || raw.model ? { anthropic: { key: raw.key, model: raw.model } } : {});
    return this.stored = { language: isLanguage(raw.language) ? raw.language : undefined, provider: isProvider(raw.provider) ? raw.provider : 'anthropic', entries };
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
    return { language: language(), provider, providers };
  }
  async update(change: SettingsChange): Promise<Settings> {
    const before = await this.load();
    const provider = change.provider ?? before.provider;
    const entry: Entry = { ...before.entries[provider] };
    if (change.model !== undefined) { if (!MODEL.test(change.model)) throw new Error(say('모델 이름이 올바르지 않습니다.')); entry.model = change.model; }
    if (change.models !== undefined) entry.models = change.models.filter((m) => MODEL.test(m)).slice(0, 200);
    if (change.apiKey !== undefined) {
      const key = change.apiKey.trim();
      const info = PROVIDERS[provider];
      if (key && !info.keyPattern.test(key)) throw new Error(say`${info.company} API 키 형식이 아닙니다. ${info.keyHint}인지 확인해 주세요.`);
      if (key) this.memory.set(provider, key); else this.memory.delete(provider);
      delete entry.key;
      delete entry.models;
      if (key && safeStorage.isEncryptionAvailable()) entry.key = safeStorage.encryptString(key).toString('base64');
    }
    await this.write({ ...before, provider, entries: { ...before.entries, [provider]: entry } });
    return this.view();
  }
  /** 고른 언어를 쓴다. 고른 적이 없으면 예전 사용자는 한국어, 처음 쓰는 사람은 컴퓨터의 언어를 따른다. */
  async applyLanguage(systemLocale: string): Promise<void> {
    const stored = await this.load();
    setLanguage(stored.language ?? (this.existed || systemLocale.toLowerCase().startsWith('ko') ? 'ko' : 'en'));
  }
  async setLanguage(next: Language): Promise<Settings> {
    await this.write({ ...await this.load(), language: next });
    setLanguage(next);
    return this.view();
  }
  private async write(next: Stored): Promise<void> {
    await mkdir(path.dirname(this.file), { recursive: true });
    await writeFile(`${this.file}.tmp`, JSON.stringify(next), { mode: 0o600 });
    await rename(`${this.file}.tmp`, this.file);
    this.stored = next;
  }
}
