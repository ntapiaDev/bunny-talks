import Darwin
import Foundation

guard CommandLine.arguments.count == 2 else { exit(2) }
do {
    let documents = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
    var exclusions: [String: String] = [:]
    for (name, directory) in [("session-installation-v2", false), ("SQLite", true)] {
        let url = documents.appendingPathComponent(name, isDirectory: directory)
        guard let values = try? url.resourceValues(forKeys: [.isDirectoryKey, .isRegularFileKey,
                                                            .isSymbolicLinkKey, .isExcludedFromBackupKey]),
              values.isSymbolicLink == false,
              (directory ? values.isDirectory == true : values.isRegularFile == true),
              let value = values.isExcludedFromBackup else {
            exclusions[name] = "UNAVAILABLE"
            continue
        }
        exclusions[name] = value ? "EXCLUDED" : "NOT_EXCLUDED"
    }
    print(String(decoding: try JSONEncoder().encode(exclusions), as: UTF8.self))
} catch {
    exit(2)
}
