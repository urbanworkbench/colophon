import Foundation
import ImageIO
import UniformTypeIdentifiers

enum FilePrep {
    struct Prepared {
        let name: String
        let mime: String
        let data: Data
    }

    static func prepare(data: Data, name: String) -> Prepared? {
        let ext = (name as NSString).pathExtension.lowercased()
        switch ext {
        case "jpg", "jpeg":
            return Prepared(name: name, mime: "image/jpeg", data: data)
        case "png":
            return Prepared(name: name, mime: "image/png", data: data)
        case "webp":
            return Prepared(name: name, mime: "image/webp", data: data)
        default:
            break
        }
        if let jpeg = transcodeToJPEG(data) {
            let base = (name as NSString).deletingPathExtension
            let jpegName = (base.isEmpty ? "photo" : base) + ".jpg"
            return Prepared(name: jpegName, mime: "image/jpeg", data: jpeg)
        }
        return nil
    }

    // Converts any format ImageIO can read (TIFF, HEIC, PSD, raw) to a JPEG so
    // the web app can decode it, carrying the EXIF, GPS and TIFF properties across.
    static func transcodeToJPEG(_ data: Data) -> Data? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: 16000
        ]
        let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
            ?? CGImageSourceCreateImageAtIndex(source, 0, nil)
        guard let cgImage = image else { return nil }

        let output = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(output, UTType.jpeg.identifier as CFString, 1, nil) else {
            return nil
        }
        var outputProperties: [CFString: Any] = [
            kCGImageDestinationLossyCompressionQuality: 0.95,
            kCGImagePropertyOrientation: 1
        ]
        if let properties = properties {
            let metadataKeys: [CFString] = [
                kCGImagePropertyExifDictionary,
                kCGImagePropertyTIFFDictionary,
                kCGImagePropertyGPSDictionary,
                kCGImagePropertyExifAuxDictionary
            ]
            for key in metadataKeys {
                if let value = properties[key] {
                    outputProperties[key] = value
                }
            }
        }
        CGImageDestinationAddImage(destination, cgImage, outputProperties as CFDictionary)
        guard CGImageDestinationFinalize(destination) else { return nil }
        return output as Data
    }
}
