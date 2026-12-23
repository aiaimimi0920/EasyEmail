"""Prove INBOX cursor movement from durable normal-inbox-store.ts commitments."""
import json
import re

from d1_snapshot import PreservationMismatch


TABLE = 'normal_inbox_state'
PROGRESS = ('version', 'after_uid', 'updated_at')
STATE = ('account_id', *PROGRESS, 'source_hash', 'epoch_id', 'uid_validity',
         'claim_token', 'claim_revision', 'claim_lease_until', 'request_id')


def check(condition):
    if not condition:
        raise PreservationMismatch(TABLE, 'rows')


def text(value):
    return isinstance(value, str) and bool(value)


def states(database):
    info = database.execute('PRAGMA table_info(normal_inbox_state)').fetchall()
    check([row[1] for row in info if row[5]] == ['account_id'])
    result = {}
    for key, *values in database.execute('SELECT ' + ','.join(STATE) + ' FROM normal_inbox_state'):
        check(text(key) and key not in result)
        result[key] = values
    return result


def identity(database, account):
    rows = database.execute('''SELECT a.user_id,a.revision FROM normal_accounts a JOIN users u ON u.id=a.user_id
        WHERE a.id=? AND a.enabled=1 AND a.deleted_at IS NULL AND u.status='active' ''', (account,)).fetchmany(2)
    check(len(rows) == 1 and text(rows[0][0]) and type(rows[0][1]) is int and rows[0][1] > 0)
    return rows[0]


def check_manifest(database, account, owner, batch, epoch, validity, uid, count, size, encoded, additions):
    check(isinstance(encoded, str) and len(encoded) <= 1048576)
    try:
        manifest = json.loads(encoded)
    except (ValueError, RecursionError):
        raise PreservationMismatch(TABLE, 'rows') from None
    check(isinstance(manifest, dict))
    items, skipped = manifest.get('items'), manifest.get('skipped')
    check(isinstance(items, list) and isinstance(skipped, list) and type(count) is int and type(size) is int
          and len(items) == count and len(items) + len(skipped) <= 3)
    seen = set()
    for item in items + skipped:
        check(isinstance(item, dict) and type(item.get('uid')) is int and 0 < item['uid'] <= uid and item['uid'] not in seen)
        seen.add(item['uid'])
    for skip in skipped:
        check(skip.get('reason') in ('message_missing', 'message_too_large'))
    total = 0
    for item in items:
        check(text(item.get('id')))
        # Use the message PK, not an unindexed scan over the whole inbox for every poll.
        rows = database.execute('''SELECT account_id,batch_id,epoch_id,uid_validity,uid,raw_key,raw_bytes,raw_sha256,
            content_key,content_bytes,content_sha256 FROM normal_inbox_messages
            WHERE id=? AND server_folder_id IS NULL AND purged_at IS NULL AND purge_run_id IS NULL''', (item['id'],)).fetchmany(2)
        check(len(rows) == 1 and rows[0][:5] == (account, batch, epoch, validity, item['uid']))
        for kind, suffix, offset in [('raw', 'eml', 5), ('content', 'json', 8)]:
            key, length, sha = rows[0][offset:offset + 3]
            check(key == f"normal-inbox/v1/{owner}/{account}/{batch}/{item['uid']}.{suffix}" and key not in additions
                  and type(length) is int and 1 <= length <= 2097152 and text(sha) and re.fullmatch('[0-9a-f]{64}', sha)
                  and item.get(kind + 'Key') == key and type(item.get(kind + 'Bytes')) is int
                  and item[kind + 'Bytes'] == length and item.get(kind + 'Sha256') == sha)
            additions[key] = (length, sha)
            total += length
    check(total == size)


def prove_chain(previous, current, account, old, new, start, end, additions):
    version, uid, stamp, source, epoch, validity, *lease = old
    target, final_uid, updated = new[:3]
    check(all(type(value) is int for value in (version, uid, stamp, target, final_uid, updated))
          and all(text(value) for value in (source, epoch, validity)) and lease == new[6:] == [None] * 4
          and new[3:6] == old[3:6] and 0 <= uid <= final_uid < 4294967295 and 0 <= stamp <= updated
          and 0 < version < target <= 9007199254740990 and start <= updated <= end
          and target - version <= 10 * (updated // 60 - start // 60 + 1))
    owner, revision = identity(previous, account)
    check((owner, revision) == identity(current, account))
    # No gaps, duplicate versions, stale receipts, resets, or cross-folder substitutions.
    batches = current.execute('''SELECT id,from_version,account_revision,source_hash,epoch_id,uid_validity,
        after_uid,created_at,committed_at,request_id,item_count,storage_bytes,manifest,reset,retired_at,
        retired_run_id,released_items,released_bytes,server_request_id FROM normal_inbox_batches
        WHERE account_id=? AND server_folder_id IS NULL AND status='committed' AND from_version>=?
        ORDER BY from_version''', (account, version))
    for batch, prior, rev, src, ep, valid, cursor, created, committed, request, count, size, manifest, *flags in batches:
        check(text(batch) and all(type(value) is int for value in (prior, rev, cursor, created, committed))
              and prior == version < target and (rev, src, ep, valid) == (revision, source, epoch, validity)
              and flags == [0, None, None, 0, 0, None] and uid <= cursor <= final_uid
              and max(start, stamp) <= created <= committed <= updated and committed - created < 90)
        check(not previous.execute('SELECT 1 FROM normal_inbox_batches WHERE id=?', (batch,)).fetchone())
        # All public receive routes use requestNormalSync. Only failures write finished_at.
        check(text(request))
        rows = current.execute('''SELECT account_id,account_revision,created_at FROM normal_inbox_requests
            WHERE id=? AND finished_at IS NULL AND error_code IS NULL''', (request,)).fetchmany(2)
        check(len(rows) == 1 and rows[0][:2] == (account, revision) and type(rows[0][2]) is int
              and start <= rows[0][2] <= created)
        check_manifest(current, account, owner, batch, epoch, validity, cursor, count, size, manifest, additions)
        version, uid, stamp = version + 1, cursor, committed
    check((version, uid) == (target, final_uid) and updated - stamp <= 1)


def prove_normal_sync(previous, current, columns, start, end, additions):
    check(set(STATE) | {'cache_generation'} <= set(columns))
    old, new = states(previous), states(current)
    check(old.keys() <= new.keys())
    for account, values in old.items():
        after = new[account]
        if any(type(a) is not type(b) or a != b for a, b in zip(values, after)):
            prove_chain(previous, current, account, values, after, start, end, additions)
    return PROGRESS
