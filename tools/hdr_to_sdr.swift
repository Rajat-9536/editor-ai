// HDR (iPhone HLG / Dolby Vision) → SDR BT.709 at the SOURCE frame rate, using Apple's own
// tone-mapper (the same AVVideoComposition colour conversion avconvert uses), but without
// avconvert's 30 fps cap. Writes raw BGRA frames to stdout for ffmpeg to encode.
//
//   swift hdr_to_sdr60.swift <input> [fps] | ffmpeg -f rawvideo -pix_fmt bgra -s WxH -r FPS -i - ...
//   swift hdr_to_sdr60.swift <input> [fps] --size      (prints "W H" and exits)
import AVFoundation
import Foundation

let args = CommandLine.arguments
guard args.count >= 2 else { FileHandle.standardError.write("usage: hdr_to_sdr60 <input> [fps] [--size]\n".data(using: .utf8)!); exit(1) }
let url = URL(fileURLWithPath: args[1])
let fps = Int32(args.count >= 3 && Int(args[2]) != nil ? Int(args[2])! : 60)
let asset = AVURLAsset(url: url)

let sem = DispatchSemaphore(value: 0)
var comp: AVMutableVideoComposition!
var track: AVAssetTrack!
Task {
    track = try! await asset.loadTracks(withMediaType: .video).first!
    comp = try! await AVMutableVideoComposition.videoComposition(withPropertiesOf: asset)
    sem.signal()
}
sem.wait()
comp.frameDuration = CMTime(value: 1, timescale: fps)
comp.colorPrimaries = AVVideoColorPrimaries_ITU_R_709_2
comp.colorTransferFunction = AVVideoTransferFunction_ITU_R_709_2
comp.colorYCbCrMatrix = AVVideoYCbCrMatrix_ITU_R_709_2
let W = Int(comp.renderSize.width), H = Int(comp.renderSize.height)
if args.contains("--size") { print("\(W) \(H)"); exit(0) }

let reader = try! AVAssetReader(asset: asset)
let out = AVAssetReaderVideoCompositionOutput(videoTracks: [track], videoSettings: [
    kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
])
out.videoComposition = comp
out.alwaysCopiesSampleData = false
reader.add(out)
reader.startReading()

let stdout = FileHandle.standardOutput
var n = 0
var row = Data(count: W * 4 * H)
while let sb = out.copyNextSampleBuffer() {
    guard let pb = CMSampleBufferGetImageBuffer(sb) else { continue }
    CVPixelBufferLockBaseAddress(pb, .readOnly)
    let base = CVPixelBufferGetBaseAddress(pb)!.assumingMemoryBound(to: UInt8.self)
    let bpr = CVPixelBufferGetBytesPerRow(pb)
    row.withUnsafeMutableBytes { (dst: UnsafeMutableRawBufferPointer) in
        for y in 0..<H { memcpy(dst.baseAddress! + y * W * 4, base + y * bpr, W * 4) }
    }
    CVPixelBufferUnlockBaseAddress(pb, .readOnly)
    stdout.write(row)
    n += 1
}
if reader.status == .failed { FileHandle.standardError.write("reader failed: \(String(describing: reader.error))\n".data(using: .utf8)!); exit(2) }
FileHandle.standardError.write("frames: \(n)\n".data(using: .utf8)!)
