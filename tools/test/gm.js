// 유닛 테스트용 `$`(GM API). 값은 메모리에만 두고, gmReset()으로 테스트마다 비운다
const values = new Map();

export const GM_getValue = (key, def) => (values.has(key) ? values.get(key) : def);
export const GM_setValue = (key, value) => void values.set(key, value);
export const GM_deleteValue = (key) => void values.delete(key);
export const GM_listValues = () => [...values.keys()];
export const GM_addValueChangeListener = () => 0;
export const GM_removeValueChangeListener = () => {};
export const GM_registerMenuCommand = () => 0;
export const GM_unregisterMenuCommand = () => {};
export const GM_xmlhttpRequest = () => {
  throw new Error('유닛 테스트에서는 GM_xmlhttpRequest를 쓸 수 없습니다');
};

export function gmReset() {
  values.clear();
}
