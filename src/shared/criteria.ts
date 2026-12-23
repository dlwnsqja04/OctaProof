import type { ItemKind } from './types.ts';

export interface Criterion { key: string; name: string; checks: string }

/**
 * 평가 기준. Google 코드 리뷰 가이드, ISO/IEC 25010(소프트웨어 품질),
 * ISO/IEC/IEEE 29148(요구사항 품질)을 참고해 이 앱에 맞게 추린 항목이다.
 */
export const CRITERIA: Record<ItemKind, Criterion[]> = {
  code: [
    { key: 'function', name: '기능 완성도', checks: '기능 동작, 결과의 정확성, 예외 입력' },
    { key: 'quality', name: '코드 품질', checks: '설계, 복잡도, 이름, 중복 코드, 역할 분리' },
    { key: 'stability', name: '안정성', checks: '오류 처리, 비정상 입력, 복구' },
    { key: 'security', name: '보안성', checks: '인증과 권한, 입력값 검증, 비밀 정보 노출' },
    { key: 'tests', name: '테스트', checks: '핵심 기능 테스트, 실패 상황 테스트, 테스트의 유효성' },
    { key: 'dependencies', name: '의존성 관리', checks: '버전 고정, 알려진 취약점, 안 쓰는 패키지' },
    { key: 'performance', name: '성능', checks: '반복 조회, 동기 작업, 파일 크기' },
    { key: 'alignment', name: '기획 일치도', checks: '요구사항 구현 여부, 규칙 일치' },
  ],
  plan: [
    { key: 'goal', name: '목표 명확성', checks: '해결할 문제, 대상 사용자, 성공 기준' },
    { key: 'completeness', name: '요구사항 완성도', checks: '빠진 상황, 미정 항목, 예외 흐름' },
    { key: 'consistency', name: '논리 일관성', checks: '서로 모순되는 내용, 용어 통일' },
    { key: 'feasibility', name: '실현 가능성', checks: '일정, 인력, 기술 제약' },
    { key: 'evidence', name: '근거 신뢰도', checks: '수치와 주장의 출처' },
    { key: 'verifiable', name: '검증 가능성', checks: '모호한 표현, 측정할 수 있는 기준' },
  ],
  paper: [
    { key: 'contribution', name: '목적과 기여', checks: '연구 문제, 기존 방법과의 차이, 직접 한 일' },
    { key: 'related', name: '선행 연구', checks: '최근 연구와의 비교, 서지 정보' },
    { key: 'reproducibility', name: '재현 가능성', checks: '데이터 출처와 수량, 모델과 학습 설정' },
    { key: 'evaluation', name: '실험 설계', checks: '데이터 분리, 지표 정의, 비교 실험' },
    { key: 'results', name: '결과 해석', checks: '결론이 결과에서 이어지는지, 한계' },
    { key: 'figures', name: '그림과 표', checks: '본문과 값이 같은지, 축과 범례' },
    { key: 'writing', name: '문장과 형식', checks: '빠진 말, 용어 정의, 문장 길이' },
  ],
  doc: [
    { key: 'source', name: '출처 신뢰도', checks: '출처 표기, 출처의 수준' },
    { key: 'recency', name: '최신성', checks: '날짜 표기, 오래된 정보' },
    { key: 'reasoning', name: '근거와 결론', checks: '결론이 근거에서 이어지는지' },
    { key: 'objectivity', name: '객관성', checks: '과장, 단정, 한쪽에 치우친 서술' },
    { key: 'structure', name: '구성', checks: '제목 구조, 문단 길이, 흐름' },
    { key: 'clarity', name: '전달력', checks: '문장 길이, 반복, 쉬운 표현' },
  ],
};

export const KIND_NAME: Record<ItemKind, string> = { code: '코드', plan: '기획서', paper: '논문', doc: '글' };
/** 위치를 사람이 찾기 쉬운 말로 바꾼다. 쪽이 있는 문서는 줄 번호가 의미 없다. */
export const placeName = ({ file, line, page }: { file: string; line?: number; page?: number }) => file + (page ? ` ${page}쪽` : line ? ` ${line}번째 줄` : '');
export const HOW_NAME = { run: '실행으로 확인', tool: '도구로 측정', ai: 'AI 판단' } as const;
export const SEVERITY_NAME = { critical: '심각', major: '보통', minor: '가벼움' } as const;
