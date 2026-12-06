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
  historical: 'fr.bunnytalks.mobile',
  synthetic: 'fr.bunnytalks.mobile.cryptoqualification',
  initialization: 'fr.bunnytalks.mobile.cryptoinitialization',
  https: 'fr.bunnytalks.mobile.cryptoinitialization',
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
def bundleTask = [name: 'createBundleDebugJsAndAssets']
def model = [
  path: ':app',
  rootDir: new File(mobile, 'android'),
  projectDir: new File(mobile, 'android/app'),
  plugins: [withId: { id, action -> assert id in ['com.android.application', 'com.facebook.react']; action() }],
  extensions: [getByName: { plugins[it] }],
  findProperty: { generated.path },
  tasks: [
    matching: { test -> [configureEach: { action -> if (test(bundleTask)) action(bundleTask) }] },
  ],
]
def shell = new GroovyShell(new Binding(gradle: [beforeProject: { it(model) }]))
def runInit = { name ->
  shell.evaluate('import org.gradle.api.GradleException\n' + new File(qualification, name).text)
}
if (profile in ['synthetic', 'initialization', 'https']) runInit('crypto/android.init.gradle')
if (profile == 'historical') runInit('android/https-qualification.init.gradle')
if (profile == 'https') runInit('android/initialization-https.init.gradle')

def xml = 'xml/bunny_initialization_qualification_network_security.xml'
def ca = 'raw/bunny_initialization_qualification_ca.pem'
def includes = { sources, name -> sources.resources.any { new File(it, name).isFile() } }
assert !includes(release, xml) && !includes(release, ca) && !release.manifest
assert includes(debug, xml) == (profile == 'https')
assert includes(debug, ca) == (profile == 'https')
if (profile == 'https') {
  assert !releaseVariant.enable
  assert react.debuggableVariants == []
  assert react.entry == new File(qualification, 'crypto/entry.tsx')
  assert debug.manifest.isFile()
  assert debug.manifest.text.contains('@xml/' + new File(xml).name - '.xml')
}
if (profile in ['standard', 'synthetic', 'initialization']) {
  assert !debug.manifest
  assert react.debuggableVariants == null
}
if (profile == 'historical') {
  assert includes(debug, 'xml/bunny_https_qualification.xml')
  assert includes(debug, 'raw/bunny_https_qualification_ca.pem')
  assert debug.manifest == new File(qualification, 'android/AndroidManifest.xml')
  assert react.entry == new File(qualification, 'https/standard-json-entry.tsx')
}
println "Android source set isolation: $profile"
