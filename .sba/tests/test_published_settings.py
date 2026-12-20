import copy
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from boundary import DeploymentError, digest
from configuration import (MAIN_EXTRA_MAIL_DOMAINS, MAIN_EXTRA_PROVIDERS, MAIN_EXTRA_PROVIDER_ORIGINS,
                           descriptor, extra_mail_domains, release_providers)
from email_routing import bind_extra_routing, prepare_extra_routing
from published_settings import verify_settings
from fixtures import configuration
from test_production_targets import production_configuration


SCRATCH = Path(os.environ.get('EASYEMAIL_TEST_ROOT', tempfile.gettempdir()))


class SettingsApi:
    def __init__(self): self.rows = {}; self.domain_info = {}
    def get(self, path): return copy.deepcopy(self.rows[path])

    def request(self, method, path):
        assert method == 'GET' and path.startswith('/workers/domains?')
        rows = self.get(path)
        info = self.domain_info.get(path, {'page': 1, 'count': len(rows), 'total_count': len(rows), 'per_page': len(rows)})
        return {'result': rows, 'result_info': copy.deepcopy(info)}


class PublishedSettingsTests(unittest.TestCase):
    def fixture(self, production=False):
        config = production_configuration() if production else configuration()
        root = Path(tempfile.mkdtemp(prefix='sba-settings-', dir=SCRATCH)); api = SettingsApi(); domains = {}
        workers = {'email': {'JWT_SECRET': 'synthetic'}, 'platform': {'MAILBOX_KEYRING': 'synthetic'}}
        for role in ('email', 'platform'):
            directory = root / 'publish' / role; directory.mkdir(parents=True)
            expected = {'vars': {'ORIGIN': config[role]['origin'], 'DISABLED': False, 'DOMAINS': [config['mailDomain']],
                                 'DEFAULT_DOMAINS': [config['mailDomain']],
                                 **({'SEND_MAIL_DOMAINS': [config['mailDomain']]} if production and role == 'email' else {})},
                        'compatibility_date': '2026-10-23', 'compatibility_flags': ['nodejs_compat'],
                        'workers_dev': not production, 'triggers': {'crons': ['0 0 * * *'] if production else []}}
            if production and role == 'email':
                expected['send_email'] = [{'name': 'SEND_MAIL', 'allowed_destination_addresses': ['synthetic@example.com']}]
            (directory / 'wrangler.json').write_text(json.dumps(expected), encoding='utf8')
            rows = [{'name': name, 'type': 'plain_text' if isinstance(value, str) else 'json',
                     'text' if isinstance(value, str) else 'json': value} for name, value in expected['vars'].items()]
            rows += [{'name': name, 'type': 'secret_text'} for name in workers[role]]
            rows += [{'type': 'send_email', **row} for row in expected.get('send_email', [])]
            rows += [{'name': 'DB', 'type': 'd1', 'id': config[role]['database']['id'], 'database_id': config[role]['database']['id']}]
            if role == 'platform':
                rows += [{'name': name, 'type': 'r2_bucket', 'bucket_name': config['platform'][field]}
                         for name, field in [('INBOX', 'inboxBucket'), ('OUTBOX', 'outboxBucket')]]
                rows += [{'name': 'ASSETS', 'type': 'assets'}]
            path = '/workers/scripts/' + config[role]['name']
            api.rows[path + '/settings'] = {**expected, 'bindings': rows, 'tail_consumers': []}
            api.rows[path + '/schedules'] = {'schedules': [{'cron': cron} for cron in expected['triggers']['crons']]}
            api.rows[path + '/subdomain'] = {'enabled': not production, 'previews_enabled': False}
            domains[role] = {'hostname': config[role]['origin'][8:], 'zoneId': 'b' * 32, 'zoneName': 'example.com'}
            api.rows['/workers/domains?service=' + config[role]['name']] = ([{
                'hostname': domains[role]['hostname'], 'zone_id': 'b' * 32, 'zone_name': 'example.com',
                'service': config[role]['name'], 'environment': 'production', 'enabled': True, 'previews_enabled': False,
            }] if production else [])
        return config, root, api, workers, domains

    def test_exact_bindings_and_disabled_side_effects_read_back(self):
        verify_settings(*self.arguments(self.fixture()))

    def arguments(self, fixture):
        config, root, api, workers, domains = fixture
        return config, api, root, workers, domains

    def test_wrong_binding_duplicate_variable_or_numeric_boolean_is_rejected(self):
        for change in ('database', 'duplicate', 'boolean', 'extra-binding'):
            fixture = self.fixture(); config, root, api, workers, domains = fixture
            rows = api.rows['/workers/scripts/' + config['email']['name'] + '/settings']['bindings']
            if change == 'database': next(row for row in rows if row['name'] == 'DB')['id'] = 'foreign'
            if change == 'duplicate': rows.append(copy.deepcopy(rows[0]))
            if change == 'boolean': next(row for row in rows if row['name'] == 'DISABLED')['json'] = 0
            if change == 'extra-binding': rows.append({'name': 'SEND_MAIL', 'type': 'send_email'})
            with self.subTest(change=change), self.assertRaises(DeploymentError):
                verify_settings(*self.arguments(fixture))

    def test_cron_preview_or_custom_domain_prevents_isolation_success(self):
        for change in ('cron', 'preview', 'domain'):
            fixture = self.fixture(); config, root, api, workers, domains = fixture
            path = '/workers/scripts/' + config['email']['name']
            if change == 'cron': api.rows[path + '/schedules']['schedules'] = [{'cron': '* * * * *'}]
            if change == 'preview': api.rows[path + '/subdomain']['previews_enabled'] = True
            if change == 'domain': api.rows['/workers/domains?service=' + config['email']['name']] = [{'hostname': 'mail.example.com'}]
            with self.subTest(change=change), self.assertRaises(DeploymentError):
                verify_settings(*self.arguments(fixture))

    def test_formal_declared_domains_crons_and_restricted_send_binding_read_back(self):
        verify_settings(*self.arguments(self.fixture(production=True)))

    def test_receive_policy_only_for_pinned_production_instance(self):
        config = production_configuration()
        self.assertEqual(descriptor(config)['platform']['imapEndpoints'], [])
        self.assertEqual(descriptor(configuration())['platform']['imapEndpoints'], [])
        with patch('configuration.GMAIL_INSTANCE_DIGEST', digest(config)):
            platform = descriptor(config)['platform']
            self.assertEqual(platform['imapEndpoints'], [
                dict(id='gmail-oauth', label='Gmail OAuth', hostname='imap.gmail.com', port=993, security='tls', authentication='google-oauth2'),
                dict(id='gmail', label='Gmail', hostname='imap.gmail.com', port=993, security='tls', authentication='password')])
            self.assertEqual(platform['smtpEndpoints'], [
                dict(id='gmail-oauth', label='Gmail OAuth', hostname='smtp.gmail.com', port=465, security='tls',
                     authentication='google-oauth2', recipients=['*']),
                dict(id='gmail', label='Gmail', hostname='smtp.gmail.com', port=465, security='tls',
                     authentication='password', recipients=['*'])])
            self.assertIs(platform['enableBuiltinMailEndpoints'], True)
            self.assertEqual(platform['providerEndpointOrigins'], MAIN_EXTRA_PROVIDER_ORIGINS)
            self.assertEqual(release_providers(config), MAIN_EXTRA_PROVIDERS)
            self.assertEqual(descriptor(config)['email']['domains'], [config['mailDomain'], *MAIN_EXTRA_MAIL_DOMAINS])
            self.assertEqual(extra_mail_domains(config), MAIN_EXTRA_MAIL_DOMAINS)
            self.assertEqual(config['settings']['smtpEndpoints'], [])
            self.assertEqual(config['settings']['imapEndpoints'], [])
            config['platform']['name'] = 'another-platform'
            self.assertEqual(descriptor(config)['platform']['imapEndpoints'], [])
            self.assertEqual(descriptor(config)['platform']['providerEndpointOrigins'], [])
            self.assertEqual(descriptor(config)['email']['domains'], [config['mailDomain']])
            self.assertEqual(extra_mail_domains(config), [])
            self.assertEqual(release_providers(config), [])
            self.assertNotIn('enableBuiltinMailEndpoints', descriptor(config)['platform'])
            config['settings']['imapEndpoints'] = [{'id': 'existing'}]
            self.assertEqual(descriptor(config)['platform']['imapEndpoints'], [{'id': 'existing'}])
        with patch('configuration.GMAIL_INSTANCE_DIGEST', digest(configuration())):
            self.assertEqual(descriptor(configuration())['platform']['imapEndpoints'], [])
            self.assertEqual(release_providers(configuration()), [])
            self.assertEqual(extra_mail_domains(configuration()), [])

    def test_gmail_rollout_checks_old_and_new_bindings_independently(self):
        fixture = self.fixture(production=True)
        config, root, api, workers, domains = fixture
        args = self.arguments(fixture)
        previous = {'applicationVersion': '1.0.25', 'sourceSha': '1ac706437434e9b298a6de1a07b8737e473877dd'}
        release_1045 = {'applicationVersion': '1.0.45', 'sourceSha': 'c55deda20341a214778d63ea553ef85bd1ca8f53'}
        release_1049 = {'applicationVersion': '1.0.49', 'sourceSha': '9ef09c798eac485bddfb91a70a1f0036af39f45b'}
        release_1051 = {'applicationVersion': '1.0.51', 'sourceSha': 'c58058ab24202f3e2b3b18b89287dbb44991089f'}
        path = root / 'publish/platform/wrangler.json'
        email_path = root / 'publish/email/wrangler.json'
        expected = json.loads(path.read_text(encoding='utf8'))
        email_expected = json.loads(email_path.read_text(encoding='utf8'))
        rows = api.rows['/workers/scripts/' + config['platform']['name'] + '/settings']['bindings']
        email_rows = api.rows['/workers/scripts/' + config['email']['name'] + '/settings']['bindings']
        all_domains = [config['mailDomain'], *MAIN_EXTRA_MAIL_DOMAINS]
        old = '[{"id":"gmail","label":"Gmail","hostname":"imap.gmail.com","port":993,"security":"tls","authentication":"password"}]'
        old_self = dict(id='self', type='cloudflare', baseUrl=config['email']['origin'], domains=[config['mailDomain']], enabled=True)
        new_self = dict(id='self', type='cloudflare', baseUrl=config['email']['origin'], domains=all_domains, enabled=True)
        old_providers = json.dumps([old_self], separators=(',', ':'))
        v1050_providers = json.dumps([old_self, *MAIN_EXTRA_PROVIDERS], separators=(',', ':'))
        new_providers = json.dumps([new_self, *MAIN_EXTRA_PROVIDERS], separators=(',', ':'))
        old_origins = json.dumps([config['email']['origin']], separators=(',', ':'))
        new_origins = json.dumps([config['email']['origin'], *MAIN_EXTRA_PROVIDER_ORIGINS], separators=(',', ':'))
        binding = dict(name='IMAP_ENDPOINTS', type='plain_text', text=old)
        smtp = dict(name='SMTP_ENDPOINTS', type='plain_text', text='[]')
        providers_binding = dict(name='PROVIDER_CONFIG', type='plain_text', text=old_providers)
        origins_binding = dict(name='PROVIDER_ENDPOINT_ORIGINS', type='plain_text', text=old_origins)
        rows.extend([binding, smtp, providers_binding, origins_binding])
        with patch('configuration.GMAIL_INSTANCE_DIGEST', digest(config)):
            for key in ('DOMAINS', 'DEFAULT_DOMAINS', 'SEND_MAIL_DOMAINS'):
                email_expected['vars'][key] = list(all_domains)
            email_path.write_text(json.dumps(email_expected), encoding='utf8')
            target = json.dumps(descriptor(config)['platform']['imapEndpoints'], separators=(',', ':'))
            expected['vars']['IMAP_ENDPOINTS'] = target
            sending = json.dumps(descriptor(config)['platform']['smtpEndpoints'], separators=(',', ':'))
            expected['vars']['SMTP_ENDPOINTS'] = sending
            expected['vars']['ENABLE_BUILTIN_MAIL_ENDPOINTS'] = 'true'
            expected['vars']['PROVIDER_CONFIG'] = new_providers
            expected['vars']['PROVIDER_ENDPOINT_ORIGINS'] = new_origins
            path.write_text(json.dumps(expected), encoding='utf8')
            verify_settings(*args, previous=previous)
            for other in (None, {**previous, 'sourceSha': 'a' * 40}, {**previous, 'applicationVersion': '1.0.26'}):
                with self.assertRaises(DeploymentError):
                    verify_settings(*args, previous=other)
            binding['text'] = target
            oauth_release = {'applicationVersion': '1.0.26', 'sourceSha': '6c37d4d34be1a442970768bdb323dc9c57bac946'}
            smtp['text'] = json.dumps(json.loads(sending)[:1], separators=(',', ':'))
            verify_settings(*args, previous=oauth_release)
            with self.assertRaises(DeploymentError):
                verify_settings(*args, previous={**oauth_release, 'sourceSha': '0' * 40})
            with self.assertRaises(DeploymentError):
                verify_settings(*args)
            smtp['text'] = sending
            verify_settings(*args, previous=release_1045)
            with self.assertRaises(DeploymentError):
                verify_settings(*args, previous={**release_1045, 'sourceSha': '0' * 40})
            with self.assertRaises(DeploymentError):
                verify_settings(*args)
            rows.append(dict(name='ENABLE_BUILTIN_MAIL_ENDPOINTS', type='plain_text', text='true'))
            verify_settings(*args, previous=release_1049)
            with self.assertRaises(DeploymentError):
                verify_settings(*args, previous={**release_1049, 'sourceSha': '0' * 40})
            with self.assertRaises(DeploymentError):
                verify_settings(*args)
            providers_binding['text'] = v1050_providers
            origins_binding['text'] = new_origins
            verify_settings(*args, previous=release_1051)
            with self.assertRaises(DeploymentError):
                verify_settings(*args)
            providers_binding['text'] = new_providers
            for row in email_rows:
                if row['name'] in ('DOMAINS', 'DEFAULT_DOMAINS', 'SEND_MAIL_DOMAINS'):
                    row['json'] = list(all_domains)
            verify_settings(*args)
            for old_release in (release_1051, release_1049, release_1045, oauth_release, previous):
                with self.assertRaises(DeploymentError):
                    verify_settings(*args, previous=old_release)
            rows.pop()
            for row in email_rows:
                if row['name'] in ('DOMAINS', 'DEFAULT_DOMAINS', 'SEND_MAIL_DOMAINS'):
                    row['json'] = [config['mailDomain']]
            providers_binding['text'] = old_providers
            origins_binding['text'] = old_origins
            binding['text'] = '[{"id":"unexpected"}]'
            for old in (None, previous):
                with self.assertRaises(DeploymentError):
                    verify_settings(*args, previous=old)
            binding['text'] = old
            smtp['text'] = '[]'
            expected['vars']['SMTP_ENDPOINTS'] = '[]'
            path.write_text(json.dumps(expected), encoding='utf8')
            with self.assertRaises(DeploymentError):
                verify_settings(*args, previous=previous)
            expected['vars']['SMTP_ENDPOINTS'] = sending
            expected['vars']['IMAP_ENDPOINTS'] = '[]'
            path.write_text(json.dumps(expected), encoding='utf8')
            with self.assertRaises(DeploymentError):
                verify_settings(*args, previous=previous)

    def test_extra_mail_routing_migrates_legacy_and_drop_only_and_refuses_forward(self):
        config = production_configuration()
        class RoutingApi:
            def __init__(self, rules, ready=True):
                self.zones = [{'id': f'{i + 1:032x}', 'name': name, 'status': 'active', 'account': {'id': config['accountId']}}
                              for i, name in enumerate(MAIN_EXTRA_MAIL_DOMAINS)]
                self.rules = {z['id']: copy.deepcopy(rules[z['name']]) for z in self.zones}
                self.ready = ready; self.writes = []
            def account_zones(self): return copy.deepcopy(self.zones)
            def get(self, suffix, zone=None):
                name = next(z['name'] for z in self.zones if z['id'] == zone)
                if suffix == '/email/routing':
                    return {'id': zone, 'name': name, 'enabled': self.ready, 'status': 'ready' if self.ready else 'unconfigured'}
                assert suffix == '/email/routing/rules/catch_all'
                return copy.deepcopy(self.rules[zone])
            def request(self, method, suffix, payload=None, write=None, zone=None):
                assert method == 'PUT' and suffix == '/email/routing/rules/catch_all' and write
                self.writes.append((zone, write, copy.deepcopy(payload)))
                updated = {'id': self.rules[zone]['id'], **copy.deepcopy(payload)}
                self.rules[zone] = updated
                return {'result': copy.deepcopy(updated)}
        base_rules = {
            name: {'id': f'{i + 100:032x}', 'source': 'api', 'name': 'catch-all',
                   'enabled': i != 1, 'matchers': [{'type': 'all'}],
                   'actions': ([{'type': 'worker', 'value': [config['email']['name']]}] if i == 0
                               else [{'type': 'drop'}] if i == 1
                               else [{'type': 'worker', 'value': ['cloudflare_temp_email']}])}
            for i, name in enumerate(MAIN_EXTRA_MAIL_DOMAINS)
        }
        with patch('configuration.GMAIL_INSTANCE_DIGEST', digest(config)):
            api = RoutingApi(base_rules)
            prepared = prepare_extra_routing(config, api)
            self.assertEqual(len(prepared), len(MAIN_EXTRA_MAIL_DOMAINS))
            self.assertEqual(api.writes, [])
            bind_extra_routing(config, api, prepared)
            self.assertEqual(len(api.writes), len(MAIN_EXTRA_MAIL_DOMAINS) - 1)
            for zone in api.zones:
                self.assertEqual(api.rules[zone['id']]['enabled'], True)
                self.assertEqual(api.rules[zone['id']]['actions'], [{'type': 'worker', 'value': [config['email']['name']]}])
            for bad_action in ([{'type': 'forward', 'value': ['me@gmail.com']}],
                               [{'type': 'worker', 'value': ['other-worker']}]):
                bad = copy.deepcopy(base_rules); bad[MAIN_EXTRA_MAIL_DOMAINS[0]]['actions'] = bad_action
                with self.assertRaisesRegex(DeploymentError, 'EASYEMAIL_EXTRA_MAIL_ROUTE_UNSUPPORTED'):
                    prepare_extra_routing(config, RoutingApi(bad))
            with self.assertRaisesRegex(DeploymentError, 'EASYEMAIL_EXTRA_MAIL_ROUTING_NOT_READY'):
                prepare_extra_routing(config, RoutingApi(base_rules, ready=False))
            missing = RoutingApi(base_rules); missing.zones.pop()
            with self.assertRaisesRegex(DeploymentError, 'EASYEMAIL_EXTRA_MAIL_ZONE_NOT_FOUND'):
                prepare_extra_routing(config, missing)

    def test_formal_send_permission_cannot_expand_or_lose_declared_recipient(self):
        for change in ('recipient', 'unrestricted', 'extra-field'):
            fixture = self.fixture(production=True); config, root, api, workers, domains = fixture
            rows = api.rows['/workers/scripts/' + config['email']['name'] + '/settings']['bindings']
            binding = next(row for row in rows if row['name'] == 'SEND_MAIL')
            if change == 'recipient': binding['allowed_destination_addresses'] = ['foreign@example.com']
            if change == 'unrestricted': del binding['allowed_destination_addresses']
            if change == 'extra-field': binding['destination_address'] = 'foreign@example.com'
            with self.subTest(change=change), self.assertRaisesRegex(DeploymentError, 'EASYEMAIL_PUBLISHED_SETTINGS_MISMATCH'):
                verify_settings(*self.arguments(fixture))

    def test_pinned_main_unrestricted_self_send_checks_pre_1064_and_post_1064_bindings(self):
        fixture = self.fixture(production=True)
        config, root, api, workers, domains = fixture
        config['settings']['sendRecipients'] = ['synthetic@example.com']
        args = self.arguments(fixture)
        all_domains = [config['mailDomain'], *MAIN_EXTRA_MAIL_DOMAINS]
        email_path = root / 'publish/email/wrangler.json'
        platform_path = root / 'publish/platform/wrangler.json'
        email_expected = json.loads(email_path.read_text(encoding='utf8'))
        platform_expected = json.loads(platform_path.read_text(encoding='utf8'))
        email_rows = api.rows['/workers/scripts/' + config['email']['name'] + '/settings']['bindings']
        platform_rows = api.rows['/workers/scripts/' + config['platform']['name'] + '/settings']['bindings']
        with patch('configuration.GMAIL_INSTANCE_DIGEST', digest(config)):
            for key in ('DOMAINS', 'DEFAULT_DOMAINS', 'SEND_MAIL_DOMAINS'):
                email_expected['vars'][key] = list(all_domains)
                next(r for r in email_rows if r['name'] == key)['json'] = list(all_domains)
            email_expected['send_email'] = [{'name': 'SEND_MAIL'}]
            email_path.write_text(json.dumps(email_expected), encoding='utf8')

            target = json.dumps(descriptor(config)['platform']['imapEndpoints'], separators=(',', ':'))
            sending = json.dumps(descriptor(config)['platform']['smtpEndpoints'], separators=(',', ':'))
            old_self = dict(id='self', type='cloudflare', baseUrl=config['email']['origin'], domains=all_domains,
                            enabled=True, sendTransport='binding', sendRecipients=['synthetic@example.com'])
            new_self = {**old_self, 'sendRecipients': ['*']}
            old_providers = json.dumps([old_self, *MAIN_EXTRA_PROVIDERS], separators=(',', ':'))
            new_providers = json.dumps([new_self, *MAIN_EXTRA_PROVIDERS], separators=(',', ':'))
            new_origins = json.dumps([config['email']['origin'], *MAIN_EXTRA_PROVIDER_ORIGINS], separators=(',', ':'))
            platform_expected['vars'].update(
                IMAP_ENDPOINTS=target,
                SMTP_ENDPOINTS=sending,
                ENABLE_BUILTIN_MAIL_ENDPOINTS='true',
                PROVIDER_CONFIG=new_providers,
                PROVIDER_ENDPOINT_ORIGINS=new_origins,
            )
            platform_path.write_text(json.dumps(platform_expected), encoding='utf8')
            providers_binding = dict(name='PROVIDER_CONFIG', type='plain_text', text=old_providers)
            platform_rows.extend([
                dict(name='IMAP_ENDPOINTS', type='plain_text', text=target),
                dict(name='SMTP_ENDPOINTS', type='plain_text', text=sending),
                dict(name='ENABLE_BUILTIN_MAIL_ENDPOINTS', type='plain_text', text='true'),
                providers_binding,
                dict(name='PROVIDER_ENDPOINT_ORIGINS', type='plain_text', text=new_origins),
            ])

            # Pre-1.0.64 preflight matches restricted SEND_MAIL + explicit sendRecipients
            verify_settings(*args, previous={'applicationVersion': '1.0.63', 'sourceSha': '2de7d306a84210398776bc92aaa3165302e04e52'})
            with self.assertRaises(DeploymentError):
                verify_settings(*args)

            # Post-1.0.64 readback matches unconstrained SEND_MAIL + self.sendRecipients == ['*']
            send_binding = next(r for r in email_rows if r['name'] == 'SEND_MAIL')
            del send_binding['allowed_destination_addresses']
            providers_binding['text'] = new_providers
            verify_settings(*args)
            with self.assertRaises(DeploymentError):
                verify_settings(*args, previous={'applicationVersion': '1.0.63', 'sourceSha': '2de7d306a84210398776bc92aaa3165302e04e52'})

    def test_formal_exposure_schedule_or_domain_drift_cannot_pass_readback(self):
        for change in ('workers-dev', 'preview', 'cron', 'extra-cron', 'missing-domain', 'extra-domain',
                       'hostname', 'zone_id', 'zone_name', 'service', 'environment', 'enabled', 'previews_enabled'):
            fixture = self.fixture(production=True); config, root, api, workers, domains = fixture
            path = '/workers/scripts/' + config['email']['name']
            rows = api.rows['/workers/domains?service=' + config['email']['name']]
            if change == 'workers-dev': api.rows[path + '/subdomain']['enabled'] = True
            elif change == 'preview': api.rows[path + '/subdomain']['previews_enabled'] = True
            elif change == 'cron': api.rows[path + '/schedules']['schedules'] = []
            elif change == 'extra-cron': api.rows[path + '/schedules']['schedules'].append({'cron': '* * * * *'})
            elif change == 'missing-domain': rows.clear()
            elif change == 'extra-domain': rows.append(copy.deepcopy(rows[0]))
            else: rows[0][change] = not rows[0][change] if type(rows[0][change]) is bool else 'foreign'
            with self.subTest(change=change), self.assertRaises(DeploymentError):
                verify_settings(*self.arguments(fixture))

    def test_partial_domain_list_or_noninteger_counts_cannot_pass_exact_readback(self):
        for production in (False, True):
            for change in ('total', 'page', 'count'):
                fixture = self.fixture(production=production); config, root, api, workers, domains = fixture
                path = '/workers/domains?service=' + config['email']['name']; length = len(api.rows[path])
                info = {'page': 1, 'count': length, 'total_count': length}
                info[{'total': 'total_count', 'page': 'page', 'count': 'count'}[change]] = length + 1 if change == 'total' else True
                api.domain_info[path] = info
                with self.subTest(production=production, change=change), self.assertRaisesRegex(DeploymentError, 'EASYEMAIL_DOMAIN_LIST_INCOMPLETE'):
                    verify_settings(*self.arguments(fixture))


if __name__ == '__main__':
    unittest.main()
