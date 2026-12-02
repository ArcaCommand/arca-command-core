import { registerCommand } from '../registry.js';
import { SettingsPanel } from './panel.js';

/**
 * 설정 화면. 명령어 엔진을 쓰는 스크립트마다 설정 그룹 하나가 있다(bridge.js가 그 스크립트의 명령어·공통 설정으로 만들어 registerSettings로 등록한다).
 * 머리의 `명령어 | 라이브러리 | 정보`로 보기를 나눈다.
 * - 명령어 보기: 위에 스크립트 탭, 왼쪽 목록 맨 위에 `공통 설정`(제목 없이 구분선으로 나눔)과 그 아래 명령어(등록한 순서), 오른쪽에 켜기/끄기·세부 설정·동작.
 * - 라이브러리 보기: 왼쪽에 없는 라이브러리·라이브러리 스크립트·라이브러리를 주고받는 명령어 스크립트, 오른쪽에 제공하는 것·필요한 것·설정.
 *   라이브러리 스크립트는 명령어(items) 없이 라이브러리만 주고받는 스크립트로, 명령어 보기의 탭에는 보이지 않는다.
 * - 정보 보기: 왼쪽에 엔진 자신(config의 about)과 이어진 스크립트(bridge.js가 setConnections로 알린다), 오른쪽에 버전·메시지 프로토콜 버전·호환성.
 *   메시지 프로토콜 버전이 달라 이어지지 않은 스크립트도 여기에만 보인다. 등록한 스크립트가 없어도 이 보기는 열린다.
 *
 * 화면은 그리기만 하고 값을 저장하지 않는다. 값 읽기·바꾸기·기본값으로 돌리기·동작 실행은 그 스크립트에 메시지로 묻는다
 * (GM 저장소는 스크립트마다 따로라서, 한 스크립트가 다른 스크립트의 값을 읽거나 쓸 수 없기 때문이다. 저장은 arca-command-client가 한다).
 * 명령어 항목은 등록 키(k)로 가리키고, 공통 설정은 섹션 id로 따로 가리킨다(함수도 나눈다).
 *
 * @typedef {import('../registry.js').Place} Place
 *
 * @typedef {object} SettingsScript  스크립트 하나의 설정 그룹
 * @property {string} id
 * @property {string} name           탭에 보일 이름
 * @property {string} version
 * @property {SettingsItem[]} items  목록에 보일 명령어 (이 순서대로)
 * @property {CommonSection[]} [common]  공통 설정. 모든 섹션을 왼쪽 목록 맨 위의 `공통 설정` 하나에 모아 보인다
 * @property {Partial<Record<Place, { label: string, title: string }>>} [placeLabels]
 *   쓸 수 있는 곳의 이름과 풀이 (없으면 엔진의 기본 이름)
 * @property {() => SettingsState} read  지금 값
 * @property {(id: string, enabled: boolean) => void | Promise<unknown>} setEnabled  명령어(id: 항목 id) 켜기/끄기
 * @property {(id: string, key: string, value: unknown) => void | Promise<unknown>} setOption
 * @property {(id: string) => void | Promise<unknown>} reset  그 명령어의 바꾼 값을 지워 기본값으로
 * @property {(id: string, key: string) => Promise<string | void>} runAction  명령어의 동작 버튼. 돌려준 글자를 안내에 보인다
 * @property {(section: string, key: string, value: unknown) => void | Promise<unknown>} setCommonOption  공통 설정 값
 * @property {(section?: string) => void | Promise<unknown>} resetCommon  공통 설정을 기본값으로 (섹션이 없으면 모두)
 * @property {(section: string, key: string) => Promise<string | void>} runCommonAction  공통 설정의 동작 버튼
 * @property {() => void | Promise<unknown>} resetAll  그 스크립트의 명령어·공통 설정을 모두 기본값으로
 * @property {() => LibraryInfo | null} [libraries]
 *   스크립트끼리 주고받는 라이브러리(bridge.js가 채운다). 제공하거나 필요한 것이 있으면 라이브러리 보기에 보인다
 *
 * @typedef {object} CommonSection  공통 설정의 섹션 하나 (예전의 의존 모듈 하나). 켜고 끄지 않는다
 * @property {string} id
 * @property {string} [title]        섹션 제목 (없으면 제목 없이 상자만)
 * @property {string} [description]
 * @property {SettingOption[]} [options]
 * @property {SettingAction[]} [actions]
 *
 * @typedef {{ key: string, label: string, description?: string, busyText?: string }} SettingAction  동작 버튼
 * @typedef {object} LibraryInfo
 * @property {{ name: string, version: string, description: string, users: { id: string, name: string }[] }[]} provides  제공하는 서비스
 * @property {LibraryRequirement[]} requires  필요한 서비스 (info.requires와, 거기 없이 use만 한 것은 optional)
 *
 * @typedef {object} LibraryRequirement
 * @property {string} service
 * @property {string} name       보일 이름
 * @property {string} [version]  필요한 버전
 * @property {boolean} [optional] 없어도 되는 것 (requires에 적지 않고 use만 함)
 * @property {'ready' | 'missing' | 'version'} status
 * @property {string} [have]     제공하는 쪽의 버전
 * @property {{ id: string, name: string }} [provider]
 * @property {string} [installUrl]
 *
 * @typedef {object} SettingsItem  명령어 하나
 * @property {string} id             등록 키 (bridge.js)
 * @property {string} name           목록에 보일 이름 (명령어의 title, 없으면 '/tlist')
 * @property {string} [command]      명령어 (예: '/tlist'). name과 다르면 상세 제목 옆에 보인다
 * @property {string} [description]
 * @property {Place[]} places        쓸 수 있는 곳
 * @property {SettingOption[]} [options]
 * @property {SettingAction[]} [actions]
 *
 * @typedef {object} SettingOption  세부 설정 하나
 * @property {string} key
 * @property {string} label
 * @property {string} [description]
 * @property {'toggle' | 'select'} type
 * @property {{ value: string, label: string }[]} [choices]  select의 선택지
 *
 * @typedef {object} Connection  이어진(또는 메시지 프로토콜 버전이 달라 연결하지 않은) 스크립트 하나
 * @property {string} id         스크립트 id (설정 그룹의 id와 같다)
 * @property {string} name
 * @property {string} version
 * @property {number} protocol   스크립트의 메시지 프로토콜 버전
 * @property {boolean} compatible 메시지 프로토콜 버전이 같아 이어졌는지
 * @property {number} commands   등록한 명령어 수
 *
 * @typedef {object} SettingsState
 * @property {Record<string, boolean>} enabled                명령어(항목 id)가 켜져 있는지
 * @property {Record<string, Record<string, unknown>>} options 명령어의 세부 설정 값
 * @property {Record<string, boolean>} custom                 명령어에 기본값과 다르게 바꾼 값이 있는지
 * @property {{ options: Record<string, Record<string, unknown>>, custom: Record<string, boolean> }} common  공통 설정 (섹션 id →)
 */

/** @type {SettingsScript[]} */
const scripts = [];
/** @type {SettingsPanel | null} */
let panel = null;
/** 정보 보기에 보일 스크립트 (bridge.js가 정한다) @type {() => Connection[]} */
let connections = () => [];

/**
 * 정보 보기의 이어진 스크립트 목록을 줄 함수를 정한다. 목록이 바뀌면 refreshSettings를 호출한다
 * @param {() => Connection[]} fn
 */
export function setConnections(fn) {
  connections = fn;
  panel?.refresh();
}

/**
 * 스크립트의 설정 그룹을 등록한다. 등록한 순서대로 탭이 놓인다
 * @param {SettingsScript} script
 * @param {AbortSignal} signal abort되면 뺀다
 */
export function registerSettings(script, signal) {
  if (signal.aborted) return;
  // 탭은 이름순으로 둔다 (스크립트가 이어지는 순서는 뜨는 순서에 따라 바뀐다)
  scripts.push(script);
  scripts.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  panel?.refresh();
  signal.addEventListener(
    'abort',
    () => {
      const i = scripts.indexOf(script);
      if (i >= 0) scripts.splice(i, 1);
      panel?.refresh();
    },
    { once: true },
  );
}

/** 열려 있는 설정 화면을 지금 값으로 리렌더한다 (스크립트의 값이 화면 밖에서 바뀌었을 때) */
export function refreshSettings() {
  panel?.refresh();
}

/**
 * 설정 화면을 연다 (스크립트의 메뉴 등에서). 등록한 스크립트가 없으면 정보 보기로 연다
 * @param {string} [scriptId] 이 스크립트의 탭을 연다 (없거나 모르는 id면 보던 탭)
 */
export function openSettings(scriptId) {
  panel ??= new SettingsPanel(scripts, () => connections());
  panel.open(scriptId);
}

/**
 * 설정 화면과 `/settings`(`/설정`) 명령어를 둔다. startCommands가 호출한다.
 * 입력 필드에서는 명령어 글자를 지우고 연다. 글쓰기 화면에서는 포커스가 늘 본문에 있어 명령어 팔레트를 열기 어렵기 때문이다.
 * 설정 화면을 닫으면 포커스가 연 자리(명령어를 친 자리)로 돌아온다
 * @param {AbortSignal} signal
 */
export function setupSettings(signal) {
  registerCommand(
    {
      name: 'settings',
      aliases: ['설정'],
      places: ['body', 'comment', 'palette'],
      description: '설정 열기',
      paletteDescription: '스크립트 기능 켜기·끄기 (/설정)',
      glyph: '⚙️',
      usage: 'Enter 설정 열기',
      noArgs: true,
      enter(ctx) {
        ctx.remove();
        openSettings();
      },
      run: () => openSettings(),
    },
    signal,
  );
  signal.addEventListener(
    'abort',
    () => {
      panel?.destroy();
      panel = null;
    },
    { once: true },
  );
}
