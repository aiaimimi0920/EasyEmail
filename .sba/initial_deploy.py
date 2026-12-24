"""First deployment into fresh resources; custom domains and routing require explicit declarations."""
from pathlib import Path

from boundary import DeploymentError
from cloud_transport import CloudApi, OperationState, RuntimeClient
from configuration import isolated
from deployment_process import DeploymentProcess
from deployment_secrets import deployment_secrets
from initial_bootstrap import bootstrap
from initial_resources import fresh_resources, verify_database_initialization
from public_verify import verify_public
from published_settings import verify_settings
from production_domains import free_domains, recheck_domain
from email_routing import prepare_routing, bind_routing
from release import prepare_release
from progress import Progress
from worker_download import verify_uploaded_worker


def deploy(request, directory):
    config = request['configuration']
    material = deployment_secrets(config)
    directory = Path(directory)
    directory.mkdir()
    state = OperationState(directory, request['taskId'])
    checks = []
    progress = Progress(request, state)
    try:
        with progress.stage('runtime-build'):
            release = prepare_release(request, directory / 'build')
            progress.api = api = CloudApi(config['accountId'], material.token, state)
            runtime = RuntimeClient(config, state)
            process = DeploymentProcess(request, release, directory / 'cloud', state, material)
            process.verify_seal()
        with progress.stage('resources-verify'):
            domains = free_domains(config, api)
            routing = prepare_routing(config, api)
            resource_digest = fresh_resources(config, api)
            (directory / 'resource-identities.sha256').write_text(resource_digest + '\n', encoding='utf8')
            checks.append({'id': 'fresh-resources-verified', 'passed': True})
        with progress.stage('database-initialize', 'resource-emailDb', 'resource-platformDb'):
            process.initialize_databases()
            verify_database_initialization(config, api, release)
        checks.append({'id': 'database-initialization-verified', 'passed': True})
        for role in ('email', 'platform'):
            with progress.stage(role + '-publish', 'target-0' if role == 'email' else 'target-2'):
                recheck_domain(config, role, api, domains.get(role))
                process.publish(role)
                if 'executionPlan' in request:
                    verify_uploaded_worker(config, api, release, role)
        with progress.stage('publication-verify'):
            verify_settings(config, api, release, material.workers, domains)
        checks.append({'id': 'published-settings-readback', 'passed': True})
        with progress.stage('bootstrap', 'resource-emailDb', 'resource-platformDb'):
            bootstrap(config, material, api, runtime)
        checks += [{'id': 'administrator-login-verified', 'passed': True}, {'id': 'self-provider-authenticated', 'passed': True}]
        if isolated(config): checks.append({'id': 'side-effects-isolated', 'passed': True})
        try:
            with progress.stage('public-verify'):
                checks.extend(verify_public(request, expected_markers=process.markers if 'executionPlan' in request else None))
        except DeploymentError as error:
            # A requested mail target is still unbound: this is not a completed deployment awaiting verification.
            incomplete = routing is not None or 'executionPlan' in request
            return progress.result('unknown' if incomplete else 'deployed-unverified', checks, error)
        with progress.stage('email-routing', *(['target-4'] if routing is not None else [])):
            bind_routing(config, api, routing)
        if routing is not None: checks.append({'id': 'email-routing-bound-readback', 'passed': True})
        if 'executionPlan' in request:
            checks.extend({'id': name, 'passed': True} for name in ('plan-applied', 'modules-verified'))
        return progress.result('succeeded', checks)
    except Exception as error:
        return progress.result('unknown' if state.attempted else 'failed', checks, error)
