UPDATE vehicle_defects
SET blocked = 0,
    version = version + 1,
    history = json_insert(history, '$[#]', json_object(
      'at', CAST(strftime('%s', 'now') AS INTEGER) * 1000,
      'status', 'Behoben',
      'blocked', json('false'),
      'note', 'Sperre für den bereits behobenen Mangel automatisch aufgehoben.'
    ))
WHERE status = 'Behoben' AND blocked = 1;
