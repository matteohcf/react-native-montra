package com.margelo.nitro.montra

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapRegionDecoder
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Rect
import android.net.Uri
import android.os.Build
import androidx.heifwriter.HeifWriter
import androidx.media3.common.MimeTypes
import androidx.media3.transformer.EncoderUtil
import com.margelo.nitro.montra.MontraException.Companion.ENCODER_FAILED
import com.margelo.nitro.montra.MontraException.Companion.INSUFFICIENT_STORAGE
import com.margelo.nitro.montra.MontraException.Companion.UNSUPPORTED_FORMAT
import com.margelo.nitro.montra.MontraException.Companion.UNSUPPORTED_OUTPUT_FORMAT
import java.io.File
import java.util.UUID

// Decodes only the cropped region, subsampled to about the output size, then one Matrix applies EXIF orientation,
// rotation, flips and the final scale. The output is encoded fresh, so no source metadata (orientation, GPS) survives.
object ImageProcessor {
  val writableFormats: Array<ImageFormat> by lazy {
    val heic = Build.VERSION.SDK_INT >= 29 && EncoderUtil.getSupportedEncoders(MimeTypes.VIDEO_H265).isNotEmpty()
    listOfNotNull(ImageFormat.JPEG, ImageFormat.PNG, ImageFormat.WEBP, ImageFormat.HEIC.takeIf { heic }).toTypedArray()
  }

  fun run(request: ImageRequest): ImageResult = try {
    runUnwrapped(request)
  } catch (e: MontraException) {
    throw e
  } catch (e: OutOfMemoryError) {
    throw MontraException(INSUFFICIENT_STORAGE, "not enough memory for this image", e)
  } catch (e: Exception) {
    throw MontraException(ENCODER_FAILED, "image processing failed: ${e.message}", e)
  }

  private fun runUnwrapped(request: ImageRequest): ImageResult {
    if (request.format !in writableFormats) {
      throw MontraException(UNSUPPORTED_OUTPUT_FORMAT, "this device cannot encode ${request.format.name.lowercase()}")
    }
    val source = SourceResolver.resolve(request.uri)
    if (source.mimeType?.startsWith("image/") != true) throw MontraException(UNSUPPORTED_FORMAT, "not an image")
    val info = ImageSource.probe(request.uri, source)
    val orientation = ImageSource.orientation(source)

    val uprightW = info.uprightWidth.toInt()
    val uprightH = info.uprightHeight.toInt()
    val upright = uprightRegion(request, uprightW, uprightH)
    val region = storedRegion(upright, orientation, info.width.toInt(), info.height.toInt())
    val quarter = request.rotation == 90.0 || request.rotation == 270.0
    val scale = request.width / (if (quarter) request.cropHeight else request.cropWidth)
    var sample = 1
    while (sample * 2 * scale <= 1.0) sample *= 2

    val decoded = decodeRegion(source, region, sample)
    try {
      val output = Bitmap.createBitmap(request.width.toInt(), request.height.toInt(), Bitmap.Config.ARGB_8888)
      try {
        val canvas = Canvas(output)
        // Formats without alpha would otherwise turn transparent pixels black.
        if (request.format == ImageFormat.JPEG || request.format == ImageFormat.HEIC) canvas.drawColor(Color.WHITE)
        canvas.drawBitmap(decoded, matrix(request, orientation, decoded.width, decoded.height, upright, uprightW, uprightH), Paint(Paint.FILTER_BITMAP_FLAG).apply { colorFilter = ColorAdjust.filter(request.colorMatrix) })
        return write(output, request)
      } finally {
        output.recycle()
      }
    } finally {
      decoded.recycle()
    }
  }

  // Upright pixels the crop needs: the crop itself, or with straighten, the bounding box of its corners rotated
  // back about the image center. Returns (x0, y0, x1, y1).
  private fun uprightRegion(request: ImageRequest, uw: Int, uh: Int): IntArray {
    val x0 = request.cropX
    val y0 = request.cropY
    val x1 = x0 + request.cropWidth
    val y1 = y0 + request.cropHeight
    if (request.straighten == 0.0) return intArrayOf(x0.toInt(), y0.toInt(), x1.toInt(), y1.toInt())
    val t = Math.toRadians(request.straighten)
    val cos = Math.cos(t)
    val sin = Math.sin(t)
    val cx = uw / 2.0
    val cy = uh / 2.0
    val xs = DoubleArray(4)
    val ys = DoubleArray(4)
    listOf(Pair(x0, y0), Pair(x1, y0), Pair(x0, y1), Pair(x1, y1)).forEachIndexed { k, (x, y) ->
      xs[k] = cx + (x - cx) * cos + (y - cy) * sin
      ys[k] = cy - (x - cx) * sin + (y - cy) * cos
    }
    return intArrayOf(
      Math.floor(xs.min()).toInt().coerceIn(0, uw - 1),
      Math.floor(ys.min()).toInt().coerceIn(0, uh - 1),
      Math.ceil(xs.max()).toInt().coerceIn(1, uw),
      Math.ceil(ys.max()).toInt().coerceIn(1, uh),
    )
  }

  // Every EXIF orientation maps an axis-aligned rect to an axis-aligned rect, so mapping two corners back is exact.
  private fun storedRegion(upright: IntArray, orientation: Int, w: Int, h: Int): Rect {
    val (ax, ay) = uprightToStored(orientation, upright[0], upright[1], w, h)
    val (bx, by) = uprightToStored(orientation, upright[2], upright[3], w, h)
    return Rect(minOf(ax, bx), minOf(ay, by), maxOf(ax, bx), maxOf(ay, by))
  }

  // Orientations read as rotate-then-mirror, like ImageSource.rotation.
  private fun uprightToStored(orientation: Int, u: Int, v: Int, w: Int, h: Int): Pair<Int, Int> = when (orientation) {
    2 -> Pair(w - u, v)
    3 -> Pair(w - u, h - v)
    4 -> Pair(u, h - v)
    5 -> Pair(v, u)
    6 -> Pair(v, h - u)
    7 -> Pair(w - v, h - u)
    8 -> Pair(w - v, u)
    else -> Pair(u, v)
  }

  private fun storedToUpright(orientation: Int, x: Float, y: Float, w: Float, h: Float): Pair<Float, Float> =
    when (orientation) {
      2 -> Pair(w - x, y)
      3 -> Pair(w - x, h - y)
      4 -> Pair(x, h - y)
      5 -> Pair(y, x)
      6 -> Pair(h - y, x)
      7 -> Pair(h - y, w - x)
      8 -> Pair(y, w - x)
      else -> Pair(x, y)
    }

  private fun decodeRegion(source: ResolvedSource, region: Rect, sample: Int): Bitmap {
    val resolver = Paths.context.contentResolver
    val stream = resolver.openInputStream(source.uri) ?: throw MontraException(UNSUPPORTED_FORMAT, "cannot open image")
    val options = BitmapFactory.Options().apply {
      inSampleSize = sample
      inPreferredConfig = Bitmap.Config.ARGB_8888
    }
    val decoder = stream.use {
      try {
        if (Build.VERSION.SDK_INT >= 31) BitmapRegionDecoder.newInstance(it)
        else @Suppress("DEPRECATION") BitmapRegionDecoder.newInstance(it, false)
      } catch (e: Exception) {
        null
      }
    } ?: return decodeWhole(source, region, options)
    try {
      return decoder.decodeRegion(region, options) ?: throw MontraException(UNSUPPORTED_FORMAT, "cannot decode image")
    } finally {
      decoder.recycle()
    }
  }

  // BitmapRegionDecoder reads only JPEG, PNG, WebP and HEIF; anything else BitmapFactory decodes (GIF: the first
  // frame) is decoded whole at the same sample size, then cut.
  private fun decodeWhole(source: ResolvedSource, region: Rect, options: BitmapFactory.Options): Bitmap {
    val resolver = Paths.context.contentResolver
    val stream = resolver.openInputStream(source.uri) ?: throw MontraException(UNSUPPORTED_FORMAT, "cannot open image")
    val full = stream.use { BitmapFactory.decodeStream(it, null, options) }
      ?: throw MontraException(UNSUPPORTED_FORMAT, "cannot decode image")
    val s = options.inSampleSize
    val left = (region.left / s).coerceIn(0, full.width - 1)
    val top = (region.top / s).coerceIn(0, full.height - 1)
    val width = ((region.width() + s - 1) / s).coerceIn(1, full.width - left)
    val height = ((region.height() + s - 1) / s).coerceIn(1, full.height - top)
    if (left == 0 && top == 0 && width == full.width && height == full.height) return full
    return Bitmap.createBitmap(full, left, top, width, height).also { if (it !== full) full.recycle() }
  }

  // Maps three corners of the decoded region through orientation → straighten → crop → rotation → flips → scale;
  // an affine map is fully defined by three points.
  private fun matrix(
    request: ImageRequest, orientation: Int, bw: Int, bh: Int, upright: IntArray, uprightW: Int, uprightH: Int,
  ): Matrix {
    val w = bw.toFloat()
    val h = bh.toFloat()
    val swapped = orientation >= 5
    val fx = (upright[2] - upright[0]) / (if (swapped) h else w).toDouble()
    val fy = (upright[3] - upright[1]) / (if (swapped) w else h).toDouble()
    val t = Math.toRadians(request.straighten)
    val cos = Math.cos(t)
    val sin = Math.sin(t)
    val cx = uprightW / 2.0
    val cy = uprightH / 2.0
    val cw = request.cropWidth
    val ch = request.cropHeight
    val rotation = request.rotation.toInt()
    val rw = if (rotation == 90 || rotation == 270) ch else cw
    val rh = if (rotation == 90 || rotation == 270) cw else ch
    val sx = request.width / rw
    val sy = request.height / rh

    fun map(x: Float, y: Float): List<Float> {
      val (px, py) = storedToUpright(orientation, x, y, w, h)
      val ax = upright[0] + px * fx - cx
      val ay = upright[1] + py * fy - cy
      val lx = cx + ax * cos - ay * sin - request.cropX
      val ly = cy + ax * sin + ay * cos - request.cropY
      val (rx, ry) = when (rotation) {
        90 -> Pair(ch - ly, lx)
        180 -> Pair(cw - lx, ch - ly)
        270 -> Pair(ly, cw - lx)
        else -> Pair(lx, ly)
      }
      val ox = if (request.flipH) rw - rx else rx
      val oy = if (request.flipV) rh - ry else ry
      return listOf((ox * sx).toFloat(), (oy * sy).toFloat())
    }

    val src = floatArrayOf(0f, 0f, w, 0f, 0f, h)
    val dst = (map(0f, 0f) + map(w, 0f) + map(0f, h)).toFloatArray()
    return Matrix().apply { setPolyToPoly(src, 0, dst, 0, 3) }
  }

  private fun write(bitmap: Bitmap, request: ImageRequest): ImageResult {
    Paths.ensureFreeSpace(bitmap.byteCount.toLong())
    val ext = when (request.format) {
      ImageFormat.JPEG -> "jpg"
      ImageFormat.PNG -> "png"
      ImageFormat.WEBP -> "webp"
      ImageFormat.HEIC -> "heic"
    }
    val name = "${UUID.randomUUID()}.$ext"
    val partial = File(Paths.directory("tmp"), name)
    try {
      val quality = (request.quality * 100).toInt().coerceIn(0, 100)
      if (request.format == ImageFormat.HEIC) {
        writeHeic(bitmap, partial, quality)
      } else {
        val format = when (request.format) {
          ImageFormat.PNG -> Bitmap.CompressFormat.PNG
          ImageFormat.WEBP -> if (Build.VERSION.SDK_INT >= 30) Bitmap.CompressFormat.WEBP_LOSSY
          else @Suppress("DEPRECATION") Bitmap.CompressFormat.WEBP
          else -> Bitmap.CompressFormat.JPEG
        }
        val ok = partial.outputStream().use { bitmap.compress(format, quality, it) }
        if (!ok) throw MontraException(ENCODER_FAILED, "image encoding failed")
      }
      val output = File(Paths.directory("exports"), name)
      if (!partial.renameTo(output)) throw MontraException(INSUFFICIENT_STORAGE, "cannot move image into place")
      return ImageResult(
        uri = Uri.fromFile(output).toString(),
        width = request.width,
        height = request.height,
        fileSize = output.length().toDouble(),
        format = request.format,
      )
    } finally {
      partial.delete()
    }
  }

  private fun writeHeic(bitmap: Bitmap, file: File, quality: Int) {
    HeifWriter.Builder(file.path, bitmap.width, bitmap.height, HeifWriter.INPUT_MODE_BITMAP)
      .setQuality(quality)
      .build()
      .use {
        it.start()
        it.addBitmap(bitmap)
        it.stop(10_000)
      }
  }
}
