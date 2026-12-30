#!/usr/bin/env bash
# A call on a locked Android phone, tried on the real app in an emulator (registers/calls.v1.json incoming.locked): it fills
# the locked screen, nothing of YuhShi shows but the cover (nobody is signed in here), it goes quiet when the phone is
# turned face down, and the lock is back when the ring is over. Pictures of every step go to the folder given.
set -euo pipefail
APK=$1; OUT=$2; APP=com.yuhshi.app
mkdir -p "$OUT"
fail() { echo "FAILED: $1"; adb exec-out screencap -p > "$OUT/failed.png" || true; adb logcat -d -t 400 > "$OUT/log.txt" || true; exit 1; }
top() { adb shell dumpsys activity activities | grep -E "topResumedActivity|mResumedActivity" | head -1; }
locked() { adb shell dumpsys window | grep -qE "mDreamingLockscreen=true|isKeyguardShowing=true|mShowingLockscreen=true"; }
notice() { adb shell dumpsys notification --noredact | grep -A25 "NotificationRecord.*pkg=$APP" | grep -oE "channel=yuhshi-ring-[a-z]+|mId='yuhshi-ring-[a-z]+'" | head -1 || true; }
until_true() { for _ in $(seq "$1"); do if "$2"; then return 0; fi; sleep 1; done; return 1; }
adb root >/dev/null; adb wait-for-device
adb install -r -g "$APK"
adb shell appops set $APP USE_FULL_SCREEN_INTENT allow
adb shell locksettings set-pin 1111
# Opened once, as on every phone, then closed.
adb shell monkey -p $APP -c android.intent.category.LAUNCHER 1 >/dev/null; sleep 20
adb exec-out screencap -p > "$OUT/1-open.png"
[ -n "$(adb shell pidof $APP)" ] || fail "YuhShi doesn't stay open"
adb shell input keyevent KEYCODE_HOME; sleep 2
adb shell am kill $APP; sleep 1
adb emu sensor set acceleration 0:0:9.8
adb shell input keyevent KEYCODE_SLEEP; sleep 3
until_true 10 locked || fail "the phone didn't lock"
NOW=$(adb shell date +%s | tr -d '\r')
CALL="{\"id\":\"nwc_try\",\"title\":\"Someone is calling you on YuhShi\",\"name\":\"\",\"named\":false,\"group\":false,\"ticket\":\"\",\"until\":$(( (NOW + 45) * 1000 )),\"sound\":\"device\"}"
adb shell "am broadcast -n $APP/com.yuhshi.calls.RingReceiver -a com.yuhshi.calls.TRY --es yuhshi.ring '$CALL'"
ours() { top | grep -q $APP; }
until_true 20 ours || fail "the ring didn't fill the locked screen"
sleep 8
locked || fail "the phone was unlocked by the ring"
adb exec-out screencap -p > "$OUT/2-rings-locked.png"
echo "rings on: $(notice)"
notice | grep -q device || fail "no ring of its own"
adb emu sensor set acceleration 0:0:-9.8
quiet() { notice | grep -q quiet; }
until_true 6 quiet || fail "turned face down, it kept ringing"
adb exec-out screencap -p > "$OUT/3-face-down.png"
over() { [ -z "$(notice)" ]; }
until_true 45 over || fail "it rang on after its time"
back() { ! ours; }
until_true 10 back || fail "YuhShi stayed over the lock"
locked || fail "the lock was not back"
adb exec-out screencap -p > "$OUT/4-locked-again.png"
echo "A call on a locked phone works."
