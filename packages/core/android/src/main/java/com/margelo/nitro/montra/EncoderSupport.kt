package com.margelo.nitro.montra

import androidx.media3.common.C
import androidx.media3.common.ColorInfo
import androidx.media3.common.MimeTypes
import androidx.media3.transformer.EncoderUtil

object EncoderSupport {
  private val hlg = ColorInfo.Builder()
    .setColorSpace(C.COLOR_SPACE_BT2020)
    .setColorTransfer(C.COLOR_TRANSFER_HLG)
    .setColorRange(C.COLOR_RANGE_LIMITED)
    .build()

  // The same checks Media3 runs before it agrees to keep HDR.
  val current: Capabilities by lazy {
    val hevc = EncoderUtil.getSupportedEncoders(MimeTypes.VIDEO_H265).isNotEmpty()
    Capabilities(
      videoCodecs = if (hevc) arrayOf(VideoCodec.H264, VideoCodec.HEVC) else arrayOf(VideoCodec.H264),
      hdrEncoding = EncoderUtil.getSupportedEncodersForHdrEditing(MimeTypes.VIDEO_H265, hlg).isNotEmpty(),
      imageFormats = ImageProcessor.writableFormats,
    )
  }
}
