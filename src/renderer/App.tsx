import { useCallback, useEffect, useState } from 'react';
import type { InputItem, Progress, Report, ReportSummary, Settings } from '../shared/types.ts';
import { DetailView } from './views/Detail.tsx';
import { InputView } from './views/Input.tsx';
import { ReportView } from './views/Report.tsx';
import { RunView } from './views/Run.tsx';
import { SettingsView } from './views/Settings.tsx';

export type View = 'input' | 'run' | 'report' | 'detail' | 'settings';
export interface Draft {
  items: InputItem[]; focus: string;
  /** 다시 검사일 때 비교할 리포트 */
  again?: { id: string; round: number };
  /** 이미 검사를 시작한 입력. 다음 새 검사는 빈 화면에서 시작한다. */
  submitted?: boolean;
}
const EMPTY: Draft = { items: [], focus: '' };

export function App() {
  const [view, setView] = useState<View>('input');
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [recent, setRecent] = useState<ReportSummary[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [target, setTarget] = useState<{ section: number; criterion: string } | null>(null);
  const [error, setError] = useState('');

  const fail = useCallback((reason: unknown) => setError((reason as Error).message), []);
  const refresh = useCallback(() => window.qa.reports().then(setRecent).catch(fail), [fail]);
  const openReport = useCallback(async (id: string) => {
    try { setReport(await window.qa.report(id)); setTarget(null); setView('report'); setError(''); } catch (reason) { fail(reason); }
  }, [fail]);

  useEffect(() => {
    void refresh();
    window.qa.settings().then(setSettings).catch(fail);
    window.qa.current().then((value) => { if (value?.status === 'running') { setProgress(value); setView('run'); } }).catch(fail);
    return window.qa.onProgress((value) => {
      setProgress(value);
      if (value.status === 'done' && value.reportId) { void refresh(); void openReport(value.reportId); }
    });
  }, [fail, openReport, refresh]);
  useEffect(() => { document.querySelector('main')?.scrollTo(0, 0); }, [view, report?.id]);

  const running = progress?.status === 'running';
  const openNew = () => { if (!running && (draft.again || draft.submitted)) setDraft(EMPTY); };
  const current: View | undefined = view === 'detail' ? 'report' : view === 'input' && draft.again ? undefined : view;
  const link = (name: View, label: string, enabled = true) => (
    <button type="button" className="nav" aria-current={current === name ? 'page' : undefined} disabled={!enabled} onClick={() => { setError(''); if (name === 'input') openNew(); setView(name); }}>{label}</button>
  );
  const remove = async () => {
    if (!report) return;
    try { await window.qa.removeReport(report.id); setReport(null); setView('input'); await refresh(); } catch (reason) { fail(reason); }
  };

  return (
    <div className="shell">
      <nav aria-label="주 메뉴">
        <div className="brand">OctaProof</div>
        <div className="links">{link('input', '새 검사')}{link('run', running || !progress ? '진행 중' : '진행 기록', progress !== null)}{link('report', '리포트', report !== null)}{link('settings', '설정')}</div>
        <div className="recent">
          <h2>최근 검사</h2>
          {recent.length === 0 && <p>아직 없습니다</p>}
          {recent.slice(0, 12).map((r) => <button type="button" key={r.id} aria-current={report?.id === r.id ? 'true' : undefined} onClick={() => void openReport(r.id)}><span>{r.projectName}</span><small>{r.round}차 · {r.score === null ? '평가 불가' : `${r.score}점`}</small></button>)}
        </div>
      </nav>
      <main>
        {error && <div className="alert" role="alert"><span>{error}</span><button type="button" onClick={() => setError('')}>닫기</button></div>}
        {view === 'input' && <InputView key={draft.again?.id ?? 'new'} draft={draft} setDraft={setDraft} settings={settings} running={running} onError={setError} onSettings={() => setView('settings')} onStarted={() => { setError(''); setDraft((d) => ({ ...d, submitted: true })); setView('run'); }} />}
        {view === 'run' && progress && <RunView progress={progress} onError={setError} onRetry={() => { setDraft((d) => ({ ...d, submitted: false })); setView('input'); }} onReport={(id) => void openReport(id)} />}
        {view === 'report' && report && <ReportView report={report} onError={setError} onDelete={() => void remove()} onDetail={(section, criterion) => { setTarget({ section, criterion }); setView('detail'); }} onAgain={() => { setDraft({ items: report.items, focus: report.focus, again: { id: report.id, round: report.round } }); setView('input'); }} />}
        {view === 'detail' && report && target && <DetailView report={report} section={target.section} initial={target.criterion} onBack={() => setView('report')} />}
        {view === 'settings' && settings && <SettingsView settings={settings} onChange={setSettings} onError={setError} />}
      </main>
    </div>
  );
}
