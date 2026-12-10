import Darwin
import Foundation
import Vision

// Print only a fixed verdict. The image and recognized text stay on the runner.
func screenMatches(_ url: URL) throws -> Bool {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .fast
    request.recognitionLanguages = ["en-US"]
    request.usesLanguageCorrection = false
    try VNImageRequestHandler(url: url, options: [:]).perform([request])

    let locale = Locale(identifier: "fr_FR")
    return (request.results ?? []).filter { row in
        guard let candidate = row.topCandidates(1).first, candidate.confidence >= 0.5 else {
            return false
        }
        return candidate.string.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: locale) == "bunny talks"
    }.count == 1
}

guard CommandLine.arguments.count == 2 else { exit(2) }
do {
    let url = URL(fileURLWithPath: CommandLine.arguments[1])
    print(try screenMatches(url) ? "MATCH" : "NO_MATCH")
} catch {
    exit(2)
}
