#!/bin/bash
# Run as root on down-south. The lab starts without physical interfaces or a Tailscale device.
set -euo pipefail
unshare --net --fork --kill-child bash -se <<'LAB'
set -euo pipefail
test ! -e /sys/class/net/tailscale0 || ! ip link show tailscale0 >/dev/null 2>&1
test "$(ip -br link|awk '{print $1}')" = lo
test -z "$(ip route show default)"
ip link set lo up
lab=$(mktemp -d)
trap 'if [ -n "${child:-}" ]; then kill "$child" 2>/dev/null || true;fi; rm -rf -- "$lab"' EXIT
cd "$lab"
export HOME="$lab" XDG_DATA_HOME="$lab/data" XDG_CONFIG_HOME="$lab/conf"
openssl req -newkey rsa:2048 -x509 -days 1 -noenc -subj '/CN=synthetic.invalid' -addext 'subjectAltName=DNS:*.tidex.no,DNS:*.paeonia.no' -keyout origin.key -out origin.crt >/dev/null 2>&1
python3 - <<'PY'
from pathlib import Path
import re
p=Path('/etc/caddy/Caddyfile').read_text()
p=re.sub(r'(?m)^\s*email .+$','',p)
p=re.sub(r'(?m)^\s*import /etc/caddy/norskenavn-mail.caddy$','',p)
p,n=re.subn(r'tls \{\s*dns cloudflare \{env.CF_API_TOKEN\}\s*\}',r'tls origin.crt origin.key',p)
assert n==5 and 'tailscale' not in p
Path('Caddyfile').write_text(p)
PY
caddy run --config Caddyfile >isolated.log 2>&1 &
child=$!
for n in {1..30};do
 if curl -fs --max-time 1 -o /dev/null http://127.0.0.1:2019/config/;then break;fi
 sleep 0.1
done
kill -0 "$child"
python3 - <<'PY'
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
import ssl,socket,threading,hashlib,base64
class Handler(BaseHTTPRequestHandler):
 def log_message(self,*args): pass
 def do_GET(self):
  ws=self.headers.get('Upgrade','').lower()=='websocket'
  self.send_response(101 if ws else 200)
  for k,v in [('X-Test-Host',self.headers.get('Host')),('X-Test-IP',self.headers.get('CF-Connecting-IP')),('X-Test-XFF',self.headers.get('X-Forwarded-For')),('X-Test-TLS',self.headers.get('X-Forwarded-Proto')),('X-Test-Port',str(self.server.server_port))]:
   self.send_header(k,v)
  if ws:
   self.send_header('Connection','Upgrade')
   self.send_header('Upgrade','websocket')
   accept=base64.b64encode(hashlib.sha1((self.headers['Sec-WebSocket-Key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').encode()).digest()).decode()
   self.send_header('Sec-WebSocket-Accept',accept)
  else:self.send_header('Content-Length','0')
  self.end_headers()
 do_POST=do_GET
for p in [3210,3211,3220,3221]:
 srv=ThreadingHTTPServer(('127.0.0.1',p),Handler)
 threading.Thread(target=srv.serve_forever,daemon=True).start()
ctx=ssl.create_default_context(cafile='origin.crt')
for h,port in [('api.paeonia.no',3210),('actions.paeonia.no',3211),('convex.tidex.no',3220),('actions.tidex.no',3221),('api.tidex.no',3221),('identity.tidex.no',3221),('api.tidex.no',None),('identity.tidex.no',None)]:
 for ws in ([False,True] if port in [3210,3220] else [False]):
  # The retired sign-in hosts still serve calendar feeds, and Caddy itself refuses a session refresh.
  retired=h in ('api.tidex.no','identity.tidex.no')
  req='POST /auth/v1/token?grant_type=refresh_token' if port is None else 'GET /functions/v1/calendar-feed/x.ics' if retired else 'GET /version'
  lines=[f'{req} HTTP/1.1',f'Host: {h}','CF-Connecting-IP: 192.0.2.7','Content-Length: 0']
  if ws:lines+=['Connection: Upgrade','Upgrade: websocket','Sec-WebSocket-Version: 13','Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==']
  else: lines+=['Connection: close']
  with ctx.wrap_socket(socket.create_connection(('127.0.0.1',443),timeout=3),server_hostname=h) as sock:
   sock.sendall(('\r\n'.join(lines)+'\r\n\r\n').encode())
   buf=b''
   while b'\r\n\r\n' not in buf or port is None and b'refresh_token_not_found' not in buf:
    part=sock.recv(4096)
    assert part
    buf+=part
   answer=buf.decode().lower()
   if port is None:
    assert ' 400 ' in answer, answer[:360]
    print('isolated',h,'refresh refused OK')
    continue
   assert all(x in answer for x in [' 101 ' if ws else ' 200 ',f'x-test-port: {port}',f'x-test-host: {h}','x-test-ip: 192.0.2.7','x-test-tls: https']), answer[:360]
   print('isolated',h,'WebSocket' if ws else 'HTTP','OK')
PY
echo "No tailscale0, no default routes and no live upstreams in isolated network test."
LAB
