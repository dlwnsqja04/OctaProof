import { useEffect, useRef, useState, type DragEvent } from 'react';
import { CRITERIA, KIND_NAME } from '../../shared/criteria.ts';
import { estimate, estimateText, type UsageSample } from '../../shared/cost.ts';
import { PROVIDERS } from '../../shared/providers.ts';
import type { ItemKind, Picked, RunCommand, Settings } from '../../shared/types.ts';
import type { Draft } from '../App.tsx';
import { say } from '../../shared/lang.ts';

interface Props { draft: Draft; setDraft(update: (draft: Draft) => Draft): void; settings: Settings | null; running: boolean; onError(message: string): void; onSettings(): void; onStarted(): void }

export function InputView({ draft, setDraft, settings, running, onError, onSettings, onStarted }: Props) {
  const { items, focus } = draft;
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [paste, setPaste] = useState<{ name: string; text: string } | null>(null);
  const [useAi, setUseAi] = useState(true);
  const [checkDependencies, setCheckDependencies] = useState(true);
  const [commands, setCommands] = useState<RunCommand[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [localUrl, setLocalUrl] = useState('');
  const [execute, setExecute] = useState(false);
  const [probe, setProbe] = useState(false);
  /** 직접 고르기 전에는 실제 실행을 켰는지에 따라 정한다. */
  const [recheckChoice, setRecheck] = useState<boolean | null>(null);
  const [measured, setMeasured] = useState<{ size: number; history: UsageSample[] } | null>(null);
  const pasteName = useRef<HTMLInputElement>(null);
  const kinds = (['code', 'plan', 'paper', 'doc'] as ItemKind[]).filter((kind) => items.some((i) => i.kind === kind));
  const hasCode = kinds.includes('code');
  const codeKey = items.filter((i) => i.kind === 'code').map((i) => i.path).join('\n');
  const hasKey = Boolean(settings?.providers[settings.provider].hasKey);
  const ai = useAi && hasKey;
  const recheck = recheckChoice ?? !probe;
  const model = settings ? settings.providers[settings.provider].model : '';
  const expected = ai && measured ? estimate(model, measured.size, hasCode, { probe, recheck }, measured.history) : null;
  const itemKey = items.map((i) => i.id).join();

  useEffect(() => {
    let live = true;
    // 다른 코드로 바뀌면 실행 동의도 처음부터 다시 받는다.
    setChosen([]);
    setExecute(false);
    setProbe(false);
    setRecheck(null);
    if (!codeKey) { setCommands([]); return; }
    window.qa.commands(items.filter((i) => i.kind === 'code')).then((found) => { if (live) setCommands(found); }).catch((e: Error) => onError(e.message));
    return () => { live = false; };
    // 코드 폴더가 바뀔 때만 다시 찾는다.
  }, [codeKey]);
  useEffect(() => {
    let live = true;
    setMeasured(null);
    // 예상은 참고용이라 크기를 재지 못해도 검사를 막지 않는다.
    if (items.length && ai) window.qa.measure(items).then((found) => { if (live) setMeasured(found); }).catch(() => undefined);
    return () => { live = false; };
  }, [itemKey, ai, model]);
  useEffect(() => { if (paste) pasteName.current?.focus(); }, [paste !== null]);

  const add = async (load: () => Promise<Picked>) => {
    setBusy(true);
    onError('');
    try {
      const { items: found, errors } = await load();
      if (errors.length) onError(errors.join('\n'));
      setDraft((d) => ({ ...d, items: [...d.items, ...found.filter((f) => !f.path || !d.items.some((i) => i.path === f.path))].slice(0, 30) }));
    } catch (error) { onError((error as Error).message); } finally { setBusy(false); }
  };
  const toggleExecute = (on: boolean) => { setExecute(on); setChosen(on ? commands.filter((c) => !c.blocked).map((c) => c.id) : []); };
  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    const paths = [...event.dataTransfer.files].map((file) => window.qa.pathOf(file)).filter(Boolean);
    if (paths.length) void add(() => window.qa.inspect(paths));
  };
  const start = async () => {
    setBusy(true);
    onError('');
    try { await window.qa.start({ previousId: draft.again?.id, items, focus, useAi: ai, checkDependencies: hasCode && checkDependencies, probe: hasCode && ai && probe, recheck, estimate: expected ? estimateText(expected) : undefined, commandIds: hasCode && execute ? chosen : [], localUrl: hasCode && execute ? localUrl : '' }); onStarted(); } catch (error) { onError((error as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="page home">
      <header><div><h1>{draft.again ? say('다시 검사') : say('무엇을 검사할까요?')}</h1><p className="lead">{draft.again ? say`${draft.again.round}차 결과와 비교합니다. 파일을 빼거나 더하면 비교하지 않고 1차부터 시작합니다.` : say('프로그램, 코드, 기획서, 글을 함께 넣으면 서로 맞는지도 확인합니다.')}</p></div></header>
      <section className={`drop ${items.length ? 'small' : ''} ${over ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop} aria-label={say('파일 넣기')}>
        {!items.length && <svg aria-hidden="true" width="88" height="72" viewBox="0 0 88 72" fill="none" stroke="#1c3fd6" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round"><path d="M6 20V62a4 4 0 0 0 4 4H78a4 4 0 0 0 4-4V24a4 4 0 0 0-4-4H42L34 10H10a4 4 0 0 0-4 4Z" fill="#fff" /><path d="M44 54V32M34 41l10-10 10 10" /></svg>}
        <strong>{busy ? say('파일을 읽고 있습니다') : say('파일이나 폴더를 여기에 끌어다 놓으세요')}</strong>
        {!items.length && <span>{say('코드 폴더, PDF, DOCX, PPTX, HWPX, MD, TXT')}</span>}
        <div className="row">{window.qa.pickTogether ? <button type="button" className="primary" disabled={busy} onClick={() => void add(() => window.qa.pick('any'))}>{say('파일 또는 폴더 선택')}</button> : <><button type="button" className="primary" disabled={busy} onClick={() => void add(() => window.qa.pick('files'))}>{say('파일 선택')}</button><button type="button" disabled={busy} onClick={() => void add(() => window.qa.pick('folder'))}>{say('폴더 선택')}</button></>}<button type="button" disabled={busy} onClick={() => setPaste({ name: '', text: '' })}>{say('글 붙여넣기')}</button></div>
      </section>
      {paste && <section className="panel" aria-label={say('글 붙여넣기')}>
        <label>{say('제목')}<input ref={pasteName} value={paste.name} maxLength={200} placeholder={say('예: 서비스 기획 초안')} onChange={(e) => setPaste({ ...paste, name: e.target.value })} /></label>
        <label>{say('내용')}<textarea rows={8} value={paste.text} onChange={(e) => setPaste({ ...paste, text: e.target.value })} /></label>
        <div className="row"><button type="button" className="primary" disabled={busy || paste.text.trim().length < 20} onClick={() => void add(async () => { const item = await window.qa.inspectText(paste.name, paste.text); setPaste(null); return { items: [item], errors: [] }; })}>{say('추가')}</button><button type="button" onClick={() => setPaste(null)}>{say('취소')}</button></div>
      </section>}
      {items.length > 0 && <div className="columns">
        <div className="wide">
          <section><h2>{say`넣은 파일 ${items.length}개`}</h2>
            {items.map((item) => <div className="file" key={item.id}>
              {item.kind === 'code' ? <span className="tag">{say('코드')}</span> : <select aria-label={say`${item.name} 종류`} value={item.kind} onChange={(e) => setDraft((d) => ({ ...d, items: d.items.map((i) => i.id === item.id ? { ...i, kind: e.target.value as ItemKind } : i) }))}><option value="plan">{say('기획서')}</option><option value="paper">{say('논문')}</option><option value="doc">{say('글')}</option></select>}
              <span className="grow"><strong>{item.name}</strong><small>{item.info}</small></span>
              <button type="button" className="icon" aria-label={say`${item.name} 빼기`} onClick={() => setDraft((d) => ({ ...d, items: d.items.filter((i) => i.id !== item.id) }))}><svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 4l10 10M14 4L4 14" /></svg></button>
            </div>)}
          </section>
          <section><h2><label htmlFor="focus">{say('특히 봐줬으면 하는 점')}</label></h2><textarea id="focus" rows={3} maxLength={2000} value={focus} placeholder={say('예: 회원가입이 기획서대로 동작하는지 확인해줘')} onChange={(e) => setDraft((d) => ({ ...d, focus: e.target.value }))} />{!ai && focus.trim() && <small>{say('이 내용은 AI 분석을 켰을 때 반영됩니다.')}</small>}</section>
        </div>
        <section className="side"><h2>{say('검사 방법')}</h2>
          <label className="check"><input type="checkbox" checked={ai} disabled={!hasKey} onChange={(e) => setUseAi(e.target.checked)} /><span><strong>{say('전문 에이전트 정밀 분석')}</strong><small>{settings && hasKey ? say`넣은 내용이 ${PROVIDERS[settings.provider].company}로 전송되고, 사용량에 따라 요금이 나올 수 있습니다 (${settings.providers[settings.provider].model})` : say('API 키를 등록하면 쓸 수 있습니다')}</small></span></label>
          {!hasKey && <button type="button" className="text" onClick={onSettings}>{say('API 키 등록하기')}</button>}
          {hasCode && <label className="check"><input type="checkbox" checked={checkDependencies} onChange={(e) => setCheckDependencies(e.target.checked)} /><span><strong>{say('패키지 취약점 조회')}</strong><small>{say('패키지 이름과 버전만 OSV.dev로 보냅니다')}</small></span></label>}
          {hasCode && <label className="check"><input type="checkbox" checked={execute} onChange={(e) => toggleExecute(e.target.checked)} /><span><strong>{say('직접 실행해 보기')}</strong><small>{execute ? say('아래에서 고른 것만 실행합니다') : say('끄면 코드를 읽기만 하고 실행하지 않습니다')}</small></span></label>}
          {hasCode && execute && <div className="execute" role="group" aria-label={say('실행할 항목')}>
            <p className="warn">{say('격리되지 않고 이 컴퓨터에서 그대로 실행됩니다. 직접 만들었거나 믿을 수 있는 코드만 실행하세요.')}</p>
            {commands.map((c) => <label className="check" key={c.id}><input type="checkbox" disabled={Boolean(c.blocked)} checked={chosen.includes(c.id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, c.id] : chosen.filter((id) => id !== c.id))} /><span><strong>{c.label}</strong><small>{c.blocked ?? c.command}</small></span></label>)}
            {!commands.length && <small>{say('이 코드에서는 실행할 명령을 찾지 못했습니다. 켜 둔 웹 프로그램이 있으면 주소를 적어 주세요.')}</small>}
            <label className="field">{say('이미 켜 둔 프로그램 주소 (선택)')}<input value={localUrl} placeholder="http://localhost:3000" onChange={(e) => setLocalUrl(e.target.value)} /></label>
          </div>}
          {hasCode && <label className="check"><input type="checkbox" checked={ai && probe} disabled={!ai} onChange={(e) => setProbe(e.target.checked)} /><span><strong>{say('규칙을 실제로 실행해 확인')}</strong><small>{!ai ? say('정밀 분석을 켜면 쓸 수 있습니다') : probe ? say('AI가 쓴 확인용 코드를 임시 복사본에서 실행합니다. 시간과 요금이 더 듭니다') : say('끄면 규칙을 AI가 머리로 계산합니다')}</small></span></label>}
          {hasCode && ai && probe && <div className="execute"><p className="warn">{say('원본은 고치지 않지만 완전히 격리되지는 않습니다. 직접 만들었거나 믿을 수 있는 코드만 실행하세요. Python과 JavaScript·TypeScript를 지원합니다.')}</p></div>}
          {hasCode && ai && <label className="check"><input type="checkbox" checked={recheck} onChange={(e) => setRecheck(e.target.checked)} /><span><strong>{say('규칙을 한 번 더 계산해 확인')}</strong><small>{probe ? say('실제로 실행하면 없어도 됩니다. 끄면 토큰을 아낍니다') : recheck ? say('AI가 처음부터 다시 계산해 틀린 계산을 찾습니다') : say('끄면 토큰을 아끼지만 계산 실수를 놓칠 수 있습니다')}</small></span></label>}
          <div className="criteria">{kinds.map((kind) => <p key={kind}><strong>{say`${KIND_NAME[kind]} 평가 ${CRITERIA[kind].length}가지`}</strong><br />{CRITERIA[kind].map((c) => c.name).join(', ')}</p>)}</div>
          {ai && <p className="estimate" aria-live="polite">{expected ? <><strong>{say`예상 ${estimateText(expected)}`}</strong><small>{expected.from ? say`지난 검사 ${expected.from}번의 사용량으로 예상했습니다.` : say('시험 검사로 만든 기준입니다. 검사할수록 더 잘 맞습니다.')} {say('실제와 다를 수 있습니다.')}{!expected.dollars && ` ${say('이 모델의 요금은 몰라 토큰 수만 보여 줍니다.')}`}</small></> : <small>{!measured ? say('예상 사용량을 계산하고 있습니다') : say('글과 문서만 검사할 때는 사용량을 예상하지 못합니다.')}</small>}</p>}
          <button type="button" className="primary large" disabled={busy || running} onClick={() => void start()}>{running ? say('다른 검사가 진행 중입니다') : say('검사 시작')}</button>
        </section>
      </div>}
      <p className="version">{say`버전 ${__APP_VERSION__}`}</p>
    </div>
  );
}
