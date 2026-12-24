import { useEffect, useRef, useState } from 'react';
import { Text } from './Text.tsx';
import type { Progress } from '../../shared/types.ts';
import { say } from '../../shared/lang.ts';

const clock = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };

export function RunView({ progress, onError, onRetry, onReport }: { progress: Progress; onError(message: string): void; onRetry(): void; onReport(id: string): void }) {
  const running = progress.status === 'running';
  const [now, setNow] = useState(Date.now());
  const list = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  useEffect(() => { if (!running) return; const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, [running]);
  useEffect(() => { if (follow.current && list.current) list.current.scrollTop = list.current.scrollHeight; }, [progress.log.length]);
  const last = running ? progress.log.at(-1) : undefined;
  const history = last ? progress.log.slice(0, -1) : progress.log;
  return (
    <div className="page">
      <header><div><p className="meta">{progress.projectName}{running && ` · ${clock(now - progress.startedAt)}`}</p><h1>{progress.title}</h1></div>
        <div className="row">{running ? <button type="button" onClick={() => void window.qa.cancel().catch((e: Error) => onError(e.message))}>{say('중지')}</button> : progress.reportId ? <button type="button" className="primary" onClick={() => onReport(progress.reportId!)}>{say('결과 보기')}</button> : <button type="button" className="primary" onClick={onRetry}>{say('새 검사로 돌아가기')}</button>}</div></header>
      <ol className="steps" aria-label={say('진행 단계')}>{progress.steps.map((s) => <li key={s.key} data-state={s.state === 'now' && !running ? 'fail' : s.state}><strong>{s.name}</strong><span>{s.detail}</span></li>)}</ol>
      {progress.error && progress.status === 'failed' && <div className="alert" role="alert">{progress.error}</div>}
      <div className={progress.browser ? 'columns' : ''}>
        {progress.browser && <section className="wide"><h2>{say('에이전트가 보는 화면')}</h2><figure className="browser"><figcaption>{progress.browser.url}</figcaption><img src={progress.browser.image} alt={say('에이전트가 테스트 중인 화면')} /></figure></section>}
        <section className={progress.browser ? 'side' : ''}><h2>{say('지금까지 한 일')}</h2>
          <div className="log" ref={list} tabIndex={0} aria-label={say('진행 기록')} onScroll={(e) => { const el = e.currentTarget; follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }}>
            {history.map((entry, i) => <div key={`${entry.at}-${i}`} className={entry.tone === 'warn' ? 'warn' : ''}><time>{clock(entry.at)}</time><span><Text>{entry.text}</Text></span></div>)}
          </div>
          {last && <div className="current" aria-live="polite"><time>{say('지금')}</time><span><Text>{last.text}</Text></span></div>}
          {progress.suspects.length > 0 && <div className="suspects"><strong>{say`문제 의심 ${progress.suspects.length}건`}</strong><ul>{progress.suspects.slice(-3).map((s, i) => <li key={i}><Text>{s}</Text></li>)}</ul></div>}
        </section>
      </div>
    </div>
  );
}
