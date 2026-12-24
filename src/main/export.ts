import { HOW_NAME, placeName, SEVERITY_NAME } from '../shared/criteria.ts';
import { stageRows, usageText } from '../shared/cost.ts';
import { radarSvg } from '../shared/radar.ts';
import { orderTraces, planName, traceNote } from '../shared/scoring.ts';
import { language, locale, say } from '../shared/lang.ts';
import type { Location, Report, Trace } from '../shared/types.ts';

const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** 글을 안전하게 바꾼 뒤 `코드` 표시만 코드 모양으로 바꾼다. */
const rich = (value: unknown) => escape(value).replace(/`([^`\n]+)`/g, '<code>$1</code>');
const place = (where: Location[]) => where.map(placeName).join(', ');
const doubtOf = (t: Trace) => t.doubt ? say`검증의 판단: ${t.doubt}` : t.recheck ? say`다시 계산한 결과: ${t.recheck}` : say('한 번만 계산한 결과입니다.');
const verdictOf = (t: Trace) => t.disputed ? `${say('확인 필요')} (${doubtOf(t)})` : `${t.matches ? say('같음') : say('다름')}${t.ran ? ` (${say('실행함')})` : ''}`;
const when = (iso: string) => new Date(iso).toLocaleString(locale());

export function toMarkdown(report: Report): string {
  // 코드나 문서에서 온 글이 마크다운 구조를 깨지 않게 한다.
  const plain = (value: string) => value.replace(/\n+/g, ' ').replace(/([\\`*_[\]<>#|])/g, '\\$1');
  const lines = [`# ${say`${plain(report.projectName)} QA 리포트`}`, '', `OctaProof · ${say`${report.round}차 검사`} · ${when(report.createdAt)}`, '', plain(report.summary), ''];
  for (const note of report.notes) lines.push(`> ${plain(note)}`, '');
  for (const section of report.sections) {
    lines.push(`## ${section.title}: ${section.score === null ? say('평가 불가') : say`${section.score}점`}`, '', `**${section.headline}**`, '', ...(section.limited ? [section.limited, ''] : []), section.balance, '', say('| 항목 | 점수 | 지난 점수 |'), '|---|---|---|', ...section.criteria.map((c) => `| ${c.name} | ${c.score ?? say('평가 불가')} | ${c.previous ?? '-'} |`), '');
    if (section.strengths.length) lines.push(`### ${say('잘된 점')}`, '', ...section.strengths.map((s) => `- ${plain(s.title)} (${plain(s.where)})`), '');
    if (section.mismatches.length) lines.push(`### ${planName(section) === '기획' ? say('기획과 실제가 다른 곳') : say('문서와 실제가 다른 곳')}`, '', ...section.mismatches.map((m) => `- ${say(planName(section))}: ${plain(m.plan)} (${plain(m.planWhere)}) → ${say('실제')}: ${plain(m.code)} (${plain(m.codeWhere)})`), '');
    if (section.traces?.length) lines.push(`### ${say('규칙을 실제 값으로 계산한 결과')}`, '', say('| 규칙 | 넣은 값 | 약속한 결과 | 실제 결과 | |'), '|---|---|---|---|---|', ...orderTraces(section.traces).map((t) => `| ${[t.rule, t.input, t.expected, t.actual, verdictOf(t)].map(plain).join(' | ')} |`), '');
    for (const criterion of section.criteria) {
      lines.push(`### ${criterion.name}: ${criterion.score ?? say('평가 불가')}`, '', plain(criterion.reason ?? criterion.opinion), '');
      for (const f of criterion.findings) lines.push(`- **−${f.points} ${plain(f.title)}** (${SEVERITY_NAME[f.severity]}, ${HOW_NAME[f.how]})`, `  - ${say('위치')}: ${plain(place(f.where) || say('프로젝트 전체'))}`, `  - ${say('이유')}: ${plain(f.why)}`, `  - ${say('보완')}: ${plain(f.fix)}`);
      if (criterion.findings.length) lines.push('');
    }
  }
  if (report.ai.used) lines.push(`## ${say('검사 정보')}`, '', `- ${usageText(report)}`, ...(report.ai.estimate ? [`- ${say`검사 전 예상: ${report.ai.estimate}`}`] : []), ...stageRows(report).map((r) => `- ${r.name}: ${r.tokens} (${r.share})`), '');
  if (report.removed?.length) lines.push(`## ${say`검증에서 뺀 지적 ${report.removed.length}건과 이유`}`, '', ...report.removed.map((r) => `- **${plain(r.title)}**: ${plain(r.reason)}`), '');
  if (report.probes?.length) lines.push(`## ${say('규칙을 확인하려고 실행한 코드')}`, '', ...report.probes.flatMap((p, i) => { const fence = '`'.repeat(Math.max(3, ...[...`${p.code}\n${p.output}`.matchAll(/`+/g)].map((m) => m[0].length + 1))); return [`### ${say`${i + 1}번째`}`, '', `${fence}${p.language}`, p.code, fence, '', `${say('출력')}:`, '', fence, p.output, fence, '']; }));
  return lines.join('\n');
}

export function toHtml(report: Report): string {
  const sections = report.sections.map((section) => `<section><h2>${escape(section.title)} ${section.score === null ? say('평가 불가') : say`${section.score}점`}</h2><p class="lead">${escape(section.headline)}</p>${section.limited ? `<p>${escape(section.limited)}</p>` : ''}<p>${escape(section.balance)}</p>
  <div class="chart">${radarSvg(section.criteria)}</div>
  ${section.strengths.length ? `<h3>${say('잘된 점')}</h3><ul>${section.strengths.map((s) => `<li>${rich(s.title)} <small>${rich(s.where)}</small></li>`).join('')}</ul>` : ''}
  ${section.mismatches.length ? `<h3>${planName(section) === '기획' ? say('기획과 실제가 다른 곳') : say('문서와 실제가 다른 곳')}</h3><ul>${section.mismatches.map((m) => `<li>${say(planName(section))}: ${escape(m.plan)} <small>${escape(m.planWhere)}</small><br>${say('실제')}: ${escape(m.code)} <small>${escape(m.codeWhere)}</small></li>`).join('')}</ul>` : ''}
  ${section.traces?.length ? `<h3>${say('규칙을 실제 값으로 계산한 결과')}</h3><p><small>${escape(traceNote(section.traces, report.ai.options?.recheck))}</small></p><table><thead><tr><th>${say('규칙')}</th><th>${say('넣은 값')}</th><th>${say('약속한 결과')}</th><th>${say('실제 결과')}</th></tr></thead><tbody>${orderTraces(section.traces).map((t) => `<tr><td>${rich(t.rule)}</td><td>${rich(t.input)}</td><td>${rich(t.expected)}</td><td>${rich(t.actual)}${t.disputed ? ` <b>${say('확인 필요')}</b><br><small>${rich(doubtOf(t))}</small>` : t.matches ? '' : ` <b>${say('다름')}</b>`}${t.ran ? ` <small>${say('실행함')}</small>` : ''}</td></tr>`).join('')}</tbody></table>` : ''}
  ${section.criteria.map((c) => `<h3>${escape(c.name)} ${c.score ?? say('평가 불가')}</h3><p>${rich(c.reason ?? c.opinion)}</p>${c.findings.map((f) => `<div class="finding"><b>−${f.points} ${rich(f.title)}</b> <small>${SEVERITY_NAME[f.severity]} · ${HOW_NAME[f.how]}</small><br><small>${escape(place(f.where) || say('프로젝트 전체'))}</small>${f.evidence ? `<pre>${escape(f.evidence)}</pre>` : ''}<p>${rich(f.why)}</p><p><b>${say('보완 방안')}</b> ${rich(f.fix)}</p></div>`).join('')}`).join('')}</section>`).join('');
  const info = `<section><h2>${say('검사 정보')}</h2>${report.ai.used ? `<p>${escape(usageText(report))}</p>` : `<p>${say('규칙 검사만 한 결과입니다.')}</p>`}${report.ai.estimate ? `<p>${escape(say`검사 전 예상: ${report.ai.estimate}`)}</p>` : ''}${report.ai.stages?.length ? `<table><thead><tr><th>${say('단계')}</th><th>${say('쓴 토큰')}</th><th>${say('비중')}</th></tr></thead><tbody>${stageRows(report).map((r) => `<tr><td>${escape(r.name)}</td><td>${r.tokens}</td><td>${r.share}</td></tr>`).join('')}</tbody></table>` : ''}${report.probes?.length ? `<p>${say`규칙을 확인하려고 코드를 ${report.probes.length}번 실행했습니다. 실행한 코드는 앱의 리포트와 MD 파일에서 볼 수 있습니다.`}</p>` : ''}${report.removed?.length ? `<h3>${say`검증에서 뺀 지적 ${report.removed.length}건과 이유`}</h3><ul>${report.removed.map((r) => `<li>${rich(r.title)}<br><small>${rich(r.reason)}</small></li>`).join('')}</ul>` : ''}</section>`;
  return `<!doctype html><html lang="${language()}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${say`${escape(report.projectName)} QA 리포트`}</title><style>
body{font:12pt/1.6 'Apple SD Gothic Neo','Malgun Gothic','Noto Sans CJK KR',sans-serif;color:#14161d;margin:0;word-break:${language() === 'ko' ? 'keep-all' : 'normal'};overflow-wrap:anywhere}h1{font-size:24pt;margin:0}h2{font-size:18pt;margin:24pt 0 4pt;color:#1c3fd6}h3{font-size:13pt;margin:16pt 0 4pt}p{margin:4pt 0}small{color:#565b69;font-size:10pt}.lead{font-size:14pt;font-weight:600}.chart{max-width:420pt;margin:auto}.finding{border-top:1px solid #dfe3ec;padding:8pt 0;break-inside:avoid}pre{white-space:pre-wrap;background:#f3f4f8;padding:6pt 8pt;border-radius:4pt;font-size:9.5pt;margin:4pt 0}code{font-size:.92em;background:#eef0f6;padding:0 3pt;border-radius:3pt}h2,h3{break-after:avoid}table{border-collapse:collapse;width:100%;font-size:10pt}th,td{border-bottom:1px solid #dfe3ec;padding:4pt 6pt;text-align:left;vertical-align:top}tr{break-inside:avoid}thead{display:table-header-group}</style></head><body><h1>${say`${escape(report.projectName)} QA 리포트`}</h1><p>OctaProof · ${say`${report.round}차 검사`} · ${escape(when(report.createdAt))}<br>${escape(report.summary)}</p>${report.notes.map((n) => `<p><small>${escape(n)}</small></p>`).join('')}${sections}${info}</body></html>`;
}
