/** AI가 쓴 글의 `코드` 표시를 코드 모양으로 보여 준다. */
export function Text({ children }: { children: string }) {
  return <>{children.split(/(`[^`\n]+`)/).map((part, i) => i % 2 ? <code key={i}>{part.slice(1, -1)}</code> : part)}</>;
}
