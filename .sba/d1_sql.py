"""Lossless SQLite text literals for native D1 replay and restore."""
import re


TOKEN = re.compile(r'''--|/\*|['"`\[]|\x00''')
SPACE = ' \t\r\n\f'


def text_literal(value):
    return "CAST(X'" + value.encode('utf8').hex() + "' AS TEXT)"


def quoted_end(sql, start, quote):
    cursor = start + 1
    while True:
        end = sql.find(quote, cursor)
        if end == -1: raise ValueError('NUL')
        if not sql.startswith(quote, end + 1): return end + 1
        cursor = end + 2


def is_value(sql, start, end):
    left = start - 1
    while left >= 0 and sql[left] in SPACE: left -= 1
    while end < len(sql) and sql[end] in SPACE: end += 1
    return left >= 0 and sql[left] in '(,' and end < len(sql) and sql[end] in ',)'


def executable_sql(sql):
    # sqlite3 rejects embedded NUL in SQL source, but TEXT can contain it.
    # Only rewrite whole string values, never SQL syntax, comments or identifiers.
    if '\x00' not in sql: return sql
    pieces = []; cursor = copied = 0
    while match := TOKEN.search(sql, cursor):
        token = match.group(); start = match.start()
        if token == '\x00': raise ValueError('NUL')
        if token in ('--', '/*', '['):
            closing = {'--': '\n', '/*': '*/', '[': ']'}[token]
            end = sql.find(closing, match.end())
            cursor = len(sql) if end == -1 else end + len(closing)
        else:
            cursor = quoted_end(sql, start, token)
        if sql.find('\x00', start, cursor) == -1: continue
        if token != "'" or not is_value(sql, start, cursor): raise ValueError('NUL')
        pieces.append(sql[copied:start])
        pieces.append(text_literal(sql[start + 1:cursor - 1].replace("''", "'")))
        copied = cursor
    pieces.append(sql[copied:])
    return ''.join(pieces)
