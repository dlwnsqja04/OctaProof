import { language, say } from './lang.ts';

/** 화면과 PDF가 함께 쓰는 다각형 그래프. 평가 불가 항목은 도형에서 빼고 회색으로 표시한다. */
export interface RadarItem { name: string; score: number | null; previous: number | null }

const WIDTH = 520;
const HEIGHT = 390;
const RADIUS = 130;
const CENTER = { x: 260, y: 208 };

export function radarSvg(items: RadarItem[]): string {
  // 영어 이름은 길어서 양옆에 자리를 더 둔다.
  const margin = language() === 'en' ? 45 : 0;
  const angle = (index: number) => (index / items.length) * Math.PI * 2 - Math.PI / 2;
  const point = (index: number, value: number) => ({ x: CENTER.x + Math.cos(angle(index)) * RADIUS * value / 100, y: CENTER.y + Math.sin(angle(index)) * RADIUS * value / 100 });
  const polygon = (values: (number | null)[]) => values.flatMap((v, i) => v === null ? [] : [point(i, v)]).map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const safe = (value: string) => value.replace(/[&<>"]/g, '');
  const scores = items.map((i) => i.score);
  const previous = items.map((i) => i.previous);
  const labels = items.map((item, index) => {
    const { x, y } = point(index, 111);
    const cos = Math.cos(angle(index));
    const anchor = Math.abs(cos) < 0.2 ? 'middle' : cos > 0 ? 'start' : 'end';
    const color = item.score === null ? '#6a7080' : item.score < 50 ? '#b0390a' : '#14161d';
    return `<text x="${x.toFixed(1)}" y="${(y + (Math.sin(angle(index)) > 0.9 ? 14 : Math.sin(angle(index)) < -0.9 ? -2 : 6)).toFixed(1)}" text-anchor="${anchor}" fill="${color}">${safe(item.name)} ${item.score ?? '–'}</text>`;
  });
  return `<svg viewBox="${-margin} 0 ${WIDTH + margin * 2} ${HEIGHT}" role="img" aria-label="${say('균형 그래프.')} ${items.map((i) => `${safe(i.name)} ${i.score ?? say('평가 불가')}`).join(', ')}" xmlns="http://www.w3.org/2000/svg">
<polygon points="${polygon(items.map(() => 100))}" fill="#ffffff" stroke="#aab4dc" stroke-width="1.5"/><polygon points="${polygon(items.map(() => 50))}" fill="none" stroke="#c9d0ea"/>
<path d="${items.map((_, i) => { const p = point(i, 100); return `M${CENTER.x} ${CENTER.y}L${p.x.toFixed(1)} ${p.y.toFixed(1)}`; }).join('')}" stroke="#c9d0ea"/>
<polygon points="${polygon(scores)}" fill="#1c3fd6" fill-opacity="0.2" stroke="#1c3fd6" stroke-width="3" stroke-linejoin="round"/>
${previous.filter((p) => p !== null).length >= 2 ? `<polygon points="${polygon(previous)}" fill="none" stroke="#565b69" stroke-width="1.5" stroke-dasharray="5 4"/>` : ''}
${scores.map((s, i) => { if (s === null) return ''; const p = point(i, s); return `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${s < 50 ? 6 : 4}" fill="${s < 50 ? '#c2410c' : '#1c3fd6'}" stroke="#ffffff" stroke-width="1.5"/>`; }).join('')}
<g font-size="16" font-weight="600">${labels.join('')}</g></svg>`;
}
