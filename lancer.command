#!/bin/bash
# Lance TRC-SENTINEL en local : double-cliquez sur ce fichier (macOS).
cd "$(dirname "$0")" || exit 1
PORT=8000
echo ""
echo "  TRC-SENTINEL est lancé : http://localhost:$PORT"
IP=$(ipconfig getifaddr en0 2>/dev/null)
if [ -n "$IP" ]; then
  echo "  Depuis un téléphone sur le même Wi-Fi : http://$IP:$PORT (GPS indisponible en http)"
fi
echo "  Fermez cette fenêtre ou faites Ctrl+C pour arrêter."
echo ""
( sleep 1; open "http://localhost:$PORT" ) &
python3 -m http.server "$PORT" --bind 0.0.0.0
