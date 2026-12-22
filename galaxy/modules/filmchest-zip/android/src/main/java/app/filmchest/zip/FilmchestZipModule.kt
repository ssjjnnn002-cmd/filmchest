package app.filmchest.zip

import android.content.ContentValues
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.webkit.MimeTypeMap
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileInputStream
import java.util.zip.ZipFile

/** 큰 사진 파일 다루기: zip 풀기, 촬영 정보 바꿔 쓰기, 작은 사진 만들기. 자바스크립트로 하면 앱이 멈춘다 */
class FilmchestZipModule : Module() {
  // 이름은 바이트 그대로 넘기고 한글(CP949) 판단은 자바스크립트 쪽 decodeFileName이 한다
  private fun open(uri: String) = ZipFile(File(requireNotNull(Uri.parse(uri).path)), Charsets.ISO_8859_1)

  override fun definition() = ModuleDefinition {
    Name("FilmchestZip")

    AsyncFunction("list") { uri: String ->
      open(uri).use { zip ->
        zip.entries().asSequence().filter { !it.isDirectory }.map { it.name }.toList()
      }
    }

    /** 항목 하나를 파일로 풀고 크기를 돌려준다 */
    AsyncFunction("extract") { uri: String, name: String, to: String ->
      val out = File(requireNotNull(Uri.parse(to).path))
      open(uri).use { zip ->
        val entry = requireNotNull(zip.getEntry(name)) { "zip 안에서 파일을 찾지 못했어요." }
        zip.getInputStream(entry).use { input -> out.outputStream().use { input.copyTo(it, 256 * 1024) } }
      }
      out.length().toDouble()
    }

    /** 새 앞부분(촬영 정보) + 원본의 skip 다음부터(그림)를 이어 새 파일로. 원본과 같은 자리에 써도 된다 */
    AsyncFunction("join") { head: ByteArray, from: String, skip: Double, to: String ->
      val out = File(requireNotNull(Uri.parse(to).path))
      val temp = File(out.path + ".tmp")
      FileInputStream(File(requireNotNull(Uri.parse(from).path))).use { input ->
        input.channel.position(skip.toLong())
        temp.outputStream().use { it.write(head); input.copyTo(it, 256 * 1024) }
      }
      check(temp.renameTo(out)) { "사진을 저장하지 못했어요." }
      out.length().toDouble()
    }

    /** 갤러리 앨범에 사진 한 장. 넣은 사진의 주소를 돌려준다 (안드로이드 9 이하는 null: 부른 쪽이 다른 방법으로) */
    AsyncFunction("toGallery") { from: String, name: String, album: String ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return@AsyncFunction null
      val resolver = requireNotNull(appContext.reactContext).contentResolver
      val ext = name.substringAfterLast('.', "jpg").lowercase()
      val uri = checkNotNull(resolver.insert(MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), ContentValues().apply {
        put(MediaStore.MediaColumns.DISPLAY_NAME, name)
        put(MediaStore.MediaColumns.MIME_TYPE, MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "image/jpeg")
        put(MediaStore.MediaColumns.RELATIVE_PATH, "Pictures/$album")
        put(MediaStore.MediaColumns.IS_PENDING, 1)
      })) { "갤러리에 자리를 만들지 못했어요." }
      try {
        FileInputStream(File(requireNotNull(Uri.parse(from).path))).use { input ->
          checkNotNull(resolver.openOutputStream(uri)).use { input.copyTo(it, 256 * 1024) }
        }
        resolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
      } catch (e: Throwable) {
        // 쓰다 만 사진이 남지 않게
        runCatching { resolver.delete(uri, null, null) }
        throw e
      }
      uri.toString()
    }

    /** 긴 쪽 max로 줄인 JPEG. 원본의 (바로 세운) 가로·세로를 돌려준다 */
    AsyncFunction("thumb") { from: String, to: String, max: Int ->
      val path = requireNotNull(Uri.parse(from).path)
      val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeFile(path, size)
      check(size.outWidth > 0) { "읽을 수 없는 사진" }
      val long = maxOf(size.outWidth, size.outHeight)
      var sample = 1
      while (long / (sample * 2) >= max) sample *= 2
      val raw = checkNotNull(BitmapFactory.decodeFile(path, BitmapFactory.Options().apply { inSampleSize = sample }))
      val turn = when (runCatching { ExifInterface(path).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1) }.getOrDefault(1)) {
        3 -> 180f
        6 -> 90f
        8 -> 270f
        else -> 0f
      }
      val scale = minOf(1f, max.toFloat() / maxOf(raw.width, raw.height))
      val small = Bitmap.createBitmap(raw, 0, 0, raw.width, raw.height, Matrix().apply { postScale(scale, scale); postRotate(turn) }, true)
      File(requireNotNull(Uri.parse(to).path)).outputStream().use { small.compress(Bitmap.CompressFormat.JPEG, 85, it) }
      if (small !== raw) small.recycle()
      raw.recycle()
      val side = turn == 90f || turn == 270f
      mapOf("w" to (if (side) size.outHeight else size.outWidth), "h" to (if (side) size.outWidth else size.outHeight))
    }
  }
}
