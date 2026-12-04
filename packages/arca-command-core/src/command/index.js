import { configure } from './config.js';
import { watchTypedSlash } from './field/typed-slash.js';
import { setupCommandPalette } from './palette/index.js';
import { setupFieldCommands } from './field/index.js';
import { setupSettings } from './settings/index.js';
import { startBridge } from './bridge.js';

/**
 * 명령어 엔진의 입구. 엔진 밖(host.js)은 이 파일만 import한다.
 * 엔진은 사이트·홀로라이브·멤버를 모르고 platform/과 arca-command-client/protocol 말고는 아무것도 import하지 않는다.
 *
 * 명령어는 registerCommand로 한 번 등록하고, places에 적은 곳에서 쓸 수 있다.
 * - 입력 필드(body·comment): 바로 실행하는 입력 필드에서 친 `/`부터 엔진이 키를 받아 명령어 목록·후보·그리드를 보이고,
 *   명령어의 suggest·enter·pick을 호출한다 (field/index.js)
 * - 명령어 팔레트(palette): 입력 필드가 아닌 곳에서 `/`를 누르면 뜬다. 고른 뒤 명령어의 run을 호출한다
 * 입력 변환: 등록해 둔 동안 사용자가 입력 필드에 친 글자마다 변환의 transform을 불러 그 자리 글자를 바꾼다 (transforms.js, field/transform.js)
 * 설정 화면: 엔진을 쓰는 스크립트마다 하나씩, 그 스크립트가 등록한 명령어와 공통 설정을 보인다(bridge.js가 만들어 registerSettings로 등록한다).
 *   값의 저장은 각 스크립트(arca-command-client)가 한다 (settings/index.js)
 *
 * 다른 스크립트는 이 파일을 import하지 않고 arca-command-client로 메시지를 보내 등록한다(bridge.js가 받아 아래 레지스트리에 넣는다).
 * 아래 registerCommand·registerSettings는 엔진 안(`/settings`)에서만 쓴다.
 */

export { registerCommand } from './registry.js';
export { registerSettings, openSettings } from './settings/index.js';
export { isCommandField } from './field/text-field.js';
export { fromWire, PROTOCOL } from 'arca-command-client/protocol';

/**
 * @typedef {import('./registry.js').CommandDef} CommandDef
 * @typedef {import('./registry.js').Candidate} Candidate
 * @typedef {import('./registry.js').CandidateGroup} CandidateGroup
 * @typedef {import('./registry.js').SuggestContext} SuggestContext
 * @typedef {import('./registry.js').SuggestResult} SuggestResult
 * @typedef {import('./registry.js').FieldContext} FieldContext
 * @typedef {import('./registry.js').Result} Result
 * @typedef {import('./command-line.js').FlagSpec} FlagSpec
 * @typedef {import('./command-line.js').ArgSpec} ArgSpec
 * @typedef {import('./field/text-field.js').Spot} Spot
 * @typedef {import('./config.js').CommandConfig} CommandConfig
 * @typedef {import('./settings/index.js').SettingsScript} SettingsScript
 * @typedef {import('./settings/index.js').SettingsItem} SettingsItem
 * @typedef {import('./settings/index.js').SettingOption} SettingOption
 * @typedef {import('./settings/index.js').SettingsState} SettingsState
 */

/**
 * 엔진을 시작한다. 한 번 호출한다. 다른 스크립트는 이 뒤에 메시지로 이어진다(먼저 떠 있었으면 ready를 받고 등록한다).
 * @param {Partial<import('./config.js').CommandConfig> & {
 *   fields?: boolean,
 *   info?: Record<string, unknown>,
 *   services?: Record<string, import('./bridge.js').Service>,
 *   onMismatch?: (client: { name: string, version: string }, protocol: number) => void,
 *   signal: AbortSignal,
 * }} options
 *   fields: 입력 필드 명령어를 받을지 (바로 실행하는 입력 필드가 있는 페이지에서만 true).
 *   info: 다른 스크립트에 처음 알릴 것 (page 등). services: 다른 스크립트가 호출할 수 있는 기능 (toast·upload 등).
 *   signal: abort되면 화면과 핸들러를 거둔다
 * @returns {{ themeChanged: () => void }} themeChanged: 사이트 테마가 바뀌면 호출한다
 */
export function startCommands({ fields = true, info = {}, services = {}, onMismatch, signal, ...config }) {
  configure(config);
  // 입력 필드 명령어는 사용자가 직접 친 `/`에서만 동작한다
  watchTypedSlash(signal);
  setupCommandPalette(signal);
  setupSettings(signal);
  if (fields) setupFieldCommands(signal);
  return startBridge({ info, services, onMismatch, signal });
}
