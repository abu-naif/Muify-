"""Exercise the host activation script against isolated command boundaries."""
import os
from pathlib import Path
import shutil
import subprocess


def run_activation(tmp_path,**flags):
    project=tmp_path/'project'
    (project/'scripts').mkdir(parents=True)
    (project/'.venv/bin').mkdir(parents=True)
    commands=tmp_path/'bin'; commands.mkdir()
    log=tmp_path/'actions.log'
    script=Path(__file__).resolve().parents[1]/'scripts/activate-premium.sh'
    shutil.copyfile(script,project/'scripts/activate-premium.sh')
    stubs={
        commands/'systemctl': '''#!/usr/bin/env bash
printf 'systemctl %s\\n' "$*" >> "$ACTIVATION_LOG"
if [[ "$*" == '--user show-environment' && ${FAKE_BUS_FAIL:-0} == 1 ]]; then exit 1; fi
''',
        commands/'npm': '''#!/usr/bin/env bash
printf 'npm %s\\n' "$*" >> "$ACTIVATION_LOG"
if [[ ${FAKE_BUILD_FAIL:-0} == 1 ]]; then exit 1; fi
''',
        project/'.venv/bin/python': '''#!/usr/bin/env bash
printf 'python %s\\n' "$*" >> "$ACTIVATION_LOG"
if [[ ${1:-} == '-m' && ${FAKE_MIGRATION_FAIL:-0} == 1 ]]; then exit 1; fi
if [[ ${1:-} == '-' ]]; then cat >/dev/null; fi
''',
    }
    for path,source in stubs.items(): path.write_text(source); path.chmod(0o700)
    env={**os.environ,'PATH':str(commands)+os.pathsep+os.environ['PATH'],'ACTIVATION_LOG':str(log),**flags}
    result=subprocess.run(['bash',str(project/'scripts/activate-premium.sh'),'--existing-users','retain'],env=env,capture_output=True,text=True,timeout=10)
    return result,log.read_text().splitlines()

def test_premium_activation_preflight_does_not_stop_service_when_bus_is_blocked(tmp_path):
    result,actions=run_activation(tmp_path,FAKE_BUS_FAIL='1')
    assert result.returncode==1
    assert actions==['systemctl --user show-environment']
    assert 'Ubuntu host terminal' in result.stderr

def test_premium_activation_orders_migration_build_start_and_verification(tmp_path):
    result,actions=run_activation(tmp_path)
    assert result.returncode==0,result.stderr
    assert actions==[
        'systemctl --user show-environment',
        'systemctl --user stop muify.service',
        'python -m backend.subscription_migrate --existing-users retain',
        'npm run build --prefix frontend',
        'systemctl --user start muify.service',
        'systemctl --user is-active --quiet muify.service',
        'python -',
    ]
    assert 'Premium is activated' in result.stdout

def test_premium_activation_attempts_service_recovery_after_build_failure(tmp_path):
    result,actions=run_activation(tmp_path,FAKE_BUILD_FAIL='1')
    assert result.returncode==1
    assert actions[-1]=='systemctl --user start muify.service'
    assert 'no automatic database restoration' in result.stderr
    assert 'python -' not in actions


def test_premium_activation_does_not_apply_another_policy_after_failed_migration(tmp_path):
    result,actions=run_activation(tmp_path,FAKE_MIGRATION_FAIL='1')
    assert result.returncode==1
    assert 'systemctl --user start muify.service' not in actions
    assert 'Muify remains stopped' in result.stderr
