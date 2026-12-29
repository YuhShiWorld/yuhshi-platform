"""names.sh's work with Cloudflare's API. CLOUDFLARE_API is another address only in its own test."""
import json, os, sys, urllib.error, urllib.request

API = os.environ.get('CLOUDFLARE_API', 'https://api.cloudflare.com/client/v4')
domain, ip = os.environ['DOMAIN'], os.environ['IP']


def ask(method, path, body=None):
    r = urllib.request.Request(API + path, method=method, data=json.dumps(body).encode() if body else None,
                               headers={'authorization': 'Bearer ' + os.environ['CLOUDFLARE_TOKEN'], 'content-type': 'application/json'})
    try:
        with urllib.request.urlopen(r, timeout=30) as a:
            return json.load(a)['result']
    except urllib.error.HTTPError as e:
        if e.code in (400, 401, 403):
            sys.exit("Cloudflare refused this token. Make one with 'Edit zone DNS' for yuhshi.com, then try again.")
        sys.exit(f'Cloudflare answered {e.code}. Try again in a minute.')


zone = '.'.join(domain.split('.')[-2:])
zones = ask('GET', f'/zones?name={zone}')
if not zones:
    sys.exit(f'This token does not reach {zone}.')
base = f"/zones/{zones[0]['id']}/dns_records"
names = [n + domain for n in ('', 'app.', 'api.', 'status.', 'partners.', 'pay.', 'rooms.', 'relay.')]
there = {n: [r for r in ask('GET', f'{base}?name={n}') if r['type'] in ('A', 'AAAA', 'CNAME')] for n in names}
for n, rs in there.items():
    if len(rs) > 1 or any(r['type'] != 'A' for r in rs):
        sys.exit(f"{n} already leads somewhere else ({', '.join(r['type'] + ' ' + r['content'] for r in rs)}). Nothing was changed.")
for n, rs in there.items():
    want = {'type': 'A', 'name': n, 'content': ip, 'ttl': 300, 'proxied': False}
    if rs and rs[0]['content'] == ip and not rs[0].get('proxied'):
        print(f'  {n} was right')
    elif rs:
        ask('PATCH', f"{base}/{rs[0]['id']}", want)
        print(f'  {n} moved to {ip}')
    else:
        ask('POST', base, want)
        print(f'  {n} added')
print('Done. The certificates arrive by themselves in a few minutes.')
