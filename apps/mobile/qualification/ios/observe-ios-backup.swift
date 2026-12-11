import Darwin
import Foundation

guard CommandLine.arguments.count == 2 else { exit(2) }
do {
    let documents = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
    var excluded = true
    for (name, directory) in [("session-installation-v2", false), ("SQLite", true)] {
        let url = documents.appendingPathComponent(name, isDirectory: directory)
        let values = try url.resourceValues(forKeys: [.isDirectoryKey, .isRegularFileKey,
                                                     .isSymbolicLinkKey, .isExcludedFromBackupKey])
        guard values.isSymbolicLink == false,
              (directory ? values.isDirectory == true : values.isRegularFile == true),
              let value = values.isExcludedFromBackup else { exit(2) }
        excluded = excluded && value
    }
    print(excluded ? "EXCLUDED" : "NOT_EXCLUDED")
} catch {
    exit(2)
}
