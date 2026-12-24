import { useState } from 'react';
import { KIND_NAME, placeName } from '../../shared/criteria.ts';
import { byUrgency, orderTraces, planName, traceNote, traceSummary } from '../../shared/scoring.ts';
import { stageRows, usageText } from '../../shared/cost.ts';
import { radarSvg } from '../../shared/radar.ts';
import { Text } from './Text.tsx';
import type { Location, Report } from '../../shared/types.ts';
import { language, locale, say } from '../../shared/lang.ts';

interface Props { report: Report; onDetail(section: number, criterion: string): void; onAgain(): void; onDelete(): void; onError(message: string): void }
export const signed = (value: number) => value === 0 ? say('변화 없음') : value > 0 ? `+${value}` : `−${-value}`;
export const place = (where: Location[]) => where.length ? where.slice(0, 3).map(placeName).join(', ') + (where.length > 3 ? say` 외 ${where.length - 3}곳` : '') : say('프로젝트 전체');

const MAX_WEAKNESSES = 8;

export function ReportView({ report, onDetail, onAgain, onDelete, onError }: Props) {
  const [index, setIndex] = useState(0);
  const [saved, setSaved] = useState('');
  const [deleting, setDeleting] = useState(false);
  const section = report.sections[Math.min(index, report.sections.length - 1)];
  const findings = section.criteria.flatMap((c) => c.findings.map((f) => ({ ...f, name: c.name }))).sort(byUrgency);
  const urgent = findings.filter((f) => f.severity === 'critical' && ['security', 'function'].includes(f.criterion));
  const first = section.criteria.filter((c) => c.score !== null).sort((a, b) => a.score! - b.score!)[0] ?? section.criteria[0];
  const save = async (format: 'pdf' | 'md') => { try { const file = await window.qa.exportReport(report.id, format); if (file) setSaved(say`저장했습니다: ${file}`); } catch (error) { onError((error as Error).message); } };
  return (
    <div className="page">
      <header><div><p className="meta">{report.projectName} · {say`${report.round}차 검사`} · {new Date(report.createdAt).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' })}</p><h1>{section.headline}</h1></div>
        <div className="row"><button type="button" onClick={() => void save('pdf')}>{say('PDF 저장')}</button><button type="button" onClick={() => void save('md')}>{say('MD 저장')}</button><button type="button" className="primary" onClick={onAgain}>{say('다시 검사')}</button></div></header>
      {saved && <p className="saved" role="status">{saved}</p>}
      {report.sections.length > 1 && <div className="tabs" role="group" aria-label={say('평가 대상')}>{report.sections.map((s, i) => <button type="button" key={s.kind} aria-pressed={s === section} onClick={() => setIndex(i)}>{KIND_NAME[s.kind]} {s.score === null ? say('평가 불가') : say`${s.score}점`}</button>)}</div>}
      {urgent.length > 0 && <div className="urgent"><strong>{say`배포 전 필수 수정 ${urgent.length}건`}</strong><span><Text>{urgent.slice(0, 3).map((f) => f.title).join(' · ')}</Text></span></div>}
      <section className="score">
        <div className="chart"><div dangerouslySetInnerHTML={{ __html: radarSvg(section.criteria) }} /><p className="legend"><span><i />{say('이번 검사')}</span>{section.criteria.some((c) => c.previous !== null) && <span><i className="old" />{say('지난 검사')}</span>}</p></div>
        <div className="summary">
          <div className="total"><b>{section.score ?? '–'}</b><span><strong>{say('종합 점수')}</strong><small>{section.previous !== null && section.score !== null ? say`지난 검사 ${section.previous}점에서 ${signed(section.score - section.previous)}` : section.limited ? say('핵심 항목에 맞춰 제한한 점수') : say('평가한 항목의 평균')}</small></span></div>
          {section.limited && <p>{section.limited}</p>}
          <p>{section.balance}</p>
          <div className="bars">{section.criteria.map((c) => <button type="button" key={c.key} onClick={() => onDetail(report.sections.indexOf(section), c.key)} title={say('상세 보기')}><span>{c.name}</span><span className="bar"><i data-low={c.score !== null && c.score < 50} style={{ width: `${c.score ?? 0}%` }} /></span>{c.score === null ? <em>{say('평가 불가')}</em> : <><strong>{c.score}</strong><small>{c.previous === null ? '' : c.score === c.previous ? '' : signed(c.score - c.previous)}</small></>}</button>)}</div>
        </div>
      </section>
      {section.mismatches.length > 0 && <section><h2>{planName(section) === '기획' ? say('기획과 실제가 다른 곳') : say('문서와 실제가 다른 곳')}</h2>{section.mismatches.map((m, i) => <div className="mismatch" key={i}><div><small>{m.planWhere}</small><strong>{m.plan}</strong></div><div><small>{m.codeWhere}</small><strong>{m.code}</strong></div></div>)}</section>}
      {Boolean(section.traces?.length) && <details className="traces"><summary>{say`규칙을 실제 값으로 계산해 봄: ${traceSummary(section.traces!)}`}</summary>
        <table><thead><tr><th>{say('규칙')}</th><th>{say('넣은 값')}</th><th>{say('약속한 결과')}</th><th>{say('실제 결과')}</th></tr></thead><tbody>{orderTraces(section.traces!).map((t, i) => <tr key={i} data-wrong={!t.matches || Boolean(t.disputed)}><td><Text>{t.rule}</Text></td><td><Text>{t.input}</Text></td><td><Text>{t.expected}</Text></td><td><Text>{t.actual}</Text>{t.disputed ? <><strong> {say('확인 필요')}</strong><small>{t.doubt ? say('검증의 판단: ') : t.recheck ? say('다시 계산한 결과: ') : say('한 번만 계산한 결과입니다.')}<Text>{t.doubt ?? t.recheck ?? ''}</Text></small></> : !t.matches && <strong> {say('다름')}</strong>}{t.ran && <small>{say('실행함')}</small>}</td></tr>)}</tbody></table>
        <p><small>{traceNote(section.traces!, report.ai.options?.recheck)}</small></p></details>}
      <section className="three">
        <div><h2>{say('잘된 점')}</h2>{section.strengths.length ? section.strengths.map((s, i) => <p key={i}><strong><Text>{s.title}</Text></strong><small><Text>{s.where}</Text></small></p>) : <p>{say('이번 검사에서 따로 확인한 강점은 없습니다.')}</p>}</div>
        <div><h2>{say('부족한 점')}</h2>{findings.length ? <>{findings.slice(0, MAX_WEAKNESSES).map((f) => <p key={f.id}><strong><Text>{f.title}</Text></strong><small>{f.name} · {place(f.where)}</small></p>)}{findings.length > MAX_WEAKNESSES && <p>{say`외 ${findings.length - MAX_WEAKNESSES}건은 상세 리포트에 있습니다.`}</p>}</> : <p>{say('감점할 문제를 찾지 못했습니다.')}</p>}</div>
        <div><h2>{say('먼저 고칠 것')}</h2>{findings.length ? <ol>{findings.slice(0, 3).map((f) => <li key={f.id}><Text>{f.fix}</Text></li>)}</ol> : <p>{say('급하게 고칠 문제가 없습니다.')}</p>}</div>
      </section>
      <button type="button" className="primary large" onClick={() => onDetail(report.sections.indexOf(section), first.key)}>{say('상세 리포트 보기: 감점 이유와 보완 방안')}</button>
      <footer>
        <p>{report.ai.used ? say`${usageText(report)} · 지적 중 틀리거나 겹쳐서 뺀 것 ${report.ai.discarded}건` : say('규칙 검사만 한 결과입니다. AI 분석을 켜면 설계, 권한, 기획 일치처럼 맥락이 필요한 문제도 찾습니다.')}</p>
        {report.ai.estimate && <p>{say`검사 전 예상: ${report.ai.estimate}`}</p>}
        {Boolean(report.ai.stages?.length) && <details><summary>{say('단계마다 쓴 토큰')}</summary><ul>{stageRows(report).map((r) => <li key={r.name}>{r.name}: {r.tokens} ({r.share})</li>)}</ul></details>}
        {Boolean(report.removed?.length) && <details><summary>{say`검증에서 뺀 지적 ${report.removed!.length}건과 이유`}</summary><ul>{report.removed!.map((r, i) => <li key={i}><strong><Text>{r.title}</Text></strong><br /><Text>{r.reason}</Text></li>)}</ul></details>}
        {Boolean(report.probes?.length) && <details className="probes"><summary>{say`규칙을 확인하려고 실행한 코드 ${report.probes!.length}개`}</summary>{report.probes!.map((p, i) => <div key={i}><strong>{say`${i + 1}번째`} ({p.language === 'python' ? 'Python' : 'JavaScript'})</strong><pre>{p.code}</pre><small>{say('출력')}</small><pre>{p.output}</pre></div>)}</details>}
        {(report.language ?? 'ko') !== language() && <p>{report.language === 'en' ? say('참고: 이 리포트는 영어로 검사한 결과라 내용이 영어로 보입니다.') : say('참고: 이 리포트는 한국어로 검사한 결과라 내용이 한국어로 보입니다. 다시 검사하면 지금 언어로 나옵니다.')}</p>}
        {report.sameContent && <p>{say('참고: 자료는 지난 검사와 같습니다. 점수가 달라졌다면 AI 판단의 차이입니다.')}</p>}
        {report.notes.map((n) => <p key={n}>{say`참고: ${n}`}</p>)}
        {deleting ? <p className="row">{say('이 리포트를 삭제할까요? 되돌릴 수 없습니다.')} <button type="button" className="danger" onClick={onDelete}>{say('삭제')}</button><button type="button" onClick={() => setDeleting(false)}>{say('취소')}</button></p> : <button type="button" className="text" onClick={() => setDeleting(true)}>{say('리포트 삭제')}</button>}
      </footer>
    </div>
  );
}
