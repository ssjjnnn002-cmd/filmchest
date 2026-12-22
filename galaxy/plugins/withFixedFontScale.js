// 1) 휴대폰 '글자 크기' 설정과 상관없이 앱 글자를 웹앱과 같은 크기로 고정한다 (큰 글꼴 설정에서 레이아웃이 깨지지 않게)
// 2) 갤럭시는 화면 너비가 360쯤이라 아이폰(402)과 같은 숫자로 그리면 글씨·버튼·블록이 14%쯤 커 보인다.
//    402보다 좁은 휴대폰에서는 화면을 402로 보고 그려서 아이폰과 같은 비율로 보이게 한다. 넓은 화면은 그대로 둔다
const fs = require('fs')
const path = require('path')
const { withDangerousMod, withMainActivity, withMainApplication } = require('expo/config-plugins')

const UI_SCALE = (pkg) => `package ${pkg}

import android.content.Context
import android.content.res.Configuration
import android.util.DisplayMetrics
import com.facebook.react.uimanager.DisplayMetricsHolder

// 자동 생성: galaxy/plugins/withFixedFontScale.js. 여기서 고치지 말 것.
object UiScale {
  private const val BASE_WIDTH = 402f

  fun wrap(base: Context): Context {
    // 배율만 덮어쓴다. 지금 설정을 통째로 복사하면 다크 모드·언어를 바꿔도 앱이 모른다
    val now = base.resources.configuration
    val config = Configuration()
    config.fontScale = 1.0f
    val width = now.smallestScreenWidthDp
    if (width in 300 until BASE_WIDTH.toInt()) {
      val ratio = maxOf(width / BASE_WIDTH, 0.85f)
      config.densityDpi = Math.round(now.densityDpi * ratio)
    }
    return base.createConfigurationContext(config)
  }

  /** 리액트 네이티브는 휴대폰의 원래 배율을 따로 읽으므로 같은 배율을 알려 준다 */
  fun apply(context: Context) {
    val own = context.resources.displayMetrics
    DisplayMetricsHolder.initDisplayMetrics(context)
    val screen = DisplayMetrics()
    screen.setTo(DisplayMetricsHolder.getScreenDisplayMetrics())
    screen.density = own.density
    screen.densityDpi = own.densityDpi
    @Suppress("DEPRECATION")
    screen.scaledDensity = own.density
    DisplayMetricsHolder.setScreenDisplayMetrics(screen)
  }
}
`

const ATTACH = `
  override fun attachBaseContext(base: android.content.Context) {
    super.attachBaseContext(UiScale.wrap(base))
  }
`
const ON_CONFIG = `
  override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
    super.onConfigurationChanged(newConfig)
    UiScale.apply(applicationContext)
  }
`
const OLD = /\n  override fun attachBaseContext\(base: android\.content\.Context\) \{[\s\S]*?\n  \}\n/

module.exports = function withFixedFontScale(config) {
  config = withDangerousMod(config, ['android', (c) => {
    const pkg = c.android.package
    const dir = path.join(c.modRequest.platformProjectRoot, 'app/src/main/java', ...pkg.split('.'))
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'UiScale.kt'), UI_SCALE(pkg))
    return c
  }])
  config = withMainActivity(config, (c) => {
    if (!c.modResults.contents.includes('UiScale.wrap')) {
      c.modResults.contents = c.modResults.contents.replace(OLD, '')
        .replace(/class MainActivity : ReactActivity\(\) \{\n/, (m) => m + ATTACH + ON_CONFIG)
        // 화면을 만들 때 리액트 네이티브가 원래 배율로 되돌려 놓으므로 다시 알려 준다
        .replace(/( +)super\.onCreate\((null|savedInstanceState)\)\n/, (m, sp) => `${m}${sp}UiScale.apply(applicationContext)\n`)
    }
    return c
  })
  return withMainApplication(config, (c) => {
    if (!c.modResults.contents.includes('UiScale.wrap')) {
      c.modResults.contents = c.modResults.contents.replace(OLD, '')
        .replace(/class MainApplication : Application\(\), ReactApplication \{\n/, (m) => m + ATTACH)
        .replace(/(override fun onCreate\(\) \{\n    super\.onCreate\(\)\n)/, (m) => m + '    UiScale.apply(this)\n')
    }
    return c
  })
}
