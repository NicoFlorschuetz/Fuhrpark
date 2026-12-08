#!/bin/zsh
cd "${0:A:h}" || exit 1
if ! command -v python3 >/dev/null 2>&1; then
  print "Python 3 fehlt. Bitte Python 3 installieren und erneut starten."
  read "reply?Zum Schließen Enter drücken."
  exit 1
fi
python3 server.py --open
result=$?
if (( result != 0 )); then
  print ""
  print "Der Server konnte nicht gestartet werden. Die Ursache steht oben."
  read "reply?Zum Schließen Enter drücken."
fi
exit $result
