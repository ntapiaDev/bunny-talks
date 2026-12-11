Pod::Spec.new do |s|
  s.name = 'InstallationBackup'
  s.version = '0.1.0'
  s.summary = 'iOS exclusion of Bunny Talks installation files from system backup'
  s.homepage = 'https://github.com/ntapiaDev/bunny-talks'
  s.license = { :type => 'Proprietary' }
  s.author = 'Bunny Talks'
  s.source = { :git => 'https://github.com/ntapiaDev/bunny-talks.git' }
  s.platform = :ios, '16.4'
  s.swift_version = '5.9'
  s.static_framework = true
  s.source_files = 'InstallationBackupModule.swift'
  s.dependency 'ExpoModulesCore'
end
