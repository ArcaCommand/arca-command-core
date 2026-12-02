import { client } from '../../client.js';

const SERVICES = ['toast', 'removeToast', 'upload', 'insertHtml', 'saveUndo'];

const ACTIONS = [
  { label: '알림 보이기', value: 'toast', glyph: '🔔' },
  { label: '계속 보이는 알림', value: 'sticky', glyph: '📌' },
  { label: '알림 지우기', value: 'remove', glyph: '🧽' },
  { label: '설정 화면 열기', value: 'settings', glyph: '⚙️' },
  { label: '상태 보기', value: 'status', glyph: '📋' },
];

/**
 * /thost: 명령어 팔레트에서만 쓰는 명령어로, 아카커맨드의 기능을 호출한다.
 * 알림(toast, ms 0이면 계속)·알림 지우기(removeToast)·설정 화면 열기(openSettings: 이 스크립트의 탭)·상태(status·page·isDark·supports)
 * @type {import('../index.js').Feature}
 */
export default {
  id: 'host-command',
  name: '/thost 아카커맨드 기능',
  description: '알림·설정 화면 열기·연결 상태 등 아카커맨드의 기능을 명령어 팔레트에서 테스트한다.',
  pages: ['list', 'article', 'write', 'edit', 'other'],
  places: ['palette'],
  defaultEnabled: true,
  run({ signal }) {
    client.registerCommand(
      {
        name: 'thost',
        places: ['palette'],
        description: '아카커맨드 기능 호출 (테스트)',
        glyph: '🛠️',
        args: { label: '할 일', type: '알림 | 설정 | 상태' },
        suggest({ args }) {
          const q = args.trim();
          return ACTIONS.filter((a) => !q || a.label.includes(q)).map((a) => ({ ...a }));
        },
        run({ choice }) {
          switch (choice?.value) {
            case 'toast':
              client.toast('thost: 알림', 3000);
              return;
            case 'sticky':
              client.toast('thost: 계속 보이는 알림', 0);
              return;
            case 'remove':
              client.removeToast();
              return;
            case 'settings':
              client.openSettings();
              return;
            case 'status': {
              const { page } = client;
              const services = SERVICES.filter((s) => client.supports(s)).join(',');
              client.toast(`thost: ${client.status} · ${page.type} · 어두운 테마 ${client.isDark() ? '예' : '아니오'} · ${services}`, 5000);
              return;
            }
            default:
              client.toast('thost: 고른 것 없음', 2000);
          }
        },
      },
      signal,
    );
  },
};
