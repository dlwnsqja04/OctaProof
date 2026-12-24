import { useState } from 'react';
import { HOW_NAME, SEVERITY_NAME } from '../../shared/criteria.ts';
import { FULL_COUNT } from '../../shared/scoring.ts';
import type { Change, Report } from '../../shared/types.ts';
import { Text } from './Text.tsx';
import { place, signed } from './Report.tsx';
import { say } from '../../shared/lang.ts';

function changeLabel(change: Change, good: boolean, same: boolean | undefined): string {
  if (change.partial) return good ? say('같은 문제의 감점이 줄어듦') : say('같은 문제의 감점이 커짐');
  if (!good) return same ? say('이번에 새로 찾음') : say('새로 감점됨');
  // 자료가 바뀐 것을 확인했을 때만 해결됐다고 말한다.
  return same === false ? say('해결됨') : say('이번 검사에서는 지적되지 않음');
}

export function DetailView({ report, section: index, initial, onBack }: { report: Report; section: number; initial: string; onBack(): void }) {
  const section = report.sections[index];
  const [key, setKey] = useState(initial);
  const current = section.criteria.find((c) => c.key === key) ?? section.criteria[0];
  const lost = current.findings.reduce((sum, f) => sum + f.points, 0);
  const changes = [...current.improved.map((c) => ({ ...c, good: true })), ...current.worsened.map((c) => ({ ...c, good: false }))];
  return (
    <div className="page">
      <header><div><button type="button" className="back" onClick={onBack}><svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 9H3M8 4L3 9l5 5" /></svg>{say('리포트로 돌아가기')}</button><h1>{say`${report.projectName} 상세 리포트`}</h1></div></header>
      <div className="detail">
        <div className="items" role="group" aria-label={say('평가 항목')}>{section.criteria.map((c) => <button type="button" key={c.key} aria-pressed={c === current} onClick={() => setKey(c.key)}><span>{c.name}</span><strong data-low={c.score !== null && c.score < 50}>{c.score ?? '–'}</strong></button>)}</div>
        <div className="body" aria-live="polite">
          <section className="opinion"><div><strong>{current.name}</strong><b data-low={current.score !== null && current.score < 50}>{current.score ?? '–'}</b><small>{current.score === null ? say('평가 불가') : current.previous === null ? say('첫 평가') : say`지난 ${current.previous}점에서 ${signed(current.score - current.previous)}`}</small></div>
            <div><strong>{current.score === null ? say('평가하지 않은 이유') : say('에이전트의 평가')}</strong><p><Text>{current.reason ?? current.opinion}</Text></p><small>{current.score === null ? say('평가 기준') : say('확인한 기준')}: {current.checks}</small></div></section>
          {current.score !== null && <>
            <section><h2>{say('감점된 곳')} {lost > 0 && <small>{say`100점에서 ${Math.min(lost, 100)}점 감점`}</small>}</h2>{!current.findings.length && <p>{say('감점된 곳이 없습니다.')}</p>}{current.findings.some((f) => f.basePoints) && <p>{say`문제가 많은 항목은 개수만으로 0점이 되지 않도록 ${FULL_COUNT + 1}번째 문제부터 감점을 조금씩 줄입니다. 심각도는 그대로입니다.`}</p>}
              {current.findings.map((f) => <article key={f.id}><b>−{f.points}</b><div><h3><Text>{f.title}</Text></h3><small>{place(f.where)}</small><p><Text>{f.why}</Text></p>{f.evidence && <pre>{f.evidence}</pre>}</div><span className="tag gray">{SEVERITY_NAME[f.severity]} · {HOW_NAME[f.how]}</span></article>)}</section>
            {current.previous !== null && <section><h2>{say('지난 검사보다 달라진 곳')}</h2>{report.sameContent && <p>{say('자료는 지난 검사와 같습니다. 달라진 점수는 자료가 아니라 AI 판단의 차이입니다.')}</p>}{!changes.length && <p>{say('달라진 곳이 없습니다.')}</p>}{changes.map((c, i) => <article key={i}><b className={c.good ? 'good' : ''}>{c.good ? '+' : '−'}{c.points}</b><div><h3><Text>{c.title}</Text></h3><small>{changeLabel(c, c.good, report.sameContent)}</small></div></article>)}</section>}
            {current.findings.length > 0 && <section><h2>{say('보완 방안')}</h2>{current.findings.map((f) => <article key={f.id} className="fix"><div><h3><Text>{f.fix}</Text></h3><small><Text>{f.title}</Text></small></div><b className="good">{say`예상 +${f.points}`}</b></article>)}</section>}
          </>}
        </div>
      </div>
    </div>
  );
}
