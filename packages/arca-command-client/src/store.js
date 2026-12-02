/**
 * 명령어·공통 설정의 값 저장 (createClient의 storage). 스크립트의 GM 저장소에 둔다.
 * - 명령어: 키는 명령어 이름 그대로. 값은 `{ enabled?: boolean, options?: { 설정-key: 값 } }`
 * - 공통 설정: 키는 `common:<섹션 id>`. 값은 `{ options?: { 설정-key: 값 } }`
 * 사용자가 기본값과 다르게 바꾼 것만 저장한다. 그래서 나중에 기본값을 바꾸면 손대지 않은 값에는 새 기본값이 그대로 적용된다.
 * 없어진 명령어의 값은 지우지 않는다(명령어가 언제 다 등록되는지 모른다). 등록된 것만 읽으므로 화면에는 보이지 않는다.
 *
 * @typedef {object} SettingStorage  저장 함수 (Tampermonkey의 GM_getValue·GM_setValue)
 * @property {(key: string, fallback: any) => any} get
 * @property {(key: string, value: any) => void} set
 *
 * @typedef {object} OptionDef  세부 설정 하나
 * @property {string} key           값의 이름 (ctx.options의 키)
 * @property {string} label         설정 화면에 보일 이름
 * @property {string} [description] 이름 아래 흐리게 보일 설명
 * @property {'toggle' | 'select'} type toggle: 켜기/끄기(boolean), select: choices 중 하나
 * @property {any} default
 * @property {{ value: string, label: string }[]} [choices] select의 선택지
 */

/** 저장 함수가 없을 때: 메모리에만 둔다 (새로 고치면 사라진다) @returns {SettingStorage} */
function memoryStorage() {
  const map = new Map();
  return { get: (k, fallback) => (map.has(k) ? map.get(k) : fallback), set: (k, v) => void map.set(k, v) };
}

/** 저장된 값이 그 설정에 쓸 수 있는 값인지 (선택지가 없어졌을 때 등) @param {OptionDef} opt @param {unknown} v */
function isValid(opt, v) {
  if (opt.type === 'toggle') return typeof v === 'boolean';
  return !!opt.choices?.some((c) => c.value === v);
}

/** @param {SettingStorage} [storage] */
export function createSettingStore(storage = memoryStorage()) {
  /** @param {string} key @returns {{ enabled?: boolean, options?: Record<string, unknown> }} */
  function read(key) {
    const v = storage.get(key, null);
    return v && typeof v === 'object' ? v : {};
  }

  /** 비었으면 null로 지운다 @param {string} key @param {{ enabled?: boolean, options?: Record<string, unknown> }} entry */
  function write(key, entry) {
    const out = { ...entry };
    if (!out.options || !Object.keys(out.options).length) delete out.options;
    storage.set(key, Object.keys(out).length ? out : null);
  }

  /**
   * 세부 설정 값. 바꾸지 않았거나 쓸 수 없는 값이면 기본값이다
   * @param {string} key @param {OptionDef[]} [options] @returns {Record<string, any>}
   */
  function values(key, options = []) {
    const saved = read(key).options ?? {};
    /** @type {Record<string, any>} */
    const out = {};
    for (const opt of options) out[opt.key] = isValid(opt, saved[opt.key]) ? saved[opt.key] : opt.default;
    return out;
  }

  /** 기본값과 다르게 바꾼 값이 있는지 (지금 스펙으로 쓸 수 있는 값만 본다) @param {string} key @param {OptionDef[]} [options] */
  function custom(key, options = []) {
    const e = read(key);
    if (typeof e.enabled === 'boolean') return true;
    const saved = e.options ?? {};
    return options.some((opt) => opt.key in saved && isValid(opt, saved[opt.key]) && saved[opt.key] !== opt.default);
  }

  return {
    values,
    custom,

    /** 켜져 있는지 @param {string} key @param {boolean} defaultEnabled */
    enabled(key, defaultEnabled) {
      const v = read(key).enabled;
      return typeof v === 'boolean' ? v : defaultEnabled;
    },

    /** @param {string} key @param {boolean} defaultEnabled @param {boolean} on */
    setEnabled(key, defaultEnabled, on) {
      const e = read(key);
      // 기본값과 같으면 저장하지 않는다 (기본값이 바뀌면 따라가게)
      if (on === defaultEnabled) delete e.enabled;
      else e.enabled = on;
      write(key, e);
    },

    /** 쓸 수 없는 값이면 무시한다 @param {string} key @param {OptionDef[]} [options] @param {string} name @param {unknown} value */
    setOption(key, options = [], name, value) {
      const opt = options.find((o) => o.key === name);
      if (!opt || !isValid(opt, value)) return;
      const e = read(key);
      const mine = { ...(e.options ?? {}) };
      if (value === opt.default) delete mine[name];
      else mine[name] = value;
      write(key, { ...e, options: mine });
    },

    /** 바꾼 값을 지워 기본값으로 @param {string} key */
    reset(key) {
      storage.set(key, null);
    },
  };
}

/** 공통 설정 섹션의 저장 키 @param {string} id */
export const commonKey = (id) => `common:${id}`;
