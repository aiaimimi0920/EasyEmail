"""应用拥有的 SBA 输入边界；不把公开配置当成凭据通道。"""
import copy
import json
import re
import subprocess
from urllib.parse import urlparse
from boundary import DeploymentError, digest, exact, matches, name, require, version
from configuration import configuration, inventory, isolated
from build_environment import local_git_environment
from cleanup_repair import validate_cleanup
from pipeline import validate_plan


def validate_repair(request, manifest):
    context = request['context']
    is_preview = 'preview' in context
    has_baseline = 'previewBaseline' in context
    is_cleanup = 'cleanup' in context
    has_progress = 'cleanupProgress' in context
    exact(context, ['repairId', 'parentTaskId', 'parentRunId', 'requestDigest', 'resultDigest', 'errorCode'] + (['preview'] if is_preview else []) + (['previewBaseline'] if has_baseline else []) + (['cleanup'] if is_cleanup else []) + (['cleanupProgress'] if has_progress else []))
    require(isinstance(context['parentTaskId'], str) and re.fullmatch(r'dc-[a-f0-9]{32}', context['parentTaskId'])
            and context['parentTaskId'] != request['taskId'])
    require(type(context['parentRunId']) is int and context['parentRunId'] > 0)
    require(all(isinstance(context[key], str) and re.fullmatch(r'[a-f0-9]{64}', context[key])
                for key in ('requestDigest', 'resultDigest')))
    repairs = [row for row in manifest['repairs'] if row['id'] == context['repairId']]
    require(len(repairs) == 1 and context['errorCode'] in repairs[0]['fromErrorCodes'])
    if context['repairId'] == 'complete-prewrite-update' and context['errorCode'] == 'EASYEMAIL_CLOUD_REQUEST_FAILED':
        require(not is_preview and request['previous'] == {
            'applicationVersion': '1.0.75', 'sourceSha': 'ea1a9d7996341666c7e4da807b6ca7e8dcb2e62b'})
    require(is_preview or context['repairId'] != 'complete-preview-credentials')
    actions = repairs[0].get('fromActions', ['deploy', 'update', 'repair'])
    require(is_cleanup == (context['repairId'] == 'complete-preview-cleanup'))
    require(not has_progress or is_cleanup and repairs[0].get('resumeCleanup') is True)
    if is_cleanup:
        require('destroy-preview' in actions)
        validate_cleanup(request, validate_context)
        return
    if is_preview:
        require('preview' in actions and context['parentTaskId'] not in
                (context['preview']['source']['instanceId'], context['preview']['source']['taskId']))
        source = context['preview']['source']
        require(source['sourceSha'] not in (request['sourceSha'], request['previous']['sourceSha']))
        validate_context({**request, 'action': 'preview', 'context': context['preview'],
                          'previous': {field: source[field] for field in ('sourceSha', 'applicationVersion')}})
        if has_baseline:
            baseline = context['previewBaseline']; exact(baseline, ['sourceSha', 'applicationVersion', 'instanceId'])
            require(matches(r'[a-f0-9]{40}', baseline['sourceSha']) and baseline['sourceSha'] not in (request['sourceSha'], source['sourceSha'])
                    and matches(r'dc-[a-f0-9]{32}', baseline['instanceId']) and baseline['instanceId'] not in (request['taskId'], source['instanceId'], source['taskId'])
                    and version(source['applicationVersion']) < version(baseline['applicationVersion']) <= version(request['previous']['applicationVersion']))
    else:
        require(not has_baseline and any(action != 'preview' for action in actions))


def validate_context(request):
    context, target = request['context'], request['configuration']
    require(re.fullmatch(r'test-[a-f0-9]{12}', request['environment']))
    require(context['resources'] == inventory(target) and target['routing'] is None and isolated(target))
    require(all(row['name'].startswith(request['environment']) for row in context['resources'] if row['kind'] != 'domain'))
    require(all(urlparse(target[role]['origin']).hostname.startswith(target[role]['name'] + '.') for role in ('email', 'platform')))
    if request['action'] == 'preview':
        exact(context, ['source', 'resources', 'urls'])
        source = context['source']
        exact(source, ['instanceId', 'taskId', 'sourceSha', 'applicationVersion', 'environment', 'configuration', 'resources', 'resultDigest'])
        configuration(source['configuration'])
        require(source['resources'] == inventory(source['configuration']))
        require(source['environment'] != request['environment'] and source['configuration']['accountId'] == target['accountId'])
        require({k: source[k] for k in ('sourceSha', 'applicationVersion')} == request['previous'])
        require(target['settings'] == source['configuration']['settings'])
        require(set(context['urls']) == {target[role]['origin'] for role in ('email', 'platform')} and len(context['urls']) == 2)
        identity = lambda row: (row['accountId'], row['kind'], row['remoteId'])
        require(not set(map(identity, source['resources'])).intersection(map(identity, context['resources'])))
    else:
        exact(context, ['instanceId', 'previewTaskId', 'resultDigest', 'resources'])
    require(re.fullmatch(r'[a-f0-9]{64}', context.get('resultDigest', context.get('source', {}).get('resultDigest', ''))))
    identities = context.get('source', context)
    for key in ('instanceId', 'taskId') if request['action'] == 'preview' else ('instanceId', 'previewTaskId'):
        require(re.fullmatch(r'dc-[a-f0-9]{32}', identities[key]))


def validated_request(value, root):
    manifest = json.loads((root / '.sba/manifest.json').read_text(encoding='utf8'))
    fields = ['schemaVersion', 'taskId', 'action', 'repository', 'sourceSha', 'applicationId', 'applicationVersion', 'environment', 'configuration', 'previous']
    if value.get('action') in ('preview', 'destroy-preview', 'repair'):
        fields.append('context')
    if 'pipeline' in manifest and value.get('action') in ('deploy', 'update'):
        fields.append('executionPlan')
    exact(value, fields)
    if 'executionPlan' in value:
        validate_plan(value['executionPlan'], manifest)
    require(value['schemaVersion'] == 3 and value['action'] in manifest['actions'])
    require(value['repository'] == 'aiaimimi0920/EasyEmail' and value['applicationId'] == manifest['id'] and value['applicationVersion'] == manifest['version'])
    require(re.fullmatch(r'dc-[a-f0-9]{32}', value['taskId']) and re.fullmatch(r'[a-f0-9]{40}', value['sourceSha']))
    name(value['environment'])
    current = version(value['applicationVersion'])
    if value['action'] == 'deploy':
        require(value['previous'] is None)
    else:
        exact(value['previous'], ['sourceSha', 'applicationVersion'])
        require(re.fullmatch(r'[a-f0-9]{40}', value['previous']['sourceSha']))
        previous = version(value['previous']['applicationVersion'])
        if value['action'] in ('update', 'preview', 'repair'):
            require(current > previous and value['sourceSha'] != value['previous']['sourceSha'])
        else:
            require(current == previous and value['sourceSha'] == value['previous']['sourceSha'])
    configuration(value['configuration'], preview=value['action'] in ('preview', 'destroy-preview') or any(field in value.get('context', {}) for field in ('preview', 'cleanup')))
    if value['action'] in ('preview', 'destroy-preview'):
        validate_context(value)
    if value['action'] == 'repair':
        validate_repair(value, manifest)
    def git(*args):
        return subprocess.check_output(['git', '-c', 'core.fsmonitor=false', *args], cwd=root, text=True, encoding='utf8',
                                       stderr=subprocess.DEVNULL, env=local_git_environment(), timeout=30).strip()
    require(git('rev-parse', 'HEAD') == value['sourceSha'], 'EASYEMAIL_SOURCE_MISMATCH')
    require(git('remote', 'get-url', 'origin') == 'https://github.com/aiaimimi0920/EasyEmail.git', 'EASYEMAIL_SOURCE_MISMATCH')
    require(not git('status', '--porcelain=v1', '--untracked-files=all', '--ignored'), 'EASYEMAIL_SOURCE_DIRTY')
    require(not any(line[:1] in ('S', 's') or line[:1].islower() for line in git('ls-files', '-v').splitlines()), 'EASYEMAIL_SOURCE_DIRTY')
    return copy.deepcopy(value)
