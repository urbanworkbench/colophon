import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

// Builds a macOS .icns file from a single PNG. Used by build.sh because
// iconutil is unreliable on newer macOS releases.

func pngData(from image: CGImage, size: Int) -> Data? {
    let space = CGColorSpaceCreateDeviceRGB()
    guard let context = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
    context.interpolationQuality = .high
    context.draw(image, in: CGRect(x: 0, y: 0, width: size, height: size))
    guard let scaled = context.makeImage() else { return nil }
    let data = NSMutableData()
    guard let destination = CGImageDestinationCreateWithData(data, UTType.png.identifier as CFString, 1, nil) else { return nil }
    CGImageDestinationAddImage(destination, scaled, nil)
    guard CGImageDestinationFinalize(destination) else { return nil }
    return data as Data
}

func appendChunk(_ type: String, _ payload: Data, to out: inout Data) {
    let typeData = Data(type.utf8)
    let length = UInt32(8 + payload.count)
    var big = length.bigEndian
    out.append(typeData)
    withUnsafeBytes(of: &big) { out.append(contentsOf: $0) }
    out.append(payload)
}

let args = CommandLine.arguments
guard args.count >= 3 else {
    FileHandle.standardError.write(Data("usage: makeicns <input.png> <output.icns>\n".utf8))
    exit(1)
}
let inputURL = URL(fileURLWithPath: args[1])
let outputURL = URL(fileURLWithPath: args[2])
guard let source = CGImageSourceCreateWithURL(inputURL as CFURL, nil),
      let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
    FileHandle.standardError.write(Data("makeicns: cannot read \(args[1])\n".utf8))
    exit(1)
}

// (chunk type, pixel size): legacy and modern entries for the standard icon sizes.
let entries: [(String, Int)] = [
    ("icp4", 16), ("icp5", 32), ("icp6", 64),
    ("ic07", 128), ("ic08", 256), ("ic09", 512), ("ic10", 1024),
    ("ic11", 32), ("ic12", 64), ("ic13", 256), ("ic14", 512)
]

var body = Data()
for (type, size) in entries {
    guard let png = pngData(from: image, size: size) else { continue }
    appendChunk(type, png, to: &body)
}

var file = Data("icns".utf8)
var total = UInt32(8 + body.count).bigEndian
withUnsafeBytes(of: &total) { file.append(contentsOf: $0) }
file.append(body)
try file.write(to: outputURL, options: .atomic)
