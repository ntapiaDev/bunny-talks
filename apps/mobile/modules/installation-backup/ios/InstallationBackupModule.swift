import ExpoModulesCore
import Foundation

public final class InstallationBackupModule: Module {
  public func definition() -> ModuleDefinition {
    Name("InstallationBackup")

    Function("exclude") { (input: URL, createDirectory: Bool) in
      guard input.isFileURL, let documents = self.appContext?.config.documentDirectory else {
        throw BackupExclusionError.invalidPath
      }
      let sqlite = documents.appendingPathComponent("SQLite", isDirectory: true).standardizedFileURL
      let marker = documents.appendingPathComponent("session-installation-v2").standardizedFileURL
      var file = input.standardizedFileURL
      let isDatabaseDirectory = file.path == sqlite.path
      guard isDatabaseDirectory || (file.path == marker.path && !createDirectory) else {
        throw BackupExclusionError.invalidPath
      }
      if createDirectory {
        try FileManager.default.createDirectory(at: file, withIntermediateDirectories: true)
      }
      let kind = try file.resourceValues(forKeys: [.isDirectoryKey, .isRegularFileKey, .isSymbolicLinkKey])
      guard kind.isSymbolicLink == false,
            (isDatabaseDirectory ? kind.isDirectory == true : kind.isRegularFile == true) else {
        throw BackupExclusionError.invalidPath
      }
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try file.setResourceValues(values)
      let observed = try URL(fileURLWithPath: file.path).resourceValues(forKeys: [.isExcludedFromBackupKey])
      guard observed.isExcludedFromBackup == true else {
        throw BackupExclusionError.exclusionUnconfirmed
      }
    }
  }
}

private enum BackupExclusionError: Error {
  case invalidPath
  case exclusionUnconfirmed
}
