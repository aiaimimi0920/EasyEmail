"""A single acknowledged catch-all binding, without enabling or modifying shared DNS/MX."""
import re

from boundary import digest, matches, require
from configuration import extra_mail_domains
from production_domains import zone_identity

MIGRATABLE_WORKERS = frozenset({'cloudflare_temp_email'})


def rule(value):
    require(isinstance(value, dict) and matches(r'[a-f0-9]{32}', value.get('id'))
            and value.get('source') == 'api' and type(value.get('enabled')) is bool
            and isinstance(value.get('name'), str) and len(value['name']) <= 256
            and not re.search(r'[\x00-\x1f\x7f]', value['name'])
            and value.get('matchers') == [{'type': 'all'}], 'EASYEMAIL_EMAIL_RULE_UNSUPPORTED')
    actions = value.get('actions')
    require(isinstance(actions, list) and len(actions) == 1 and isinstance(actions[0], dict), 'EASYEMAIL_EMAIL_RULE_UNSUPPORTED')
    action = actions[0]; kind = action.get('type')
    require(kind in ('drop', 'forward', 'worker') and set(action) <= {'type', 'value'}, 'EASYEMAIL_EMAIL_RULE_UNSUPPORTED')
    if kind == 'drop':
        require(action.get('value', []) == [], 'EASYEMAIL_EMAIL_RULE_UNSUPPORTED'); action = {'type': 'drop'}
    else:
        require(isinstance(action.get('value'), list) and len(action['value']) == 1 and isinstance(action['value'][0], str)
                and 1 <= len(action['value'][0]) <= 256, 'EASYEMAIL_EMAIL_RULE_UNSUPPORTED')
        action = {'type': kind, 'value': list(action['value'])}
    return {**{key: value[key] for key in ('id', 'source', 'name', 'enabled')}, 'matchers': [{'type': 'all'}], 'actions': [action]}


def read_routing(config, api):
    target = config['routing']; zone_id = target['zoneId']
    zone = api.get('', zone=zone_id)
    require(isinstance(zone, dict) and zone.get('id') == zone_id and zone.get('name') == target['domain']
            and zone.get('status') == 'active' and isinstance(zone.get('account'), dict)
            and zone['account'].get('id') == config['accountId'], 'EASYEMAIL_EMAIL_ZONE_MISMATCH')
    settings = api.get('/email/routing', zone=zone_id)
    require(isinstance(settings, dict) and matches(r'[a-f0-9]{32}', settings.get('id')) and settings.get('name') == target['domain']
            and settings.get('enabled') is True and settings.get('status') == 'ready', 'EASYEMAIL_EMAIL_ROUTING_NOT_READY')
    return rule(api.get('/email/routing/rules/catch_all', zone=zone_id))


def prepare_routing(config, api):
    if config['routing'] is None:
        return None
    current = read_routing(config, api)
    require(current['enabled'] is False and current['actions'] == [{'type': 'drop'}], 'EASYEMAIL_EMAIL_ROUTE_ALREADY_USED')
    return current


def bind_routing(config, api, before):
    if before is None:
        require(config['routing'] is None, 'EASYEMAIL_EMAIL_ROUTE_CHANGED')
        return
    current = prepare_routing(config, api)
    require(digest(current) == digest(before), 'EASYEMAIL_EMAIL_ROUTE_CHANGED')
    desired = {**{key: before[key] for key in ('name', 'source', 'matchers')}, 'enabled': True,
               'actions': [{'type': 'worker', 'value': [config['email']['name']]}]}
    result = api.request('PUT', '/email/routing/rules/catch_all', desired, write='email-routing-bound', zone=config['routing']['zoneId'])
    expected = {'id': before['id'], **desired}
    require(rule(result['result']) == expected, 'EASYEMAIL_EMAIL_BINDING_UNCONFIRMED')
    require(read_routing(config, api) == expected, 'EASYEMAIL_EMAIL_BINDING_UNCONFIRMED')


def extra_rule(value):
    require(isinstance(value, dict) and matches(r'[a-f0-9]{32}', value.get('id'))
            and type(value.get('enabled')) is bool and value.get('matchers') == [{'type': 'all'}],
            'EASYEMAIL_EXTRA_MAIL_ROUTE_UNSUPPORTED')
    name = value.get('name')
    if name is not None:
        require(isinstance(name, str) and len(name) <= 256 and not re.search(r'[\x00-\x1f\x7f]', name),
                'EASYEMAIL_EXTRA_MAIL_ROUTE_UNSUPPORTED')
    source = value.get('source')
    if source is not None:
        require(isinstance(source, str) and len(source) <= 64 and not re.search(r'[\x00-\x1f\x7f]', source),
                'EASYEMAIL_EXTRA_MAIL_ROUTE_UNSUPPORTED')
    actions = value.get('actions')
    require(isinstance(actions, list) and len(actions) == 1 and isinstance(actions[0], dict),
            'EASYEMAIL_EXTRA_MAIL_ROUTE_UNSUPPORTED')
    action = actions[0]; kind = action.get('type')
    require(kind in ('drop', 'forward', 'worker') and set(action) <= {'type', 'value'},
            'EASYEMAIL_EXTRA_MAIL_ROUTE_UNSUPPORTED')
    if kind == 'drop':
        require(action.get('value', []) == [], 'EASYEMAIL_EXTRA_MAIL_ROUTE_UNSUPPORTED'); action = {'type': 'drop'}
    else:
        require(isinstance(action.get('value'), list) and len(action['value']) == 1 and isinstance(action['value'][0], str)
                and 1 <= len(action['value'][0]) <= 256, 'EASYEMAIL_EXTRA_MAIL_ROUTE_UNSUPPORTED')
        action = {'type': kind, 'value': list(action['value'])}
    parsed = {'id': value['id'], 'enabled': value['enabled'], 'matchers': [{'type': 'all'}], 'actions': [action]}
    if name is not None: parsed['name'] = name
    if source is not None: parsed['source'] = source
    return parsed


def prepare_extra_routing(config, api):
    domains = extra_mail_domains(config)
    if not domains or config.get('routing') is None:
        return []
    zones = {row['zoneName']: row['zoneId'] for row in (zone_identity(item, config['accountId']) for item in api.account_zones())}
    worker = config['email']['name']; entries = []
    for domain in domains:
        zone_id = zones.get(domain)
        require(zone_id is not None, 'EASYEMAIL_EXTRA_MAIL_ZONE_NOT_FOUND')
        settings = api.get('/email/routing', zone=zone_id)
        require(isinstance(settings, dict) and matches(r'[a-f0-9]{32}', settings.get('id')) and settings.get('name') == domain
                and settings.get('enabled') is True and settings.get('status') == 'ready', 'EASYEMAIL_EXTRA_MAIL_ROUTING_NOT_READY')
        current = extra_rule(api.get('/email/routing/rules/catch_all', zone=zone_id))
        action = current['actions'][0]
        already_bound = current['enabled'] is True and action == {'type': 'worker', 'value': [worker]}
        migratable = action == {'type': 'drop'} or (action['type'] == 'worker' and action['value'][0] in MIGRATABLE_WORKERS)
        require(already_bound or migratable, 'EASYEMAIL_EXTRA_MAIL_ROUTE_UNSUPPORTED')
        entries.append({'domain': domain, 'zoneId': zone_id, 'rule': current, 'bound': already_bound})
    return entries


def bind_extra_routing(config, api, prepared):
    if not prepared:
        return
    worker = config['email']['name']
    for entry in prepared:
        zone_id = entry['zoneId']
        current = extra_rule(api.get('/email/routing/rules/catch_all', zone=zone_id))
        if entry['bound']:
            require(current['enabled'] is True and current['actions'] == [{'type': 'worker', 'value': [worker]}],
                    'EASYEMAIL_EXTRA_MAIL_ROUTE_CHANGED')
            continue
        require(digest(current) == digest(entry['rule']), 'EASYEMAIL_EXTRA_MAIL_ROUTE_CHANGED')
        desired = {'matchers': [{'type': 'all'}], 'enabled': True, 'actions': [{'type': 'worker', 'value': [worker]}]}
        if 'name' in current: desired['name'] = current['name']
        if 'source' in current: desired['source'] = current['source']
        result = api.request('PUT', '/email/routing/rules/catch_all', desired,
                             write='extra-email-routing-' + zone_id[:12], zone=zone_id)
        updated = extra_rule(result['result'])
        require(updated['enabled'] is True and updated['actions'] == [{'type': 'worker', 'value': [worker]}],
                'EASYEMAIL_EXTRA_MAIL_BINDING_UNCONFIRMED')
        after = extra_rule(api.get('/email/routing/rules/catch_all', zone=zone_id))
        require(after['enabled'] is True and after['actions'] == [{'type': 'worker', 'value': [worker]}],
                'EASYEMAIL_EXTRA_MAIL_BINDING_UNCONFIRMED')
