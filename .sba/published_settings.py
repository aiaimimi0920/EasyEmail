"""Independently read back deployed bindings, schedules, exposure and declared HTTP domains."""
import json

from boundary import digest, require, version
from configuration import (GMAIL_APP_SMTP, GMAIL_IMAP, GMAIL_OAUTH, GMAIL_SMTP,
                           MAIN_EXTRA_MAIL_DOMAINS, MAIN_EXTRA_PROVIDERS, MAIN_EXTRA_PROVIDER_ORIGINS,
                           gmail_receive_policy, isolated, unrestricted_self_send)
from production_domains import listed_domains


def verify_bindings(config, role, actual, expected, workers):
    require(isinstance(actual, dict) and actual.get('compatibility_date') == expected['compatibility_date']
                and sorted(actual.get('compatibility_flags', [])) == sorted(expected['compatibility_flags'])
                and actual.get('tail_consumers', []) == [], 'EASYEMAIL_PUBLISHED_SETTINGS_MISMATCH')
    rows = actual.get('bindings')
    require(isinstance(rows, list) and all(isinstance(row, dict) and isinstance(row.get('name'), str) for row in rows),
                'EASYEMAIL_PUBLISHED_SETTINGS_MISMATCH')
    bindings = {row['name']: row for row in rows}
    names = set(expected['vars']) | set(workers[role]) | {'DB'}
    sends = expected.get('send_email', [])
    names |= {row['name'] for row in sends}
    if role == 'platform': names |= {'INBOX', 'OUTBOX', 'ASSETS'}
    require(len(bindings) == len(rows) and set(bindings) == names, 'EASYEMAIL_PUBLISHED_SETTINGS_MISMATCH')
    for name, value in expected['vars'].items():
        row = bindings[name]
        kind, key = ('plain_text', 'text') if isinstance(value, str) else ('json', 'json')
        require(row.get('type') == kind and key in row and digest(row[key]) == digest(value), 'EASYEMAIL_PUBLISHED_SETTINGS_MISMATCH')
    for name in workers[role]:
        require(bindings[name].get('type') == 'secret_text', 'EASYEMAIL_PUBLISHED_SETTINGS_MISMATCH')
    for send in sends:
        row = bindings[send['name']]
        if 'allowed_destination_addresses' in send:
            require(row.get('type') == 'send_email' and set(row) == {'name', 'type', 'allowed_destination_addresses'}
                        and isinstance(row.get('allowed_destination_addresses'), list)
                        and sorted(row['allowed_destination_addresses']) == sorted(send['allowed_destination_addresses']),
                        'EASYEMAIL_PUBLISHED_SETTINGS_MISMATCH')
        else:
            require(row == {'name': send['name'], 'type': 'send_email'}, 'EASYEMAIL_PUBLISHED_SETTINGS_MISMATCH')
    database = config[role]['database']['id']; row = bindings['DB']
    require(row.get('type') == 'd1' and row.get('id') == database and row.get('database_id', database) == database,
                'EASYEMAIL_PUBLISHED_SETTINGS_MISMATCH')
    if role == 'platform':
        require(bindings['ASSETS'].get('type') == 'assets', 'EASYEMAIL_PUBLISHED_SETTINGS_MISMATCH')
        for name, field in [('INBOX', 'inboxBucket'), ('OUTBOX', 'outboxBucket')]:
            row = bindings[name]
            require(row.get('type') == 'r2_bucket' and row.get('bucket_name') == config['platform'][field]
                        and row.get('jurisdiction', 'default') in ('default', ''), 'EASYEMAIL_PUBLISHED_SETTINGS_MISMATCH')


def verify_settings(config, api, release, workers, domains=None, *, previous=None):
    pre_1050 = (
        {'applicationVersion': '1.0.49', 'sourceSha': '9ef09c798eac485bddfb91a70a1f0036af39f45b'},
        {'applicationVersion': '1.0.45', 'sourceSha': 'c55deda20341a214778d63ea553ef85bd1ca8f53'},
        {'applicationVersion': '1.0.26', 'sourceSha': '6c37d4d34be1a442970768bdb323dc9c57bac946'},
        {'applicationVersion': '1.0.25', 'sourceSha': '1ac706437434e9b298a6de1a07b8737e473877dd'},
    )
    pre_1052 = (
        {'applicationVersion': '1.0.51', 'sourceSha': 'c58058ab24202f3e2b3b18b89287dbb44991089f'},
        {'applicationVersion': '1.0.50', 'sourceSha': '383ad3fccdb96374c5c619e3da1952ce2ac3d3cb'},
        *pre_1050,
    )
    is_pre_1064 = isinstance(previous, dict) and isinstance(previous.get('applicationVersion'), str) and version(previous['applicationVersion']) < (1, 0, 64)
    for role in ('email', 'platform'):
        expected = json.loads((release / 'publish' / role / 'wrangler.json').read_text(encoding='utf8'))
        if role == 'email' and gmail_receive_policy(config):
            if unrestricted_self_send(config):
                require(expected.get('send_email') == [{'name': 'SEND_MAIL'}], 'EASYEMAIL_PUBLISHED_SETTINGS_MISMATCH')
                if is_pre_1064:
                    expected['send_email'] = [{'name': 'SEND_MAIL', 'allowed_destination_addresses': list(config['settings']['sendRecipients'])}]
            for key in ('DOMAINS', 'DEFAULT_DOMAINS', 'SEND_MAIL_DOMAINS'):
                if key not in expected['vars']:
                    require(key == 'SEND_MAIL_DOMAINS', 'EASYEMAIL_PUBLISHED_SETTINGS_MISMATCH')
                    continue
                values = expected['vars'][key]
                require(isinstance(values, list) and config['mailDomain'] in values
                        and all(item in values for item in MAIN_EXTRA_MAIL_DOMAINS),
                        'EASYEMAIL_PUBLISHED_SETTINGS_MISMATCH')
                if previous in pre_1052:
                    expected['vars'][key] = [config['mailDomain']]
        if role == 'platform' and gmail_receive_policy(config):
            # Validate sealed allowlists, builtin catalog flag and main provider defaults before projecting exact previous releases for preflight.
            target = expected['vars'].get('IMAP_ENDPOINTS')
            sending = expected['vars'].get('SMTP_ENDPOINTS')
            providers_raw = expected['vars'].get('PROVIDER_CONFIG')
            origins_raw = expected['vars'].get('PROVIDER_ENDPOINT_ORIGINS')
            providers = json.loads(providers_raw) if isinstance(providers_raw, str) else None
            origins = json.loads(origins_raw) if isinstance(origins_raw, str) else None
            self_row = next((row for row in providers if isinstance(row, dict) and row.get('id') == 'self'), None) if isinstance(providers, list) else None
            require(isinstance(target, str) and json.loads(target) == [GMAIL_OAUTH, GMAIL_IMAP]
                    and isinstance(sending, str) and json.loads(sending) == [GMAIL_SMTP, GMAIL_APP_SMTP]
                    and expected['vars'].get('ENABLE_BUILTIN_MAIL_ENDPOINTS') == 'true'
                    and isinstance(providers, list) and all(row in providers for row in MAIN_EXTRA_PROVIDERS)
                    and isinstance(self_row, dict) and isinstance(self_row.get('domains'), list)
                    and config['mailDomain'] in self_row['domains']
                    and all(item in self_row['domains'] for item in MAIN_EXTRA_MAIL_DOMAINS)
                    and (not unrestricted_self_send(config) or (self_row.get('sendTransport') == 'binding' and self_row.get('sendRecipients') == ['*']))
                    and isinstance(origins, list) and all(item in origins for item in MAIN_EXTRA_PROVIDER_ORIGINS),
                    'EASYEMAIL_PUBLISHED_SETTINGS_MISMATCH')
            if is_pre_1064 and unrestricted_self_send(config):
                providers = [{**row, 'sendRecipients': list(config['settings']['sendRecipients'])}
                             if isinstance(row, dict) and row.get('id') == 'self' else row
                             for row in providers]
                expected['vars']['PROVIDER_CONFIG'] = json.dumps(providers, separators=(',', ':'))
            if previous in pre_1052:
                providers = [{**row, 'domains': [config['mailDomain']]} if isinstance(row, dict) and row.get('id') == 'self' else row
                             for row in providers]
                expected['vars']['PROVIDER_CONFIG'] = json.dumps(providers, separators=(',', ':'))
            if previous in pre_1050:
                base_ids = {row.get('id') for row in config['settings']['providers'] if isinstance(row, dict)}
                extra_ids = {row['id'] for row in MAIN_EXTRA_PROVIDERS if row['id'] not in base_ids}
                expected['vars']['PROVIDER_CONFIG'] = json.dumps(
                    [row for row in providers if row.get('id') not in extra_ids], separators=(',', ':'))
                base_origins = set(config['settings']['providerOrigins'])
                extra_origins = {item for item in MAIN_EXTRA_PROVIDER_ORIGINS if item not in base_origins}
                expected['vars']['PROVIDER_ENDPOINT_ORIGINS'] = json.dumps(
                    [item for item in origins if item not in extra_origins], separators=(',', ':'))
            if previous == {'applicationVersion': '1.0.45', 'sourceSha': 'c55deda20341a214778d63ea553ef85bd1ca8f53'}:
                expected['vars'].pop('ENABLE_BUILTIN_MAIL_ENDPOINTS', None)
            if previous == {'applicationVersion': '1.0.26', 'sourceSha': '6c37d4d34be1a442970768bdb323dc9c57bac946'}:
                expected['vars'].pop('ENABLE_BUILTIN_MAIL_ENDPOINTS', None)
                expected['vars']['SMTP_ENDPOINTS'] = json.dumps([GMAIL_SMTP], separators=(',', ':'))
            if previous == {'applicationVersion': '1.0.25', 'sourceSha': '1ac706437434e9b298a6de1a07b8737e473877dd'}:
                expected['vars'].pop('ENABLE_BUILTIN_MAIL_ENDPOINTS', None)
                expected['vars']['IMAP_ENDPOINTS'] = json.dumps([GMAIL_IMAP], separators=(',', ':'))
                expected['vars']['SMTP_ENDPOINTS'] = '[]'
        path = '/workers/scripts/' + config[role]['name']
        verify_bindings(config, role, api.get(path + '/settings'), expected, workers)
        schedules = api.get(path + '/schedules')
        require(isinstance(schedules, dict) and isinstance(schedules.get('schedules'), list)
                and all(isinstance(row, dict) and isinstance(row.get('cron'), str) for row in schedules['schedules'])
                and sorted(row['cron'] for row in schedules['schedules']) == sorted(expected['triggers']['crons']),
                'EASYEMAIL_SCHEDULE_READBACK_FAILED')
        exposure = api.get(path + '/subdomain')
        require(isinstance(exposure, dict) and exposure.get('enabled') is expected['workers_dev']
                and exposure.get('previews_enabled') is False, 'EASYEMAIL_EXPOSURE_READBACK_FAILED')
        actual_domains = listed_domains(api, {'service': config[role]['name']})
        if isolated(config):
            require(actual_domains == [], 'EASYEMAIL_ISOLATION_READBACK_FAILED')
        else:
            require(isinstance(domains, dict) and role in domains and isinstance(actual_domains, list) and len(actual_domains) == 1,
                    'EASYEMAIL_DOMAIN_READBACK_FAILED')
            row, selected = actual_domains[0], domains[role]
            require(isinstance(row, dict) and row.get('hostname') == selected['hostname'] and row.get('zone_id') == selected['zoneId']
                    and row.get('zone_name') == selected['zoneName'] and row.get('service') == config[role]['name']
                    and row.get('environment') == 'production' and row.get('enabled') is True and row.get('previews_enabled') is False,
                    'EASYEMAIL_DOMAIN_READBACK_FAILED')
