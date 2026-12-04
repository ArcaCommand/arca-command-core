import path from 'node:path';
import { PACKAGE_MANAGERS } from './package-managers.js';

/**
 * 생성할 프로젝트의 설정
 * @typedef {object} ProjectOptions
 * @property {string} id           스크립트 id (클라이언트 id·설정 탭·package.json name). 영문 소문자·숫자·`-`
 * @property {string} displayName  설정 화면·안내에 보일 이름
 * @property {string} scriptName   유저스크립트 @name·빌드 파일 이름·로그 접두어
 * @property {string} description
 * @property {string} author       비어 있어도 된다
 * @property {string} namespace    @namespace
 * @property {string} repo         GitHub 저장소 주소 (https://github.com/<owner>/<repo>). 비어 있어도 된다
 * @property {number} port         개발 서버 포트
 * @property {string} pm           패키지 매니저
 * @property {string | null} pmVersion package.json packageManager에 적을 버전 (모르면 적지 않는다)
 * @property {boolean} ui          화면(대화상자) 예제를 넣을지
 * @property {boolean} release     GitHub Release 워크플로를 넣을지
 */

export const DEFAULT_PORT = 3260;
export const DEFAULT_DIR = 'arca-command-script';

/** 생성되는 코드의 따옴표·템플릿 문자열·셸 인자에 그대로 들어가므로 받지 않는 글자 */
const UNSAFE_TEXT = /['"`$\\\r\n]/;

/** @param {string} dir */
export function idFromDir(dir) {
  const base = path.basename(path.resolve(dir));
  const id = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^[^a-z]+|-+$/g, '');
  return id || DEFAULT_DIR;
}

/** `my-script` → `MyScript` @param {string} id */
export const scriptNameFromId = (id) => id.replace(/(^|-)([a-z0-9])/g, (_, __, c) => c.toUpperCase());

/** @param {string} id */
export function validateId(id) {
  if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(id)) return '스크립트 id는 영문 소문자로 시작하고 영문 소문자·숫자·하이픈(-)만 씁니다 (예: my-script)';
  if (id.length > 64) return '스크립트 id는 64자까지 씁니다';
  return null;
}

/** @param {string} name */
export function validateScriptName(name) {
  if (!/^[A-Za-z][A-Za-z0-9]*$/.test(name)) return '유저스크립트 이름은 영문자로 시작하고 영문자·숫자만 씁니다 (빌드 파일 이름이 됩니다. 예: MyScript)';
  return null;
}

/**
 * @param {string} label 질문 이름 (오류 문구에 쓴다)
 * @param {string} text
 * @param {{ required?: boolean }} [opts]
 */
export function validateText(label, text, { required = false } = {}) {
  if (required && !text.trim()) return `${label}을(를) 적습니다`;
  if (UNSAFE_TEXT.test(text)) return `${label}에는 따옴표(' " \`)·$·역슬래시·줄바꿈을 쓰지 않습니다`;
  return null;
}

/**
 * GitHub 저장소 주소를 `https://github.com/<owner>/<repo>`로 맞춘다. 비었으면 ''. 맞지 않으면 null
 * @param {string} input
 */
export function normalizeRepo(input) {
  const s = input.trim();
  if (!s) return '';
  const m = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(s) ?? /^([\w.-]+)\/([\w.-]+)$/.exec(s);
  return m ? `https://github.com/${m[1]}/${m[2]}` : null;
}

/** @param {string | number} input */
export function validatePort(input) {
  const n = Number(input);
  if (!Number.isInteger(n) || n < 1024 || n > 65535) return '포트는 1024~65535 사이의 정수입니다';
  return null;
}

/** @param {string} pm */
export function validatePm(pm) {
  return PACKAGE_MANAGERS.includes(pm) ? null : `패키지 매니저는 ${PACKAGE_MANAGERS.join('·')} 중 하나입니다`;
}

/**
 * 모든 값을 검사한다
 * @param {ProjectOptions} o
 * @returns {string[]} 오류 문구 (없으면 빈 배열)
 */
export function validateOptions(o) {
  return [
    validateId(o.id),
    validateText('표시 이름', o.displayName, { required: true }),
    validateScriptName(o.scriptName),
    validateText('설명', o.description, { required: true }),
    validateText('작성자', o.author),
    validateText('namespace', o.namespace, { required: true }),
    o.repo && normalizeRepo(o.repo) !== o.repo ? 'GitHub 저장소 주소는 https://github.com/<owner>/<repo> 모양입니다' : null,
    validatePort(o.port),
    validatePm(o.pm),
  ].filter((e) => e !== null);
}
