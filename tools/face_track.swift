// WIMS step 2 — face tracking with Apple Vision.
//   usage: swift wims/pipeline/02_face_track.swift <video> <out.json> [stepSeconds]
// Samples the video and writes normalised face boxes (top-left origin, 0–1).
// Used for: zoom origin (SmartZoom), keeping graphics off the face (QC), safe text bands.
import AVFoundation
import Foundation
import Vision

let args = CommandLine.arguments
guard args.count >= 3 else { print("usage: <video> <out.json> [step]"); exit(1) }
let url = URL(fileURLWithPath: args[1])
let step = args.count > 3 ? Double(args[3])! : 0.25

let asset = AVURLAsset(url: url)
let gen = AVAssetImageGenerator(asset: asset)
gen.appliesPreferredTrackTransform = true
gen.requestedTimeToleranceBefore = .zero
gen.requestedTimeToleranceAfter = .zero
let duration = CMTimeGetSeconds(asset.duration)

var samples: [[String: Any]] = []
var t = 0.0
while t < duration {
  let time = CMTime(seconds: t, preferredTimescale: 600)
  if let img = try? gen.copyCGImage(at: time, actualTime: nil) {
    let req = VNDetectFaceRectanglesRequest()
    try? VNImageRequestHandler(cgImage: img, options: [:]).perform([req])
    // Largest face = the speaker.
    let all = (req.results ?? []).filter { $0.confidence > 0.5 }
    if let f = all.max(by: { $0.boundingBox.width < $1.boundingBox.width }) {
      let b = f.boundingBox  // Vision: bottom-left origin
      // every face (B-roll often has several people who must stay clear of graphics)
      let faces = all.map { o -> [String: Double] in
        let r = o.boundingBox
        return ["x": r.minX, "y": 1 - r.maxY, "w": r.width, "h": r.height]
      }
      samples.append([
        "t": (t * 1000).rounded() / 1000,
        "x": b.minX, "y": 1 - b.maxY, "w": b.width, "h": b.height,
        "cx": b.midX, "cy": 1 - b.midY, "confidence": f.confidence, "faces": faces,
      ])
    } else {
      samples.append(["t": t, "face": false])
    }
  }
  t += step
}

let out: [String: Any] = ["source": url.lastPathComponent, "step": step, "duration": duration, "samples": samples]
let data = try! JSONSerialization.data(withJSONObject: out, options: [.prettyPrinted, .sortedKeys])
try! data.write(to: URL(fileURLWithPath: args[2]))
print("✓ \(samples.count) face samples → \(args[2])")
