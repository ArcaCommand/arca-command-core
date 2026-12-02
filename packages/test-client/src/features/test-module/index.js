/**
 * 테스트 모듈 (의존 모듈). 설정 화면의 `공통 설정`(동작 버튼·세부 설정)과, 기능의 requires를 테스트한다.
 * 데이터는 api.js로 준다.
 * @type {import('../index.js').Feature}
 */
export default {
  id: 'test-module',
  name: '테스트 모듈',
  description: '테스트 명령어(/tlist·/tgrid)가 함께 쓰는 과일 데이터. 설정 화면의 공통 설정·동작 버튼을 테스트한다.',
  pages: ['list', 'article', 'write', 'edit', 'other'],
  defaultEnabled: true,
  library: true,
  options: [{ key: 'note', label: '테스트용 값', description: '저장·기본값 되돌리기를 테스트하는 값 (동작은 없다)', type: 'toggle', default: false }],
  actions: [
    {
      key: 'ping',
      label: '응답 확인',
      description: '1초 뒤 응답한다',
      busyText: '확인하는 중…',
      async run() {
        await new Promise((r) => setTimeout(r, 1000));
        return `응답했습니다 (${new Date().toLocaleTimeString('ko-KR')})`;
      },
    },
  ],
};
