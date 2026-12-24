import { labels, say } from './lang.ts';
import type { ItemKind } from './types.ts';

export interface Criterion { key: string; name: string; checks: string }

/** 이름은 읽을 때마다 지금 언어로 바뀐다. */
const criterion = (key: string, name: string, checks: string): Criterion => ({ key, get name() { return say(name); }, get checks() { return say(checks); } });

/**
 * 평가 기준. Google 코드 리뷰 가이드, ISO/IEC 25010(소프트웨어 품질),
 * ISO/IEC/IEEE 29148(요구사항 품질)을 참고해 이 앱에 맞게 추린 항목이다.
 */
export const CRITERIA: Record<ItemKind, Criterion[]> = {
  code: [
    criterion('function', '기능 완성도', '기능 동작, 결과의 정확성, 예외 입력'),
    criterion('quality', '코드 품질', '설계, 복잡도, 이름, 중복 코드, 역할 분리'),
    criterion('stability', '안정성', '오류 처리, 비정상 입력, 복구'),
    criterion('security', '보안성', '인증과 권한, 입력값 검증, 비밀 정보 노출'),
    criterion('tests', '테스트', '핵심 기능 테스트, 실패 상황 테스트, 테스트의 유효성'),
    criterion('dependencies', '의존성 관리', '버전 고정, 알려진 취약점, 안 쓰는 패키지'),
    criterion('performance', '성능', '반복 조회, 동기 작업, 파일 크기'),
    criterion('alignment', '기획 일치도', '요구사항 구현 여부, 규칙 일치'),
  ],
  plan: [
    criterion('goal', '목표 명확성', '해결할 문제, 대상 사용자, 성공 기준'),
    criterion('completeness', '요구사항 완성도', '빠진 상황, 미정 항목, 예외 흐름'),
    criterion('consistency', '논리 일관성', '서로 모순되는 내용, 용어 통일'),
    criterion('feasibility', '실현 가능성', '일정, 인력, 기술 제약'),
    criterion('evidence', '근거 신뢰도', '수치와 주장의 출처'),
    criterion('verifiable', '검증 가능성', '모호한 표현, 측정할 수 있는 기준'),
  ],
  paper: [
    criterion('contribution', '목적과 기여', '연구 문제, 기존 방법과의 차이, 직접 한 일'),
    criterion('related', '선행 연구', '최근 연구와의 비교, 서지 정보'),
    criterion('reproducibility', '재현 가능성', '데이터 출처와 수량, 모델과 학습 설정'),
    criterion('evaluation', '실험 설계', '데이터 분리, 지표 정의, 비교 실험'),
    criterion('results', '결과 해석', '결론이 결과에서 이어지는지, 한계'),
    criterion('figures', '그림과 표', '본문과 값이 같은지, 축과 범례'),
    criterion('writing', '문장과 형식', '빠진 말, 용어 정의, 문장 길이'),
  ],
  doc: [
    criterion('source', '출처 신뢰도', '출처 표기, 출처의 수준'),
    criterion('recency', '최신성', '날짜 표기, 오래된 정보'),
    criterion('reasoning', '근거와 결론', '결론이 근거에서 이어지는지'),
    criterion('objectivity', '객관성', '과장, 단정, 한쪽에 치우친 서술'),
    criterion('structure', '구성', '제목 구조, 문단 길이, 흐름'),
    criterion('clarity', '전달력', '문장 길이, 반복, 쉬운 표현'),
  ],
};

export const KIND_NAME = labels({ code: '코드', plan: '기획서', paper: '논문', doc: '글' });
/** 위치를 사람이 찾기 쉬운 말로 바꾼다. 쪽이 있는 문서는 줄 번호가 의미 없다. */
export const placeName = ({ file, line, page }: { file: string; line?: number; page?: number }) => page ? say`${file} ${page}쪽` : line ? say`${file} ${line}번째 줄` : file;
export const HOW_NAME = labels({ run: '실행으로 확인', tool: '도구로 측정', ai: 'AI 판단' });
export const SEVERITY_NAME = labels({ critical: '심각', major: '보통', minor: '가벼움' });
