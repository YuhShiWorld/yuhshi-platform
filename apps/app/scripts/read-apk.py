"""Reads the finished Android app and refuses one that asks a phone for something registers/permissions.v1.json doesn't
have (rule 89), or that has no YuhShi icon. Usage: read-apk.py app-release.apk [most MB] (needs aapt2 from the Android SDK)."""
import glob
import json
import os
import re
import subprocess
import sys

apk = sys.argv[1]
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
sdk = os.environ.get('ANDROID_HOME') or os.environ.get('ANDROID_SDK_ROOT') or ''
aapt = sorted(glob.glob(f'{sdk}/build-tools/*/aapt2'))[-1]
badging = subprocess.run([aapt, 'dump', 'badging', apk], capture_output=True, text=True, check=True).stdout
asked = sorted(set(re.findall(r"uses-permission(?:-sdk-\d+)?: name='([^']+)'", badging)))
blocked = json.load(open(os.path.join(root, 'app.json')))['expo']['android']['blockedPermissions']
# Android adds reading by itself to an app that may write; that is not asked for, and it ends where the writing ends.
implied = set(re.findall(r"uses-implied-permission: name='([^']+)'", badging))
lines = dict(re.findall(r"uses-permission(?:-sdk-\d+)?: name='([^']+)'(.*)", badging))
until9 = lambda p: "maxSdkVersion='28'" in lines.get(p, '')
bad = [p for p in asked if p in blocked and not (p in implied and until9(p))]
WRITE = 'android.permission.WRITE_EXTERNAL_STORAGE'
if WRITE in asked and not until9(WRITE):
    bad.append(f'{WRITE} on Android 10 and newer')
print('\n'.join(asked))
print(f'{os.path.getsize(apk) / 1e6:.1f} MB', re.search(r"package: name='([^']+)'.*?versionName='([^']+)'", badging).groups())
size = os.path.getsize(apk) / 1e6
if len(sys.argv) > 2 and size > float(sys.argv[2]):
    sys.exit(f'{size:.1f} MB, over the {sys.argv[2]} MB it may take')
if bad:
    sys.exit('Never allowed, but in the app: ' + ', '.join(bad))
if 'application-icon' not in badging:
    sys.exit('The app has no icon')
