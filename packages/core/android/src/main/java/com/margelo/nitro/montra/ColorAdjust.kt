package com.margelo.nitro.montra

import android.graphics.ColorMatrixColorFilter
import android.graphics.Color
import androidx.media3.effect.SingleColorLut

// `m` is a row-major 4x5 color matrix with offsets in 0..1; empty means none.
object ColorAdjust {
  fun filter(m: DoubleArray): ColorMatrixColorFilter? {
    if (m.size != 20) return null
    // Android's ColorMatrix takes offsets in 0..255.
    return ColorMatrixColorFilter(FloatArray(20) { i -> (if (i % 5 == 4) m[i] * 255 else m[i]).toFloat() })
  }

  // A 3D LUT rather than RgbMatrix: Media3 does not clamp between effects and the encoder, so
  // out-of-range values would shift hue in YUV. A LUT reproduces the affine map and clamps it.
  fun effect(m: DoubleArray): SingleColorLut? {
    if (m.size != 20) return null
    val n = LUT_SIZE
    val channel = { row: Int, r: Double, g: Double, b: Double ->
      val v = m[row * 5] * r + m[row * 5 + 1] * g + m[row * 5 + 2] * b + m[row * 5 + 3] + m[row * 5 + 4]
      (v.coerceIn(0.0, 1.0) * 255 + 0.5).toInt()
    }
    val cube = Array(n) { ri ->
      Array(n) { gi ->
        IntArray(n) { bi ->
          val (r, g, b) = Triple(ri / (n - 1.0), gi / (n - 1.0), bi / (n - 1.0))
          Color.rgb(channel(0, r, g, b), channel(1, r, g, b), channel(2, r, g, b))
        }
      }
    }
    return SingleColorLut.createFromCube(cube)
  }

  private const val LUT_SIZE = 33
}
