/* global __BUILD_VERSION__ */
import { createClient } from 'arca-command-client';
import { debugGate } from './platform/debug-gate.js';
import { SCRIPT } from './variant.js';

/** 이 시험 스크립트의 아카커맨드 클라이언트. 기능은 아카커맨드와 이것으로만 이야기한다 */
export const client = createClient(
  { id: SCRIPT.id, name: SCRIPT.name, version: __BUILD_VERSION__ },
  // 시험에서 이 스크립트가 늦게 뜨거나 없는 것을 흉내 낸다 (platform/debug-gate.js)
  { gate: debugGate(SCRIPT.id) },
);

if (import.meta.hot) import.meta.hot.dispose(() => client.close());
export { PAGE } from 'arca-command-client';
