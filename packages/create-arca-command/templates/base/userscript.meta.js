{{#repo}}
const REPO = '{{repo}}';
/** 가장 최근 Release의 파일 주소{{#release}} (.github/workflows/release.yml이 올린다){{/release}} */
const RELEASE = `${REPO}/releases/latest/download`;

{{/repo}}
/**
 * 유저스크립트 메타데이터 (==UserScript== 헤더). vite.config.js가 vite-plugin-monkey에 넘긴다.
 * @grant는 코드에서 쓴 GM_* API로 자동으로 채운다(vite.config.js의 autoGrant).
 * @param {{ version: string, debug: boolean }} build
 */
export default function userscriptMeta({ version, debug }) {
  return {
    name: '{{scriptName}}',
    namespace: '{{namespace}}',
{{#author}}
    author: '{{author}}',
{{/author}}
    license: 'MIT',
    version,
    description: `{{description}}${debug ? ' (디버그 빌드)' : ''}`,
    match: ['https://arca.live/b/*'],
    'run-at': 'document-idle',
    // 외부 서버에 요청(GM_xmlhttpRequest)하면 그 도메인을 적는다. 예: connect: ['example.com'],
    grant: [],
{{#repo}}
    homepageURL: REPO,
    supportURL: `${REPO}/issues`,
    // 배포 빌드만 GitHub Releases에서 업데이트한다.
    // 디버그 빌드·개발 서버로 설치한 것이 배포본으로 바뀌지 않게 넣지 않는다
    ...(debug ? {} : { updateURL: `${RELEASE}/{{scriptName}}.meta.js`, downloadURL: `${RELEASE}/{{scriptName}}.user.js` }),
{{/repo}}
  };
}
