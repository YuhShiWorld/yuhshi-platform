#!/usr/bin/env bash
# YuhShi's own virus check (registers/hosting.v1.json "scan"; registers/market.v1.json files.virusCheck): ClamAV (GPL-2.0,
# the one exception to G10: owner, 2026-12-24), run unchanged from Debian's own package on a server of its own, so none
# of its code is in YuhShi's. YuhShi's API sends a file over HTTPS with a secret and gets one word back: clean, harmful or
# unsure. Nothing is written down: a file is read through memory and forgotten, and no name or person comes with it.
# Caddy (Apache-2.0) gets and renews the certificate by itself once the DNS record points here. Runs at every boot.
set -euo pipefail
# Any provider: on any Debian 12 server with 4 GB of memory, put YUHSHI_HOST and SCAN_SECRET in /etc/yuhshi/server.env
# (readable by root only) and run this script as root. On Google Cloud they come from the machine's settings and Secret
# Manager instead.
if [ -f /etc/yuhshi/server.env ]; then
  . /etc/yuhshi/server.env
  host="$YUHSHI_HOST"
  scanSecret() { echo "$SCAN_SECRET"; }
else
  md() { curl -fsS -H 'Metadata-Flavor: Google' "http://metadata.google.internal/computeMetadata/v1/instance/attributes/$1"; }
  host=$(md yuhshi-host); prefix=$(md yuhshi-secret-prefix); project=$(md yuhshi-project)
  scanSecret() { gcloud secrets versions access latest --project "$project" --secret "${prefix}secret"; }
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq && apt-get install -y -qq clamav-daemon clamav-freshclam caddy python3 curl ca-certificates unattended-upgrades >/dev/null
# Room for the moment new signatures are read in.
if [ ! -f /swapfile ]; then fallocate -l 2G /swapfile; chmod 600 /swapfile; mkswap /swapfile >/dev/null; fi
swapon /swapfile 2>/dev/null || true

cat > /etc/clamav/clamd.conf <<'CONF'
LocalSocket /run/clamav/clamd.ctl
LocalSocketGroup clamav
LocalSocketMode 660
FixStaleSocket true
User clamav
DatabaseDirectory /var/lib/clamav
LogSyslog true
LogFileMaxSize 0
# As large as a file on YuhShi may be (registers/market.v1.json files.maxBytes, 200 MB), and what it unpacks to.
StreamMaxLength 210M
MaxFileSize 210M
MaxScanSize 1000M
MaxFiles 20000
MaxRecursion 20
MaxScanTime 300000
MaxThreads 2
ReadTimeout 300
CommandReadTimeout 60
# What it could not look into is said, never passed as clean.
AlertExceedsMax yes
AlertEncrypted yes
# One copy of the signatures in memory; a check waits a moment while new ones are read in.
ConcurrentDatabaseReload no
SelfCheck 600
CONF
# The signatures: fetched now if there are none, then every hour by themselves.
if ! ls /var/lib/clamav/daily.c?d >/dev/null 2>&1; then systemctl stop clamav-freshclam || true; freshclam --quiet || true; fi

install -d -m 0755 /usr/local/lib/yuhshi
cat > /usr/local/lib/yuhshi/scan.py <<'GATEWAY'
"""The door to ClamAV: POST /scan with the secret and a file; the answer is one word. Only Python's own library."""
import glob, hmac, json, os, socket, struct, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

CLAMD = os.environ.get('CLAMD', '/run/clamav/clamd.ctl')
SIGNATURES = os.environ.get('SIGNATURES', '/var/lib/clamav')
MAX_BYTES = 210 * 1024 * 1024
MAX_AGE_DAYS = 7
with open(os.path.join(os.environ['CREDENTIALS_DIRECTORY'], 'secret')) as f:
    SECRET = f.read().strip()
assert len(SECRET) >= 32
TURNS = threading.BoundedSemaphore(2)


def fresh():
    """Whether the signatures are from this week: old ones would call a new virus clean."""
    at = [os.path.getmtime(p) for p in glob.glob(os.path.join(SIGNATURES, '*')) if os.path.isfile(p)]
    return bool(at) and time.time() - max(at) < MAX_AGE_DAYS * 86400


def meaning(said):
    said = said.strip('\0\n ')
    if said == 'stream: OK':
        return 'clean'
    if 'size limit exceeded' in said:
        return 'unsure'
    if said.startswith('stream: ') and said.endswith(' FOUND'):
        # Locked, or more inside than it may unpack: not a virus, and not clean either.
        return 'unsure' if said[8:].startswith(('Heuristics.Encrypted', 'Heuristics.Limits.Exceeded')) else 'harmful'
    raise RuntimeError('ClamAV did not check it')


def scan(body, size):
    with socket.socket(socket.AF_UNIX) as s:
        s.settimeout(600)
        s.connect(CLAMD)
        s.sendall(b'zINSTREAM\0')
        left = size
        try:
            while left:
                part = body.read(min(65536, left))
                if not part:
                    raise ConnectionError('The file stopped arriving')
                left -= len(part)
                s.sendall(struct.pack('!I', len(part)) + part)
            s.sendall(struct.pack('!I', 0))
        except BrokenPipeError:
            pass  # ClamAV has already said why.
        said = b''
        while part := s.recv(4096):
            said += part
        return meaning(said.decode('utf-8', 'replace'))


class Door(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    timeout = 300

    def log_message(self, *_):
        pass

    def say(self, status, body):
        out = json.dumps(body).encode()
        self.send_response(status)
        self.send_header('content-type', 'application/json')
        self.send_header('content-length', str(len(out)))
        self.send_header('connection', 'close')
        self.end_headers()
        self.wfile.write(out)
        self.close_connection = True

    def do_POST(self):
        if not hmac.compare_digest(self.headers.get('authorization', '').encode(), f'Bearer {SECRET}'.encode()):
            return self.say(401, {'ok': False})
        size = self.headers.get('content-length', '')
        if self.path != '/scan' or not size.isdigit():
            return self.say(400, {'ok': False})
        if int(size) > MAX_BYTES:
            return self.say(200, {'ok': True, 'answer': 'unsure'})
        if not fresh():
            return self.say(503, {'ok': False, 'why': 'old signatures'})
        if not TURNS.acquire(timeout=120):
            return self.say(503, {'ok': False, 'why': 'busy'})
        try:
            answer = scan(self.rfile, int(size))
        except Exception:
            return self.say(503, {'ok': False, 'why': 'not checked'})
        finally:
            TURNS.release()
        self.say(200, {'ok': True, 'answer': answer})


ThreadingHTTPServer(('127.0.0.1', int(os.environ.get('PORT', '8080'))), Door).serve_forever()
GATEWAY

install -d -m 0750 /etc/yuhshi
(umask 077; scanSecret > /etc/yuhshi/scan-secret)
cat > /etc/systemd/system/yuhshi-scan.service <<'UNIT'
[Unit]
Description=YuhShi virus check (the door to ClamAV)
After=network-online.target clamav-daemon.service
Wants=network-online.target
[Service]
DynamicUser=true
SupplementaryGroups=clamav
LoadCredential=secret:/etc/yuhshi/scan-secret
ExecStart=/usr/bin/python3 /usr/local/lib/yuhshi/scan.py
Restart=always
RestartSec=3
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
NoNewPrivileges=true
[Install]
WantedBy=multi-user.target
UNIT
cat > /etc/caddy/Caddyfile <<CADDY
$host {
  reverse_proxy 127.0.0.1:8080
}
CADDY
systemctl daemon-reload
systemctl enable clamav-freshclam clamav-daemon yuhshi-scan caddy
systemctl restart clamav-freshclam clamav-daemon yuhshi-scan caddy
