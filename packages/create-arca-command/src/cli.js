import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import {
  DEFAULT_DIR,
  DEFAULT_PORT,
  idFromDir,
  normalizeRepo,
  scriptNameFromId,
  validateId,
  validateOptions,
  validatePm,
  validatePort,
  validateScriptName,
  validateText,
} from './options.js';
import { PACKAGE_MANAGERS, detectPackageManager, pmCommands, resolvePmVersion } from './package-managers.js';
import { generateFiles, isEmptyDir, writeFiles } from './generate.js';

const HELP = `아카커맨드 명령어 스크립트 프로젝트를 만든다.

사용법: create-arca-command [폴더] [옵션]
  예: pnpm create arca-command my-script
      npm create arca-command@latest my-script -- --pm npm --yes

옵션 (주지 않은 것은 묻는다. --yes면 묻지 않고 기본값을 쓴다)
  --id <id>                스크립트 id (영문 소문자·숫자·-, 기본: 폴더 이름)
  --name <이름>            설정 화면에 보일 이름 (기본: id)
  --script-name <이름>     유저스크립트 @name·빌드 파일 이름 (기본: id를 MyScript 모양으로)
  --description <설명>     유저스크립트 설명
  --author <작성자>        @author·LICENSE (기본: git config user.name)
  --namespace <값>         @namespace (기본: 작성자, 없으면 id)
  --repo <주소>            GitHub 저장소 (https://github.com/<owner>/<repo> 또는 owner/repo). 있으면 업데이트 주소를 넣는다
  --port <포트>            개발 서버 포트 (기본: ${DEFAULT_PORT})
  --pm <매니저>            ${PACKAGE_MANAGERS.join(' | ')} (기본: create를 실행한 매니저)
  --ui / --no-ui           화면(대화상자) 예제 /hellobox를 넣을지 (기본: 넣음)
  --release / --no-release GitHub Release 배포 워크플로를 넣을지 (기본: 저장소 주소가 있으면 넣음)
  --install / --no-install 다 만든 뒤 의존성을 설치할지 (기본: 설치함)
  -y, --yes                묻지 않는다
  -h, --help               이 도움말`;

const FLAGS = /** @type {const} */ ({
  id: { type: 'string' },
  name: { type: 'string' },
  'script-name': { type: 'string' },
  description: { type: 'string' },
  author: { type: 'string' },
  namespace: { type: 'string' },
  repo: { type: 'string' },
  port: { type: 'string' },
  pm: { type: 'string' },
  ui: { type: 'boolean' },
  'no-ui': { type: 'boolean' },
  release: { type: 'boolean' },
  'no-release': { type: 'boolean' },
  install: { type: 'boolean' },
  'no-install': { type: 'boolean' },
  yes: { type: 'boolean', short: 'y' },
  help: { type: 'boolean', short: 'h' },
});

/**
 * 명령줄을 읽는다. `--ui`·`--no-ui`처럼 켜고 끄는 것은 true·false·undefined(주지 않음)로
 * @param {string[]} argv
 */
export function readArgs(argv) {
  const { values, positionals } = parseArgs({ args: argv, options: FLAGS, allowPositionals: true, strict: true });
  /** @param {string} key */
  const toggle = (key) => (values[`no-${key}`] ? false : values[key] ? true : undefined);
  return {
    dir: positionals[0],
    id: values.id,
    displayName: values.name,
    scriptName: values['script-name'],
    description: values.description,
    author: values.author,
    namespace: values.namespace,
    repo: values.repo,
    port: values.port,
    pm: values.pm,
    ui: toggle('ui'),
    release: toggle('release'),
    install: toggle('install'),
    yes: Boolean(values.yes),
    help: Boolean(values.help),
  };
}

/** git config user.name (없으면 '') */
function gitUserName() {
  try {
    return execFileSync('git', ['config', 'user.name'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

/**
 * 질문하는 쪽. 묻지 않을 때(--yes, 터미널이 아님)는 기본값을 그대로 돌려준다
 * @param {boolean} interactive
 * @param {{ input?: NodeJS.ReadableStream, output?: NodeJS.WritableStream, terminal?: boolean }} [streams] 테스트에서 바꾼다
 */
export function createAsker(interactive, { input = process.stdin, output = process.stdout, terminal } = {}) {
  const rl = interactive ? createInterface({ input, output, terminal }) : null;
  // rl.question은 질문하기 전에 들어온 줄(파이프로 한꺼번에 넣은 답)을 놓치므로 줄을 차례로 꺼내 읽는다
  const lines = rl?.[Symbol.asyncIterator]();
  /** @param {string} message */
  const say = (message) => output.write(`${message}
`);
  /** @param {string} prompt */
  async function question(prompt) {
    // 질문을 readline의 프롬프트로 둔다. 따로 출력하면 백스페이스 등으로 줄을 다시 그릴 때 readline이 질문까지 지운다
    /** @type {NonNullable<typeof rl>} */ (rl).setPrompt(prompt);
    /** @type {NonNullable<typeof rl>} */ (rl).prompt();
    const next = await /** @type {AsyncIterator<string>} */ (lines).next();
    if (next.done) throw new Error('입력이 끝나 더 묻지 못했습니다');
    return next.value;
  }
  /**
   * @param {string} label
   * @param {string} fallback
   * @param {(v: string) => string | null} [validate]
   */
  async function text(label, fallback, validate = () => null) {
    if (!rl) return fallback;
    for (;;) {
      const answer = (await question(`${label}${fallback ? ` (${fallback})` : ''}: `)).trim() || fallback;
      const err = validate(answer);
      if (!err) return answer;
      say(`  ${err}`);
    }
  }
  /** @param {string} label @param {boolean} fallback */
  async function yesNo(label, fallback) {
    if (!rl) return fallback;
    for (;;) {
      const answer = (await question(`${label} (${fallback ? 'Y/n' : 'y/N'}): `)).trim().toLowerCase();
      if (!answer) return fallback;
      if (['y', 'yes', 'ㅛ'].includes(answer)) return true;
      if (['n', 'no', 'ㅜ'].includes(answer)) return false;
      say('  y 또는 n으로 답합니다');
    }
  }
  /** @param {string} label @param {readonly string[]} choices @param {string} fallback */
  async function choose(label, choices, fallback) {
    if (!rl) return fallback;
    return text(`${label} [${choices.join(' / ')}]`, fallback, (v) => (choices.includes(v) ? null : `${choices.join(' / ')} 중 하나를 적습니다`));
  }
  return { text, yesNo, choose, close: () => rl?.close() };
}

/**
 * 받은 값이 있으면 그것을 검사해 쓰고(틀리면 던진다), 없으면 묻는다
 * @param {string | undefined} given
 * @param {() => Promise<string>} ask
 * @param {(v: string) => string | null} validate
 */
async function pick(given, ask, validate) {
  if (given === undefined) return ask();
  const err = validate(given);
  if (err) throw new Error(err);
  return given;
}

/**
 * @param {string[]} argv
 * @param {{ env?: NodeJS.ProcessEnv, cwd?: string, interactive?: boolean }} [ctx]
 */
export async function main(argv, { env = process.env, cwd = process.cwd(), interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY) } = {}) {
  const args = readArgs(argv);
  if (args.help) {
    console.log(HELP);
    return 0;
  }
  const asking = interactive && !args.yes;
  const ask = createAsker(asking);
  try {
    if (asking) console.log('아카커맨드 명령어 스크립트를 만듭니다. Enter를 누르면 괄호 안의 값을 씁니다.\n');
    const dirInput = await pick(args.dir, () => ask.text('만들 폴더', DEFAULT_DIR, (v) => (v ? null : '폴더를 적습니다')), (v) => (v ? null : '폴더를 적습니다'));
    const dir = path.resolve(cwd, dirInput);
    if (!isEmptyDir(dir)) throw new Error(`폴더가 비어 있지 않습니다: ${dir}`);

    const id = await pick(args.id, () => ask.text('스크립트 id', idFromDir(dir), validateId), validateId);
    const textCheck = (label, required = false) => (v) => validateText(label, v, { required });
    const displayName = await pick(args.displayName, () => ask.text('설정 화면에 보일 이름', id, textCheck('이름', true)), textCheck('이름', true));
    const scriptName = await pick(args.scriptName, () => ask.text('유저스크립트 이름 (@name·파일 이름)', scriptNameFromId(id), validateScriptName), validateScriptName);
    const description = await pick(
      args.description,
      () => ask.text('설명', `${displayName}: 아카커맨드 명령어 스크립트`, textCheck('설명', true)),
      textCheck('설명', true),
    );
    const author = await pick(args.author, () => ask.text('작성자', gitUserName(), textCheck('작성자')), textCheck('작성자'));
    const namespace = args.namespace ?? (author || id);
    const repoCheck = (v) => (normalizeRepo(v) === null ? 'https://github.com/<owner>/<repo> 또는 owner/repo 모양으로 적습니다' : null);
    const repo = /** @type {string} */ (normalizeRepo(await pick(args.repo, () => ask.text('GitHub 저장소 주소 (없으면 Enter)', '', repoCheck), repoCheck)));
    const port = Number(await pick(args.port, () => ask.text('개발 서버 포트', String(DEFAULT_PORT), validatePort), validatePort));

    const detected = detectPackageManager(env.npm_config_user_agent);
    const pm = await pick(args.pm, () => ask.choose('패키지 매니저', PACKAGE_MANAGERS, detected?.name ?? 'npm'), validatePm);
    const ui = args.ui ?? (await ask.yesNo('화면(대화상자) 예제 /hellobox를 넣을까요?', true));
    const release = args.release ?? (await ask.yesNo('GitHub Release 배포 워크플로를 넣을까요?', Boolean(repo)));
    const install = args.install ?? (await ask.yesNo(`다 만든 뒤 의존성을 설치할까요? (${pmCommands(pm).install})`, true));

    /** @type {import('./options.js').ProjectOptions} */
    const options = { id, displayName, scriptName, description, author, namespace, repo, port, pm, pmVersion: resolvePmVersion(pm, detected), ui, release };
    const errors = validateOptions(options);
    if (errors.length) throw new Error(errors.join('\n'));

    const files = generateFiles(options);
    writeFiles(dir, files);
    console.log(`\n${dir}에 ${files.size}개 파일을 만들었습니다.`);

    let installed = false;
    if (install) {
      console.log(`\n${pmCommands(pm).install}\n`);
      const r = spawnSync(pmCommands(pm).install, { cwd: dir, stdio: 'inherit', shell: true });
      installed = r.status === 0;
      if (!installed) console.log(`\n의존성을 설치하지 못했습니다. 폴더에서 \`${pmCommands(pm).install}\`을 다시 실행합니다.`);
    }

    // 실행한 곳 아래면 상대 경로, 아니면 절대 경로로 보인다
    const relative = path.relative(cwd, dir);
    const rel = !relative ? '.' : relative.startsWith('..') || path.isAbsolute(relative) ? dir : relative;
    const run = pmCommands(pm).run;
    console.log(`
다음 단계:
  cd ${rel.includes(' ') ? `"${rel}"` : rel}${installed ? '' : `\n  ${pmCommands(pm).install}`}
  ${run} dev
  Tampermonkey에서 http://localhost:${port}/__vite-plugin-monkey.install.user.js 를 열어 설치합니다 (아카커맨드도 설치되어 있어야 합니다)
  아카라이브 글쓰기 화면에서 /hello${ui ? ', /hellobox' : ''}를 쳐 봅니다
${options.pmVersion ? '' : `\npackage.json에 packageManager를 적지 못했습니다(${pm} 버전을 알 수 없음). 필요하면 직접 적습니다.\n`}`);
    return 0;
  } finally {
    ask.close();
  }
}
