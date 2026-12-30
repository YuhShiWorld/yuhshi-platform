Pod::Spec.new do |s|
  s.name           = 'YuhCalls'
  s.version        = '1.0.0'
  s.summary        = 'YuhGo and G-YuhGo on a locked iPhone'
  s.description    = 'Rings through the iPhone\'s own call screen.'
  s.license        = { :type => 'UNLICENSED' }
  s.author         = 'CruxOmni Group'
  s.homepage       = 'https://yuhshi.com'
  s.platforms      = { :ios => '16.4' }
  s.source         = { :path => '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks     = 'CallKit', 'PushKit', 'AVFoundation'
  s.source_files   = '**/*.swift'
  s.swift_version  = '5.9'
end
