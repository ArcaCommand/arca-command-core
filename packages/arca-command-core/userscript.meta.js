/** 저장소 주소. 설정 화면의 정보 보기(릴리스 노트·저장소·새 버전 확인)도 쓴다 (vite.config.js가 __REPO_URL__로 넣는다) */
export const REPO = 'https://github.com/ArcaCommand/arca-command-core';
/** 가장 최근 Release의 파일 주소. 다른 스크립트의 안내 배너도 이 주소의 ArcaCommand.user.js를 연다 (arca-command-client의 ARCA_COMMAND_INSTALL_URL, 바꾸면 함께 고친다) */
export const RELEASE = `${REPO}/releases/latest/download`;

/**
 * 유저스크립트 메타데이터 (==UserScript== 헤더). vite.config.js가 vite-plugin-monkey에 넘긴다.
 * @param {{ version: string, debug: boolean }} build
 */
export default function userscriptMeta({ version, debug }) {
  return {
    name: 'ArcaCommand',
    namespace: 'LeKAKiD',
    author: 'LeKAKiD',
    license: 'MIT',
    version,
    description: `아카커맨드: 아카라이브에서 / 명령어를 쓰게 하는 엔진${debug ? ' (디버그 빌드)' : ''}`,
    match: ['https://arca.live/b/*'],
    'run-at': 'document-idle',
    // twemoji 이미지 (command/ui/twemoji.js), 새 버전 확인 (설정 화면의 정보 보기, host.js)
    connect: ['cdn.jsdelivr.net', 'api.github.com'],
    grant: [],
    homepageURL: REPO,
    supportURL: `${REPO}/issues`,
    // 배포 빌드만 GitHub Releases(.github/workflows/release.yml이 올린다)에서 업데이트한다.
    // 디버그 빌드·개발 서버로 설치한 것이 배포본으로 바뀌지 않게 넣지 않는다
    ...(debug ? {} : { updateURL: `${RELEASE}/ArcaCommand.meta.js`, downloadURL: `${RELEASE}/ArcaCommand.user.js` }),
  };
}
