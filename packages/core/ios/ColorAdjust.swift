import CoreImage

enum ColorAdjust {
  // `m` is a row-major 4x5 color matrix with offsets in 0..1. Core Image works in linear light;
  // the matrix is defined on sRGB-encoded values, like Android's ColorMatrix, so both platforms agree.
  static func apply(_ image: CIImage, _ m: [Double]) -> CIImage {
    guard m.count == 20 else { return image }
    let row = { (i: Int) in CIVector(x: m[i * 5], y: m[i * 5 + 1], z: m[i * 5 + 2], w: m[i * 5 + 3]) }
    return image
      .applyingFilter("CILinearToSRGBToneCurve")
      .applyingFilter("CIColorMatrix", parameters: [
        "inputRVector": row(0), "inputGVector": row(1), "inputBVector": row(2), "inputAVector": row(3),
        "inputBiasVector": CIVector(x: m[4], y: m[9], z: m[14], w: m[19]),
      ])
      .applyingFilter("CIColorClamp")
      .applyingFilter("CISRGBToneCurveToLinear")
  }
}
