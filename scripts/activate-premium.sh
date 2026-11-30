#!/usr/bin/env bash
# Load the Premium backend and matching frontend together, then verify API routes.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
policy=retain
if [[ ${1:-} == --existing-users && $# == 2 ]]; then
  policy=$2
elif [[ $# != 0 ]]; then
  printf '%s\n' 'Usage: ./scripts/activate-premium.sh [--existing-users retain|require-approval]' >&2
  exit 2
fi
if [[ $policy != retain && $policy != require-approval ]]; then
  printf '%s\n' 'Invalid existing-user policy. Choose retain or require-approval.' >&2
  exit 2
fi
# Fail before touching the service when this shell cannot reach its user manager.
if ! systemctl --user show-environment >/dev/null; then
  printf '%s\n' 'Run this command in your Ubuntu host terminal as the Muify service owner; this shell cannot reach the systemd user bus.' >&2
  exit 1
fi
stopped=0
migrated=0
recover_service() {
  local result=$?
  if [[ $result != 0 && $stopped == 1 ]]; then
    if [[ $migrated == 1 ]]; then
      printf '%s\n' 'Activation failed. Attempting to start Muify again; no automatic database restoration is performed.' >&2
      systemctl --user start muify.service || true
    else
      printf '%s\n' 'Migration did not finish. Muify remains stopped to avoid applying an unintended membership policy. Stop any separate worker and rerun this command.' >&2
    fi
    printf '%s\n' 'Inspect: journalctl --user -u muify -n 80 --no-pager' >&2
  fi
  exit "$result"
}
trap recover_service EXIT
systemctl --user stop muify.service
stopped=1
# init_db creates a verified consistent pre-migration backup before altering columns.
.venv/bin/python -m backend.subscription_migrate --existing-users "$policy"
migrated=1
npm run build --prefix frontend
systemctl --user start muify.service
systemctl --user is-active --quiet muify.service
# Readiness checks use no credentials and do not grant or revoke any subscription.
.venv/bin/python - <<'PY'
import json
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
base = 'http://127.0.0.1:8200'

def request(path, method='GET'):
    req = Request(base+path, method=method, data=b'{}' if method=='POST' else None,
                  headers={'Content-Type':'application/json'})
    try:
        with urlopen(req,timeout=3) as response:
            return response.status,response.read()
    except HTTPError as error:
        return error.code,error.read()

problem = 'Server did not become ready.'
for _ in range(30):
    try:
        code,raw = request('/api/health')
        payload = json.loads(raw)
        if code!=200 or payload.get('subscriptionApiVersion')!=1:
            problem = 'Port 8200 is still serving a backend without Premium APIs.'
        elif payload.get('embeddedWorker') and not payload.get('downloadWorker',{}).get('available'):
            problem = 'The API started but its embedded download worker has not reported healthy status.'
        elif request('/api/admin/subscribers')[0]!=401:
            problem = 'Subscriber listing endpoint did not return its expected authentication challenge.'
        elif request('/api/admin/subscribers/'+'0'*32+'/grant','POST')[0]!=401:
            problem = 'Premium grant endpoint did not return its expected authentication challenge.'
        else:
            print('Verified the running Premium API, subscriber list route, and grant route.')
            break
    except (URLError,OSError,ValueError) as error:
        problem = str(error)
    time.sleep(1)
else:
    raise SystemExit('Readiness verification failed: '+problem)
PY
stopped=0
printf '%s\n' 'Premium is activated. Refresh Muify and open Admin → Subscribers → All users.'
