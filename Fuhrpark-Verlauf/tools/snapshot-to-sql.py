#!/usr/bin/env python3
"""Erzeugt aus einer D1-Sicherung (SQLite-Datei) ein SQL-Skript, das die Daten in eine
neue Instanz mit aktuellem Schema überträgt.

  python3 -I tools/snapshot-to-sql.py SICHERUNG.sqlite AUSGABE.sql
  npx wrangler d1 execute DB --remote --file AUSGABE.sql

Sitzungen, Push-Geräte und Zähler bleiben zurück: Sie gehören zur alten Adresse.
Die in der neuen Instanz gesetzte Verwaltungsadresse (settings.adminEmail) bleibt erhalten.
Das Skript enthält personenbezogene Daten und gehört nicht ins Repository."""
import sqlite3
import sys

SKIP = {'oauth_states', 'push_devices', 'push_jobs', 'rate_limits', 'd1_migrations'}
KEEP_SETTINGS = ('adminEmail',)


def literal(value):
    if value is None:
        return 'NULL'
    if isinstance(value, (int, float)):
        return repr(value)
    if isinstance(value, bytes):
        return "X'" + value.hex() + "'"
    return "'" + str(value).replace("'", "''") + "'"


def main(source, target):
    db = sqlite3.connect('file:' + source + '?mode=ro', uri=True)
    tables = [name for (name,) in db.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name")
        if name not in SKIP]
    lines, counts = [], {}
    for table in tables:
        # Generierte Spalten (hidden 2/3) berechnet SQLite selbst.
        columns = [row[1] for row in db.execute(f'PRAGMA table_xinfo("{table}")') if row[6] == 0]
        quoted = ','.join(f'"{c}"' for c in columns)
        if table == 'settings':
            keep = ','.join(literal(name) for name in KEEP_SETTINGS)
            lines.append(f'DELETE FROM settings WHERE name NOT IN ({keep});')
            rows = db.execute(f'SELECT {quoted} FROM settings WHERE name NOT IN ({keep})').fetchall()
        else:
            lines.append(f'DELETE FROM "{table}";')
            rows = db.execute(f'SELECT {quoted} FROM "{table}" ORDER BY rowid').fetchall()
        for row in rows:
            lines.append(f'INSERT INTO "{table}" ({quoted}) VALUES ({",".join(literal(v) for v in row)});')
        counts[table] = len(rows)
    with open(target, 'w', encoding='utf-8') as out:
        out.write('\n'.join(lines) + '\n')
    for table, count in counts.items():
        print(f'{table}: {count}')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
