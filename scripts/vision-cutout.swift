import Foundation
import Vision
import CoreImage
import ImageIO
import UniformTypeIdentifiers

struct CutoutJob: Decodable {
  let input: String
  let output: String
}

guard CommandLine.arguments.count >= 2 else {
  fputs("Usage: vision-cutout <manifest.json>\n", stderr)
  exit(1)
}

let manifestURL = URL(fileURLWithPath: CommandLine.arguments[1])
let manifestData = try Data(contentsOf: manifestURL)
let jobs = try JSONDecoder().decode([CutoutJob].self, from: manifestData)

let ciContext = CIContext(options: [.useSoftwareRenderer: false])

func processJob(_ job: CutoutJob) throws {
  let inURL = URL(fileURLWithPath: job.input)
  let outURL = URL(fileURLWithPath: job.output)
  try FileManager.default.createDirectory(
    at: outURL.deletingLastPathComponent(),
    withIntermediateDirectories: true
  )

  guard let srcImage = CIImage(contentsOf: inURL) else {
    throw NSError(domain: "VisionCutout", code: 1, userInfo: [NSLocalizedDescriptionKey: "Cannot load \(job.input)"])
  }

  let handler = VNImageRequestHandler(ciImage: srcImage, options: [:])
  let request = VNGenerateForegroundInstanceMaskRequest()
  try handler.perform([request])

  guard let result = request.results?.first else {
    throw NSError(domain: "VisionCutout", code: 2, userInfo: [NSLocalizedDescriptionKey: "No mask result for \(job.input)"])
  }

  let maskBuffer = try result.generateScaledMaskForImage(forInstances: result.allInstances, from: handler)
  let maskImage = CIImage(cvPixelBuffer: maskBuffer)
  let clearBg = CIImage(color: CIColor(red: 0, green: 0, blue: 0, alpha: 0)).cropped(to: srcImage.extent)

  guard let blend = CIFilter(name: "CIBlendWithMask") else {
    throw NSError(domain: "VisionCutout", code: 3, userInfo: [NSLocalizedDescriptionKey: "CIBlendWithMask unavailable"])
  }
  blend.setValue(srcImage, forKey: kCIInputImageKey)
  blend.setValue(clearBg, forKey: kCIInputBackgroundImageKey)
  blend.setValue(maskImage, forKey: kCIInputMaskImageKey)

  guard let outputImage = blend.outputImage?.cropped(to: srcImage.extent),
        let cgImage = ciContext.createCGImage(outputImage, from: srcImage.extent, format: .RGBA8, colorSpace: CGColorSpace(name: CGColorSpace.sRGB)) else {
    throw NSError(domain: "VisionCutout", code: 4, userInfo: [NSLocalizedDescriptionKey: "Render failed for \(job.input)"])
  }

  guard let dest = CGImageDestinationCreateWithURL(outURL as CFURL, UTType.png.identifier as CFString, 1, nil) else {
    throw NSError(domain: "VisionCutout", code: 5, userInfo: [NSLocalizedDescriptionKey: "Cannot create destination \(job.output)"])
  }
  CGImageDestinationAddImage(dest, cgImage, nil)
  if !CGImageDestinationFinalize(dest) {
    throw NSError(domain: "VisionCutout", code: 6, userInfo: [NSLocalizedDescriptionKey: "Finalize failed for \(job.output)"])
  }
}

for (index, job) in jobs.enumerated() {
  try processJob(job)
  if (index + 1) % 10 == 0 || index + 1 == jobs.count {
    print("Cutout \(index + 1)/\(jobs.count)")
  }
}
