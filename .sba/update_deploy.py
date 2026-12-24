"""Same-instance update: independently verified persistent backup precedes every upgrade write."""
import json
import os
import time

from boundary import DeploymentError, require
from cloud_transport import CloudApi, OperationState, RuntimeClient
from configuration import isolated
from deployment_process import DeploymentProcess
from deployment_secrets import deployment_secrets
from email_routing import bind_extra_routing, prepare_extra_routing
from initial_resources import verify_database_initialization
from managed_instance import managed_state
from object_snapshot import ObjectStore
from private_files import secret_file
from progress import Progress
from worker_download import verify_uploaded_worker
from public_verify import verify_public
from published_settings import verify_settings
from release import prepare_release
from runtime_acceptance import email_version, migrate_email, verify_administrator
from snapshot_bundle import private_directory
from snapshot_lifecycle import capture_backup
from update_preservation import prove_update_preserved


def update(request, directory):
    config = request['configuration']; material = deployment_secrets(config)
    directory = private_directory(directory); state = OperationState(directory, request['taskId']); checks = []
    progress = Progress(request, state)
    try:
        with progress.stage('runtime-build'):
            release = prepare_release(request, directory / 'build')
            progress.api = api = CloudApi(config['accountId'], material.token, state)
            runtime = RuntimeClient(config, state)
            process = DeploymentProcess(request, release, directory / 'cloud', state, material)
            process.verify_seal()
        with progress.stage('previous-verify'):
            verify_public({**request, **request['previous']})
            before = managed_state(config, api)
            verify_settings(config, api, release, material.workers, before['domains'], previous=request['previous'])
            email_version(material, runtime)
            extra_routing = prepare_extra_routing(config, api)
            checks.append({'id': 'previous-release-verified', 'passed': True})
            store = ObjectStore(config, material.workers['platform']['EASYEMAIL_SBA_CONTROL_SECRET'], state)
            source = {'configuration': config, **request['previous'], 'taskId': request['taskId']}
        with progress.stage('backup', 'resource-emailDb', 'resource-platformDb', 'resource-outbox'):
            upgrade_started = int(time.time())
            backup = capture_backup(api, store, source, material.archive_key, directory / 'backup', attempts=4)
            if progress.mailbox:
                progress.backup_version = backup['object']['version']
            with secret_file(directory / 'backup-reference.json') as file:
                json.dump({key: backup[key] for key in ('id', 'createdAt', 'object')}, file)
                file.flush(); os.fsync(file.fileno())
            checks.append({'id': 'backup-created', 'passed': True})
        with progress.stage('platform-migrate', 'resource-platformDb'):
            require(managed_state(config, api) == before, 'EASYEMAIL_INSTANCE_CHANGED')
            process.migrate_platform()
        for role in ('email', 'platform'):
            with progress.stage(role + '-publish', 'target-0' if role == 'email' else 'target-2'):
                require(managed_state(config, api) == before, 'EASYEMAIL_INSTANCE_CHANGED')
                process.publish(role)
                if 'executionPlan' in request:
                    verify_uploaded_worker(config, api, release, role)
            if role == 'email':
                with progress.stage('email-migrate', 'resource-emailDb'):
                    migrate_email(material, runtime)
        with progress.stage('publication-verify'):
            verify_database_initialization(config, api, release)
            verify_settings(config, api, release, material.workers, before['domains'])
            require(managed_state(config, api) == before, 'EASYEMAIL_INSTANCE_CHANGED')
        with progress.stage('preservation-verify', 'resource-emailDb', 'resource-platformDb'):
            prove_update_preserved(backup, api, store, config, directory / 'postupdate', checks=checks, upgrade_started=upgrade_started)
            checks.append({'id': 'data-preserved', 'passed': True})
        if extra_routing:
            with progress.stage('extra-routing', 'target-4'):
                bind_extra_routing(config, api, extra_routing)
        with progress.stage('administrator-verify', 'resource-platformDb'):
            verify_administrator(config, material, runtime)
        checks += [{'id': 'administrator-login-verified', 'passed': True}, {'id': 'self-provider-authenticated', 'passed': True}]
        if isolated(config): checks.append({'id': 'side-effects-isolated', 'passed': True})
        try:
            with progress.stage('public-verify'):
                checks.extend(verify_public(request, expected_markers=process.markers if 'executionPlan' in request else None))
        except DeploymentError as error:
            return progress.result('unknown' if 'executionPlan' in request else 'deployed-unverified', checks, error)
        if 'executionPlan' in request:
            checks.extend({'id': name, 'passed': True} for name in ('plan-applied', 'modules-verified'))
        return progress.result('succeeded', checks)
    except Exception as error:
        return progress.result('unknown' if state.attempted else 'failed', checks, error)
