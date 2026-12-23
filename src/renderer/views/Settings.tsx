import { useEffect, useState } from 'react';
import { PROVIDER_IDS, PROVIDERS, type ProviderId } from '../../shared/providers.ts';
import type { Settings } from '../../shared/types.ts';

export function SettingsView({ settings, onChange, onError }: { settings: Settings; onChange(settings: Settings): void; onError(message: string): void }) {
  const [apiKey, setApiKey] = useState('');
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [skills, setSkills] = useState<{ built: string[]; knowledge: string[]; user: string[]; errors: string[] } | null>(null);
  const [all, setAll] = useState(false);
  const { provider } = settings;
  const info = PROVIDERS[provider];
  const current = settings.providers[provider];
  const load = () => window.qa.skills().then(setSkills).catch((e: Error) => onError(e.message));
  useEffect(() => { void load(); }, []);
  const run = async (action: () => Promise<{ ok: boolean; message: string } | null>) => { setBusy(true); setResult(null); onError(''); try { setResult(await action()); } catch (error) { onError((error as Error).message); } finally { setBusy(false); } };
  const test = async () => { const tested = await window.qa.testKey(); onChange(tested.settings); return tested; };
  const save = () => run(async () => { onChange(await window.qa.saveSettings({ provider, apiKey })); setApiKey(''); return test(); });
  const choose = (id: ProviderId) => run(async () => { setApiKey(''); onChange(await window.qa.saveSettings({ provider: id })); return null; });
  const visible = current.models.filter((m) => all || m === current.model || info.recommended.some((r) => r.id === m));
  const note = (id: string) => info.recommended.find((m) => m.id === id)?.note;
  return (
    <div className="page narrow">
      <header><h1>설정</h1></header>
      <section><h2>AI 분석</h2><p>사용할 AI를 고르고 API 키를 등록하면 전문 에이전트가 코드와 문서를 직접 읽고 분석합니다. 키는 회사별로 이 컴퓨터에 암호화해 저장합니다.</p>
        <div className="providers" role="group" aria-label="사용할 AI">{PROVIDER_IDS.map((id) => <button type="button" key={id} disabled={busy} aria-pressed={id === provider} onClick={() => void choose(id)}><strong>{PROVIDERS[id].name}</strong><small>{settings.providers[id].hasKey ? '키 등록됨' : '키 없음'}</small></button>)}</div>
        <p>{info.notice} 키는 {info.keyPage}에서 만들 수 있습니다.</p>
        <form onSubmit={(e) => { e.preventDefault(); void save(); }}><label>{info.company} API 키{current.hasKey && ' (등록됨)'}<input type="password" autoComplete="off" value={apiKey} placeholder={current.hasKey ? '새 키를 넣으면 바뀝니다' : info.keyHint} onChange={(e) => setApiKey(e.target.value)} /></label>
          <div className="row"><button className="primary" disabled={busy || !apiKey.trim()}>저장하고 연결 확인</button>{current.hasKey && <><button type="button" disabled={busy} onClick={() => void run(test)}>연결 확인</button><button type="button" disabled={busy} onClick={() => void run(async () => { onChange(await window.qa.saveSettings({ provider, apiKey: '' })); return { ok: true, message: '키를 지웠습니다.' }; })}>키 지우기</button></>}</div></form>
        {current.hasKey && !current.keySaved && <p className="warn">이 컴퓨터의 암호화 기능을 쓸 수 없어 앱을 끄면 키가 지워집니다.</p>}
        <p role="status" className={result && !result.ok ? 'warn' : ''}>{busy ? '확인하고 있습니다' : result?.message}</p>
        <label>분석 모델<select value={current.model} disabled={busy} onChange={(e) => { const model = e.target.value; void run(async () => { onChange(await window.qa.saveSettings({ provider, model })); return { ok: true, message: '모델을 바꿨습니다.' }; }); }}>{(visible.length > 1 ? visible : current.models).map((m) => <option key={m} value={m}>{m}{note(m) ? ` (${note(m)})` : ''}</option>)}</select></label>
        {current.models.some((m) => !info.recommended.some((r) => r.id === m)) && <label className="check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /><span>다른 모델도 보기</span></label>}
        <small>연결을 확인하면 등록한 키로 쓸 수 있는 모델을 불러옵니다.</small>
      </section>
      <section><h2>전문 에이전트와 스킬</h2><p>에이전트마다 분야별 검사 지침(스킬)을 갖고 있습니다. 내 규칙을 스킬로 추가하면 함께 따릅니다.</p>
        {skills && <><p><strong>기본 스킬 {skills.built.length}개</strong><br />{skills.built.join(', ')}</p><p><strong>전문 지식 {skills.knowledge.length}개</strong> (넣은 자료에 맞는 것만 골라 씁니다)<br />{skills.knowledge.join(', ')}</p><p><strong>내 스킬 {skills.user.length}개</strong><br />{skills.user.join(', ') || '아직 없습니다'}</p>{skills.errors.map((e) => <p className="warn" key={e}>{e}</p>)}</>}
        <div className="row"><button type="button" onClick={() => void window.qa.openSkills().catch((e: Error) => onError(e.message))}>스킬 폴더 열기</button><button type="button" onClick={() => void load()}>새로 고침</button></div></section>
    </div>
  );
}
