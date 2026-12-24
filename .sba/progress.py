"""SpringBok connected v3 checkpoints. Never hand the mailbox to build or cloud tools."""
import json
import os
import stat
import time
from contextlib import contextmanager

from boundary import DeploymentError, digest, require
from email_routing import prepare_extra_routing, read_routing
from private_files import runner_directory


UNCONFIRMED = 'EASYEMAIL_CHECKPOINT_UNCONFIRMED'
VERSION = 'EASYEMAIL_RESOURCE_VERSION_UNCONFIRMED'


def wait_ack(path, deadline):
    while time.monotonic() < deadline:
        try:
            info = path.lstat()
        except FileNotFoundError:
            time.sleep(0.1)
            continue
        require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_size == 0, UNCONFIRMED)
        return
    raise DeploymentError(UNCONFIRMED)


def observe(api, config, key, *, exists=None, backup_version=None):
    # Version witnesses only, not snapshots of user data or evidence of a free writer lock.
    if key in ('resource-emailDb', 'resource-platformDb'):
        role = 'email' if key == 'resource-emailDb' else 'platform'
        database = config[role]['database']['id']
        rows = api.query(database, "SELECT type,name,sql FROM sqlite_master WHERE name NOT IN ('_cf_KV','_cf_METADATA') ORDER BY type,name")
        require(all(isinstance(row, dict) and isinstance(row.get('name'), str) for row in rows), VERSION)
        return digest([database, rows])
    if key == 'resource-outbox':
        bucket = config['platform']['outboxBucket']
        row = api.get('/r2/buckets/' + bucket)
        require(isinstance(row, dict) and row.get('name') == bucket and isinstance(row.get('creation_date'), str)
                and row['creation_date'], VERSION)
        return digest([bucket, row['creation_date'], backup_version])
    if key == 'target-4':
        return digest([read_routing(config, api), prepare_extra_routing(config, api)])
    role = {'target-0': 'email', 'target-2': 'platform'}[key]
    worker = config[role]['name']
    scripts = api.get('/workers/scripts')
    require(isinstance(scripts, list) and len(scripts) <= 1000 and
            all(isinstance(item, dict) and isinstance(item.get('id'), str) for item in scripts), VERSION)
    found = [item for item in scripts if item['id'] == worker]
    require(exists is None or bool(found) == exists, VERSION)
    if not found:
        return digest([worker, 'absent'])
    revision = found[0].get('etag') or found[0].get('modified_on')
    require(len(found) == 1 and isinstance(revision, str) and revision, VERSION)
    return digest([worker, revision])


class Progress:
    def __init__(self, request, state):
        self.start = time.monotonic()
        self.state = state
        self.config = request['configuration']
        self.updating = request['action'] == 'update'
        self.backup_version = None
        self.api = None
        self.stages = []
        self.sequence = 0
        self.mailbox = None
        if 'SBA_CHECKPOINT_DIR' in os.environ:
            self.mailbox = runner_directory('SBA_CHECKPOINT_DIR', UNCONFIRMED)
            require(not any(self.mailbox.iterdir()), UNCONFIRMED)
        require(self.mailbox or 'executionPlan' not in request, UNCONFIRMED)

    def _send(self, step, status, effects, keys):
        exists = self.updating if status == 'started' else True if status == 'succeeded' else None
        resources = [{'key': key, 'versionDigest': observe(self.api, self.config, key, exists=exists,
                                                           backup_version=self.backup_version)} for key in keys]
        self.sequence += 1
        event = {'sequence': self.sequence, 'id': step, 'status': status, 'effects': effects, 'resources': resources}
        body = json.dumps(event, separators=(',', ':')).encode('utf8')
        path = self.mailbox / f'checkpoint-{self.sequence}.json'
        ack = path.with_suffix('.ack')
        require(len(body) <= 1536 and self.sequence <= 64 and not os.path.lexists(path) and not os.path.lexists(ack), UNCONFIRMED)
        tmp = path.with_suffix('.pending')
        try:
            with tmp.open('xb') as stream:
                stream.write(body)
                stream.flush()
                os.fsync(stream.fileno())
            tmp.rename(path)
            wait_ack(ack, min(self.start + 3585, time.monotonic() + 30))
        except OSError:
            raise DeploymentError(UNCONFIRMED) from None

    @contextmanager
    def stage(self, step, *keys):
        if not self.mailbox:
            yield
            return
        started = time.monotonic()
        count = len(self.state.value['writes'])
        row = {'id': step, 'status': 'succeeded', 'effects': 'NONE'}
        try:
            if keys:
                self._send(step, 'started', 'POSSIBLE', keys)
            try:
                yield
            except Exception:
                if keys:
                    attempted = len(self.state.value['writes']) > count
                    self._send(step, 'unknown' if attempted else 'failed', 'POSSIBLE' if attempted else 'NONE', keys)
                raise
            if keys:
                if len(self.state.value['writes']) > count:
                    row['effects'] = 'COMMITTED'
                self._send(step, 'succeeded', row['effects'], keys)
        except Exception:
            row['status'] = 'unknown' if self.state.attempted else 'failed'
            if len(self.state.value['writes']) > count:
                row['effects'] = 'POSSIBLE'
            raise
        finally:
            row['durationMs'] = int((time.monotonic() - started) * 1000)
            self.stages.append(row)

    def result(self, status, checks, error=None):
        result = {'status': status, 'checks': checks}
        if error:
            result['errorCode'] = error.code if isinstance(error, DeploymentError) else 'EASYEMAIL_UNEXPECTED_FAILURE'
        elapsed = int((time.monotonic() - self.start) * 1000)
        if not self.stages or elapsed > 3600000:
            return result
        stages = list(self.stages)
        if status == 'deployed-unverified':
            # Positive v3 timelines cannot contain a failed stage. Keep the failed check explicit.
            failed = stages.pop()
            checks.append({'id': failed['id'], 'passed': False, 'durationMs': failed['durationMs']})
        diag = {'durationMs': elapsed, 'stages': stages}
        if status in ('failed', 'unknown'):
            if stages[-1]['status'] != status:
                return result
            step = stages[-1]['id']
            effects = 'POSSIBLE' if stages[-1]['effects'] == 'POSSIBLE' else 'COMMITTED' if self.state.attempted else 'NONE'
            category = 'WRITE_UNCONFIRMED' if effects == 'POSSIBLE' else 'PROVIDER_FAILURE'
            if step == 'runtime-build': category = 'BUILD_FAILURE'
            elif step.endswith('verify') and effects != 'POSSIBLE': category = 'VERIFICATION_FAILURE'
            elif result['errorCode'] == UNCONFIRMED: category = 'EXECUTION_UNCONFIRMED'
            diag.update(failedStep=step, effects=effects, category=category, retryable=False,
                        recovery='RECONCILE_REQUIRED' if status == 'unknown' else 'MANUAL_REVIEW')
        result['diagnostics'] = diag
        return result
