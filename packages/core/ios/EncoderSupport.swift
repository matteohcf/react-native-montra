import VideoToolbox

enum EncoderSupport {
  static let current: Capabilities = {
    let hevcProfiles = profileLevels(kCMVideoCodecType_HEVC)
    return Capabilities(
      videoCodecs: hevcProfiles == nil ? [.h264] : [.h264, .hevc],
      hdrEncoding: hevcProfiles?.contains(kVTProfileLevel_HEVC_Main10_AutoLevel as String) ?? false,
      imageFormats: ImageProcessor.writableFormats)
  }()

  // nil when the device has no encoder for the codec.
  private static func profileLevels(_ codec: CMVideoCodecType) -> [String]? {
    var properties: CFDictionary?
    let status = VTCopySupportedPropertyDictionaryForEncoder(
      width: 1920, height: 1080, codecType: codec, encoderSpecification: nil,
      encoderIDOut: nil, supportedPropertiesOut: &properties)
    guard status == noErr, let properties = properties as? [String: Any] else { return nil }
    let profile = properties[kVTCompressionPropertyKey_ProfileLevel as String] as? [String: Any]
    return profile?[kVTPropertySupportedValueListKey as String] as? [String] ?? []
  }
}
