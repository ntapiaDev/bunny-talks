// Exercise the real init callbacks with Android/React DSL doubles, without a build.
def mobile = new File(args[0]).canonicalFile
def profile = args[1]
def generated = new File(args[2]).canonicalFile
def qualification = new File(mobile, 'qualification')
def debug = [manifest: null, resources: []]
def release = [manifest: null, resources: []]
def releaseVariant = [enable: true]
def react = [:]
def value = { name -> [set: { it -> react[name] = it }] }
def sourceSet = { model ->
  [manifest: [srcFile: { model.manifest = it }],
   res: [srcDir: { model.resources << it }, srcDirs: { File... dirs -> model.resources.addAll(dirs) }]]
}
def applicationIds = [
  standard: 'fr.bunnytalks.mobile',
  'standard-release': 'fr.bunnytalks.mobile',
  'synthetic-release': 'fr.bunnytalks.mobile.cryptoqualification',
  'initialization-https': 'fr.bunnytalks.mobile.cryptoinitialization',
]
def android = [
  defaultConfig: [applicationId: applicationIds[profile]],
  buildTypes: [getByName: { assert it == 'debug'; [:] }],
  sourceSets: [getByName: { sourceSet([debug: debug, release: release][it]) }],
]
def components = [
  selector: { [withBuildType: { it }] },
  beforeVariants: { buildType, action -> assert buildType == 'release'; action(releaseVariant) },
  finalizeDsl: { it(android) },
]
def plugins = [
  androidComponents: components,
  react: [entryFile: value('entry'), debuggableVariants: value('debuggableVariants')],
]
def model = [
  path: ':app',
  rootDir: new File(mobile, 'android'),
  projectDir: new File(mobile, 'android/app'),
  plugins: [withId: { id, action -> assert id in ['com.android.application', 'com.facebook.react']; action() }],
  extensions: [getByName: { plugins[it] }],
  findProperty: { generated.path },
]
def shell = new GroovyShell(new Binding(gradle: [parent: null, beforeProject: { it(model) }]))
def runInit = { name ->
  shell.evaluate('import org.gradle.api.GradleException\n' + new File(qualification, name).text)
}
def https = profile in ['standard', 'initialization-https']
if (https) runInit('android/qualification-https.init.gradle')

def xml = 'xml/bunny_initialization_qualification_network_security.xml'
def ca = 'raw/bunny_initialization_qualification_ca.pem'
def includes = { sources, name -> sources.resources.any { new File(it, name).isFile() } }
assert !includes(release, xml) && !includes(release, ca) && !release.manifest
assert includes(debug, xml) == https
assert includes(debug, ca) == https
if (https) {
  assert !releaseVariant.enable
  assert debug.manifest == new File(generated, 'AndroidManifest.xml')
  android.defaultConfig.applicationId = 'wrong.application'
  try {
    runInit('android/qualification-https.init.gradle')
    assert false : 'The HTTPS profile accepted a different application identity'
  } catch (org.gradle.api.GradleException failure) {
    assert failure.message == 'Android Qualification HTTPS application identity mismatch'
  }
} else {
  assert releaseVariant.enable && !debug.manifest
}
if (profile == 'initialization-https') {
  assert react.debuggableVariants == []
  assert react.entry == new File(qualification, 'android/initialization-entry.tsx')
} else {
  assert react.debuggableVariants == null && react.entry == null
}
println "Android source set isolation: $profile"
