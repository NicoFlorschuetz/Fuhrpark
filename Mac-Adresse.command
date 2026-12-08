#!/bin/zsh
# Optional local name. Keep the server bound to the loopback interface.
cd "${0:A:h}" || exit 1
hosts_file=/etc/hosts
if ! /usr/bin/awk '{sub(/#.*/, ""); for(i=2;i<=NF;i++) if(tolower($i)=="fuhrpark.test" && $1!="127.0.0.1") exit 1}' "$hosts_file"; then
  print 'fuhrpark.test ist bereits einer anderen Adresse zugeordnet. Bitte /etc/hosts prüfen.'
  read "reply?Zum Schließen Enter drücken."
  exit 1
fi
if ! /usr/bin/awk '{sub(/#.*/, ""); if($1=="127.0.0.1") for(i=2;i<=NF;i++) if(tolower($i)=="fuhrpark.test") found=1} END {exit !found}' "$hosts_file"; then
  print 'Lokale Adresse für diesen Mac einrichten: http://fuhrpark.test:8765'
  print 'Dazu wird einmalig „127.0.0.1 fuhrpark.test“ in /etc/hosts ergänzt.'
  read "choice?Eintrag hinzufügen und Server starten? [j/N] "
  [[ "$choice" == [jJyY] ]] || exit 0
  if ! /usr/bin/printf '\n127.0.0.1 fuhrpark.test\n' | /usr/bin/sudo /usr/bin/tee -a "$hosts_file" >/dev/null; then
    print 'Adresse konnte nicht eingerichtet werden. Start.command funktioniert auch ohne den Eintrag.'
    read "reply?Zum Schließen Enter drücken."
    exit 1
  fi
fi
exec ./Start.command
