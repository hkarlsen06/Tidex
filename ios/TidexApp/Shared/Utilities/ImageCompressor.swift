// swiftlint:disable:next blanket_disable_command
// swiftlint:disable line_length superfluous_disable_command
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable conditional_returns_on_newline explicit_acl explicit_top_level_acl explicit_type_interface
// swiftlint:disable:next blanket_disable_command
// swiftlint:disable no_magic_numbers number_separator
import Foundation
import ImageIO
import UIKit
import UniformTypeIdentifiers

/// Utility for compressing images for upload.
/// Supports WebP, HEIC, and JPEG formats with configurable quality.
enum ImageCompressor {

  /// Result of image compression
  struct CompressedImage {
    let data: Data
    let mediaType: String
  }

  /// Maximum dimension for compressed images
  /// Larger images are downscaled to fit within this dimension
  private static let maxDimension: CGFloat = 1_568

  /// Default compression quality (0.0 - 1.0)
  private static let defaultQuality: CGFloat = 0.8

  /// Hard cap for chat uploads before base64 expansion.
  private static let maxUploadBytes = 1_500_000

  /// Smallest JPEG quality we'll allow before preferring to shrink dimensions again.
  private static let minimumQuality: CGFloat = 0.45

  /// Additional dimension reduction applied when quality tuning alone is insufficient.
  private static let iterativeDownscaleFactor: CGFloat = 0.85

  /// Prevents over-shrinking tiny images while still giving us room to hit the byte budget.
  private static let minimumDimension: CGFloat = 512

  // MARK: - Public API

  /// Compress image data for upload.
  /// Automatically downscales large images and converts to an efficient format.
  /// For API compatibility, always returns JPEG format.
  ///
  /// - Parameters:
  ///   - imageData: Source image data
  ///   - quality: Compression quality (0.0 - 1.0), defaults to 0.8
  /// - Returns: Compressed image with metadata, or nil if compression fails
  static func compress(_ imageData: Data, quality: CGFloat = defaultQuality) -> CompressedImage? {
    // Downsample directly from compressed bytes so large camera photos never decode at full
    // resolution in memory before resizing down to `maxDimension`.
    guard
      let image = downsampledImage(from: imageData, maxDimension: maxDimension)
        ?? UIImage(data: imageData)
    else {
      return nil
    }

    return compress(image, quality: quality)
  }

  private static func downsampledImage(from data: Data, maxDimension: CGFloat) -> UIImage? {
    guard let source = CGImageSourceCreateWithData(data as CFData, nil) else {
      return nil
    }
    var targetMaxPixelSize = Int(maxDimension.rounded(.up))
    if let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
      let width = (properties[kCGImagePropertyPixelWidth] as? NSNumber)?.doubleValue,
      let height = (properties[kCGImagePropertyPixelHeight] as? NSNumber)?.doubleValue
    {
      let sourceMax = Int(max(width, height).rounded(.up))
      if sourceMax > 0, sourceMax < targetMaxPixelSize {
        targetMaxPixelSize = sourceMax
      }
    }
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceShouldCacheImmediately: true,
      kCGImageSourceThumbnailMaxPixelSize: targetMaxPixelSize,
    ]
    guard let cgImage = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    else {
      return nil
    }
    return UIImage(cgImage: cgImage)
  }

  /// Compress a UIImage for upload.
  /// Automatically downscales large images and converts to JPEG format.
  ///
  /// - Parameters:
  ///   - image: Source UIImage
  ///   - quality: Compression quality (0.0 - 1.0), defaults to 0.8
  /// - Returns: Compressed image with metadata, or nil if compression fails
  static func compress(_ image: UIImage, quality: CGFloat = defaultQuality) -> CompressedImage? {
    // Always use JPEG for chat API compatibility and predictable preview rendering.
    // The encoder now enforces both a dimension cap and a byte budget.
    guard let jpegData = compressedJPEGData(for: image, preferredQuality: quality) else {
      return nil
    }

    return CompressedImage(
      data: jpegData,
      mediaType: "image/jpeg"
    )
  }

  // MARK: - Private Helpers

  private static func compressedJPEGData(for image: UIImage, preferredQuality: CGFloat) -> Data? {
    let maxSide = max(image.size.width, image.size.height)
    guard maxSide > 0 else { return nil }

    var currentMaxDimension = min(maxSide, maxDimension)
    var bestAttempt: Data?

    while true {
      let scaledImage = resize(image, maxDimension: currentMaxDimension)

      for quality in compressionQualities(startingAt: preferredQuality) {
        guard let data = scaledImage.jpegData(compressionQuality: quality) else {
          continue
        }

        bestAttempt = data
        if data.count <= maxUploadBytes {
          return data
        }
      }

      guard currentMaxDimension > minimumDimension else {
        break
      }

      let nextDimension = floor(currentMaxDimension * iterativeDownscaleFactor)
      guard nextDimension < currentMaxDimension else {
        break
      }
      currentMaxDimension = max(minimumDimension, nextDimension)
    }

    guard let bestAttempt, bestAttempt.count <= maxUploadBytes else {
      return nil
    }

    return bestAttempt
  }

  private static func compressionQualities(startingAt preferredQuality: CGFloat) -> [CGFloat] {
    let initialQuality = min(max(preferredQuality, minimumQuality), 1)
    var qualities = [initialQuality]
    var currentQuality = initialQuality

    while currentQuality > minimumQuality {
      let nextQuality = max(minimumQuality, currentQuality - 0.1)
      guard nextQuality < currentQuality else { break }
      qualities.append(nextQuality)
      currentQuality = nextQuality
    }

    return qualities
  }

  private static func resize(_ image: UIImage, maxDimension: CGFloat) -> UIImage {
    let size = image.size
    let maxSide = max(size.width, size.height)

    guard maxSide > maxDimension else {
      return image
    }

    let scale = maxDimension / maxSide
    let newSize = CGSize(
      width: size.width * scale,
      height: size.height * scale
    )

    let format = UIGraphicsImageRendererFormat.default()
    format.scale = 1
    format.opaque = false

    let renderer = UIGraphicsImageRenderer(size: newSize, format: format)
    return renderer.image { _ in
      image.draw(in: CGRect(origin: .zero, size: newSize))
    }
  }
}
