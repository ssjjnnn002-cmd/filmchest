/** 고르기 창은 휴대폰 것이라 버튼 이름을 바꿀 수 없다. 기기마다 다른 마지막 버튼을 미리 알려 준다 */
export const pickHint = /Android/i.test(navigator.userAgent) ? " 다 고른 뒤 '선택'을 눌러야 들어와요."
  : /iPhone|iPad/i.test(navigator.userAgent) || (/Mac/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ? " 다 고른 뒤 '열기'(사진은 '추가')를 눌러야 들어와요." : ''
