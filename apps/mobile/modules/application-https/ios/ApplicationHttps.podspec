Pod::Spec.new do |s|
  s.name = 'ApplicationHttps'
  s.version = '0.1.0'
  s.summary = 'Bounded HTTPS transport for Bunny Talks'
  s.homepage = 'https://github.com/ntapiaDev/bunny-talks'
  s.license = { :type => 'Proprietary' }
  s.author = 'Bunny Talks'
  s.source = { :git => 'https://github.com/ntapiaDev/bunny-talks.git' }
  s.platform = :ios, '16.4'
  s.swift_version = '5.9'
  s.static_framework = true
  s.source_files = 'ApplicationHttpsModule.swift', 'UrlSessionHttpsTransport.swift'
  s.frameworks = 'Foundation'

  if ENV['BUNNY_CRYPTO_QUALIFICATION'] == 'synthetic'
    mobile = File.expand_path('../../..', __dir__)
    project = File.read(File.join(mobile, 'ios', 'BunnyTalks.xcodeproj', 'project.pbxproj'))
    bundles = project.scan(/^\s*PRODUCT_BUNDLE_IDENTIFIER = "?([\w.]+)"?;/).flatten.uniq
    unless bundles == ['fr.bunnytalks.mobile.cryptoqualification']
      raise 'Password range qualification requires the synthetic crypto project.'
    end
    s.pod_target_xcconfig = {
      'SWIFT_ACTIVE_COMPILATION_CONDITIONS' => '$(inherited) BUNNY_IOS_PASSWORD_RANGE_FIXTURE'
    }
  end
  s.dependency 'ExpoModulesCore'
end
