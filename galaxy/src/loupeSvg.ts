// 루페 그림 (아이폰 Assets Loupe.svg · 웹 src/assets/loupe.svg와 같은 그림)
export const LOUPE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <defs>
    <linearGradient id="lpBase" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#9fb2bf" stop-opacity=".85"/>
      <stop offset=".2" stop-color="#ffffff" stop-opacity=".6"/>
      <stop offset=".55" stop-color="#dde6ec" stop-opacity=".4"/>
      <stop offset=".85" stop-color="#ffffff" stop-opacity=".6"/>
      <stop offset="1" stop-color="#8fa4b3" stop-opacity=".9"/>
    </linearGradient>
    <linearGradient id="lpBody" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#050505"/>
      <stop offset=".22" stop-color="#3c3c3e"/>
      <stop offset=".42" stop-color="#1b1b1d"/>
      <stop offset="1" stop-color="#050505"/>
    </linearGradient>
    <linearGradient id="lpRim" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#4a4a4e"/>
      <stop offset="1" stop-color="#0d0d0d"/>
    </linearGradient>
    <radialGradient id="lpGlass" cx=".45" cy=".35" r=".75">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset=".5" stop-color="#d6dee3"/>
      <stop offset="1" stop-color="#7d8a92"/>
    </radialGradient>
  </defs>
  <!-- 투명 받침 (종 모양) -->
  <path d="M14.5 31 C 13.5 40, 8 44, 8.5 52.5 A23.5 6.2 0 0 0 55.5 52.5 C 56 44, 50.5 40, 49.5 31 Z" fill="url(#lpBase)" stroke="#7d93a3" stroke-opacity=".85" stroke-width="1"/>
  <ellipse cx="32" cy="52.5" rx="23.5" ry="6.2" fill="#ffffff" fill-opacity=".3" stroke="#7d93a3" stroke-opacity=".8" stroke-width="1"/>
  <path d="M13 41 Q11 46 11.2 51" stroke="#ffffff" stroke-opacity=".95" stroke-width="1.8" fill="none" stroke-linecap="round"/>
  <path d="M51.5 41 Q53 46 52.8 50" stroke="#ffffff" stroke-opacity=".7" stroke-width="1.2" fill="none" stroke-linecap="round"/>
  <ellipse cx="32" cy="31.5" rx="18.5" ry="5.2" fill="#2b3a44" fill-opacity=".22"/>
  <!-- 검은 렌즈 통 -->
  <path d="M13 13 L13 30 A19 5.6 0 0 0 51 30 L51 13 Z" fill="url(#lpBody)"/>
  <path d="M15.5 18 L15.5 28" stroke="#ffffff" stroke-opacity=".14" stroke-width="1.6" stroke-linecap="round"/>
  <ellipse cx="32" cy="13" rx="19" ry="6" fill="url(#lpRim)"/>
  <!-- 맑은 유리 렌즈 -->
  <ellipse cx="32" cy="13.3" rx="12.6" ry="3.9" fill="#050505"/>
  <ellipse cx="32" cy="13.6" rx="11.6" ry="3.4" fill="url(#lpGlass)"/>
  <ellipse cx="29" cy="12.8" rx="5.2" ry="1.1" fill="#ffffff" fill-opacity=".9"/>
</svg>`
