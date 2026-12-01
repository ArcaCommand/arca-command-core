/* global __DEBUG_BUILD__ */
import { SCRIPT } from '../variant.js';

/** 디버그 빌드에서만 출력한다. 배포 빌드에서는 아무것도 하지 않는다. */
export function log(...args) {
  if (__DEBUG_BUILD__) {
    console.log(SCRIPT.log, ...args);
  }
}

/** 오류는 배포 빌드에서도 출력한다. */
export function error(...args) {
  console.error(SCRIPT.log, ...args);
}
