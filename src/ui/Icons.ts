import { ItemType } from '../types/game';

export const ITEM_LABELS: Record<ItemType, { name: string; hint: string }> = {
  pudding: { name: '加速布丁', hint: '瞬间冲刺 + 无视草地' },
  banana: { name: '滑溜香蕉皮', hint: '向后丢出 / 长按车尾防御' },
  green_shell: { name: '弹跳绿壳球', hint: '直线弹射 / 长按车尾防御' },
  red_star: { name: '追踪红星星', hint: '锁定前方对手 / 长按防御' },
  chimera: { name: '暴走奇美拉', hint: '全图追踪第 1 名范围爆破' },
  invincible_star: { name: '闪耀无敌星', hint: '彩虹无敌 + 极速撞飞对手' },
};

export function getItemSvg(item: ItemType): string {
  switch (item) {
    case 'pudding':
      return `<svg viewBox="0 0 64 64" fill="none">
        <ellipse cx="32" cy="52" rx="22" ry="7" fill="#FFFDF8" stroke="#E0B689" stroke-width="2.5"/>
        <path d="M16 47 L21 22 C22 18 42 18 43 22 L48 47 C48 51 16 51 16 47Z" fill="#FFE16B" stroke="#8C5425" stroke-width="3"/>
        <path d="M21 23 C21 15 43 15 43 23 C40 27 36 24 32 27 C28 24 24 27 21 23Z" fill="#A84C20"/>
        <circle cx="26" cy="36" r="2.5" fill="#4A2B1D"/>
        <circle cx="38" cy="36" r="2.5" fill="#4A2B1D"/>
        <path d="M29 39 Q32 42 35 39" stroke="#4A2B1D" stroke-width="2.2" stroke-linecap="round"/>
        <circle cx="22" cy="39" r="3" fill="#FF8FA8" opacity="0.7"/>
        <circle cx="42" cy="39" r="3" fill="#FF8FA8" opacity="0.7"/>
        <circle cx="32" cy="14" r="4" fill="#FF5A78"/>
      </svg>`;

    case 'banana':
      return `<svg viewBox="0 0 64 64" fill="none">
        <path d="M32 14 L32 22" stroke="#7A4F25" stroke-width="5" stroke-linecap="round"/>
        <path d="M32 20 C24 28 13 38 11 49 C18 49 27 42 32 34 Z" fill="#FFE047" stroke="#8F6314" stroke-width="2.8" stroke-linejoin="round"/>
        <path d="M32 20 C40 28 51 38 53 49 C46 49 37 42 32 34 Z" fill="#FFD32B" stroke="#8F6314" stroke-width="2.8" stroke-linejoin="round"/>
        <path d="M32 21 C26 32 24 44 32 53 C40 44 38 32 32 21 Z" fill="#FFF078" stroke="#8F6314" stroke-width="2.8" stroke-linejoin="round"/>
        <circle cx="29" cy="34" r="2" fill="#3D2B1D"/>
        <circle cx="35" cy="34" r="2" fill="#3D2B1D"/>
      </svg>`;

    case 'green_shell':
      return `<svg viewBox="0 0 64 64" fill="none">
        <ellipse cx="32" cy="46" rx="22" ry="9" fill="#FFF8E2" stroke="#226B3B" stroke-width="3"/>
        <path d="M12 43 C12 22 20 13 32 13 C44 13 52 22 52 43 Z" fill="#37CC6E" stroke="#1E6B3A" stroke-width="3"/>
        <polygon points="32,20 40,26 38,36 26,36 24,26" fill="#5EF28E" stroke="#FFFDF5" stroke-width="2.5"/>
        <path d="M24 26 L15 31 M40 26 L49 31 M26 36 L20 42 M38 36 L44 42" stroke="#FFFDF5" stroke-width="2.5"/>
      </svg>`;

    case 'red_star':
      return `<svg viewBox="0 0 64 64" fill="none">
        <path d="M32 8 L39 23 L56 25 L43 37 L47 54 L32 45 L17 54 L21 37 L8 25 L25 23 Z"
          fill="#FF476A" stroke="#991B3A" stroke-width="3" stroke-linejoin="round"/>
        <path d="M32 16 L36 25 L46 27 L38 34 L40 44 L32 39 L24 44 L26 34 L18 27 L28 25 Z"
          fill="#FF7B95" opacity="0.65"/>
        <circle cx="27" cy="32" r="2.6" fill="#361420"/>
        <circle cx="37" cy="32" r="2.6" fill="#361420"/>
        <circle cx="26.2" cy="31" r="1" fill="#FFF"/>
        <circle cx="36.2" cy="31" r="1" fill="#FFF"/>
      </svg>`;

    case 'chimera':
      return `<svg viewBox="0 0 64 64" fill="none">
        <path d="M14 30 C4 22 6 12 16 18 L22 28 Z" fill="#FFFFFF" stroke="#3C48A6" stroke-width="2.5"/>
        <path d="M50 30 C60 22 58 12 48 18 L42 28 Z" fill="#FFFFFF" stroke="#3C48A6" stroke-width="2.5"/>
        <circle cx="32" cy="35" r="18" fill="#526BFF" stroke="#27328A" stroke-width="3"/>
        <polygon points="32,12 36,20 28,20" fill="#FFFDF2" stroke="#27328A" stroke-width="2"/>
        <polygon points="16,26 22,22 22,30" fill="#FFFDF2" stroke="#27328A" stroke-width="2"/>
        <polygon points="48,26 42,22 42,30" fill="#FFFDF2" stroke="#27328A" stroke-width="2"/>
        <path d="M23 33 L29 36 M41 33 L35 36" stroke="#FFE666" stroke-width="3" stroke-linecap="round"/>
        <path d="M26 44 Q32 40 38 44" stroke="#FFFDF5" stroke-width="2.5" stroke-linecap="round"/>
      </svg>`;

    case 'invincible_star':
      return `<svg viewBox="0 0 64 64" fill="none">
        <defs>
          <linearGradient id="starGrad" x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#FF74C6"/>
            <stop offset="35%" stop-color="#FFE459"/>
            <stop offset="70%" stop-color="#5CF2FF"/>
            <stop offset="100%" stop-color="#B084FF"/>
          </linearGradient>
        </defs>
        <path d="M32 7 L40 22 L57 25 L44 37 L47 54 L32 45 L17 54 L20 37 L7 25 L24 22 Z"
          fill="url(#starGrad)" stroke="#FFFFFF" stroke-width="3.2" stroke-linejoin="round"/>
        <ellipse cx="27" cy="32" rx="2.3" ry="4.5" fill="#2E2248"/>
        <ellipse cx="37" cy="32" rx="2.3" ry="4.5" fill="#2E2248"/>
        <circle cx="26.4" cy="30.5" r="1.2" fill="#FFF"/>
        <circle cx="36.4" cy="30.5" r="1.2" fill="#FFF"/>
      </svg>`;
  }
}

export const ICON_VOLUME_ON = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`;

export const ICON_VOLUME_OFF = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`;

export const ICON_PAUSE = `<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><rect x="6" y="5" width="4.5" height="14" rx="2"/><rect x="13.5" y="5" width="4.5" height="14" rx="2"/></svg>`;

export const ICON_CROWN = `<svg viewBox="0 0 24 24" width="20" height="20" fill="#FFD447" stroke="#A66B00" stroke-width="1.8" stroke-linejoin="round"><path d="M3 18h18l-1.5-10-4.5 4-3-6-3 6-4.5-4z"/></svg>`;

export const ICON_SETTINGS = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`;
