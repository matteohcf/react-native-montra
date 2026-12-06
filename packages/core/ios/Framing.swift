import CoreImage

// output = flip(rotate(crop(upright source))), same order as model/geometry.ts. Shared by video and images.
enum Framing {
  // crop is top-left based, in the source image's pixels.
  static func apply(
    _ source: CIImage, crop: CGRect, rotation: Double, flipH: Bool, flipV: Bool, size: CGSize,
    straighten: Double = 0
  ) -> CIImage {
    // Core Image's origin is bottom-left.
    let cropRect = CGRect(
      x: source.extent.minX + crop.minX,
      y: source.extent.maxY - crop.minY - crop.height,
      width: crop.width, height: crop.height)
    var image = source
    if straighten != 0 {
      // About the center, keeping the source's coordinates: the crop is taken from the rotated image.
      let center = CGPoint(x: source.extent.midX, y: source.extent.midY)
      image = image.transformed(
        by: CGAffineTransform(translationX: center.x, y: center.y)
          .rotated(by: -straighten * .pi / 180)
          .translatedBy(x: -center.x, y: -center.y))
    }
    image = image.cropped(to: cropRect)
    // Positive Core Image angles are counter-clockwise; the plan rotates clockwise.
    image = toOrigin(image.transformed(by: CGAffineTransform(rotationAngle: -rotation * .pi / 180)))
    if flipH { image = toOrigin(image.transformed(by: CGAffineTransform(scaleX: -1, y: 1))) }
    if flipV { image = toOrigin(image.transformed(by: CGAffineTransform(scaleX: 1, y: -1))) }
    let scale = CGAffineTransform(scaleX: size.width / image.extent.width, y: size.height / image.extent.height)
    // Clamping first avoids transparent, darkened edges from sampling outside the cropped image.
    return image.clampedToExtent().transformed(by: scale).cropped(to: CGRect(origin: .zero, size: size))
  }

  private static func toOrigin(_ image: CIImage) -> CIImage {
    image.transformed(by: CGAffineTransform(translationX: -image.extent.minX, y: -image.extent.minY))
  }
}
