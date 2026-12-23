#!/bin/bash
# Instala (ou troca) a atualizacao automatica na fomito-sistema. Ver oracle/LEIA.md.
set -euo pipefail
cd /
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
for f in fomito-atualiza fomito-atualiza.service fomito-atualiza.timer; do
  sudo -H -u fomito git -C /opt/fomito/teste show "FETCH_HEAD:oracle/$f" > "$T/$f"
done
bash -n "$T/fomito-atualiza"
install -m 755 "$T/fomito-atualiza" /usr/local/sbin/fomito-atualiza
install -m 644 "$T/fomito-atualiza.service" "$T/fomito-atualiza.timer" /etc/systemd/system/
systemctl daemon-reload
fomito-atualiza || true
systemctl enable -q --now fomito-atualiza.timer
systemctl restart fomito-atualiza.timer
echo; fomito-atualiza lista
systemctl is-active -q fomito-atualiza.timer && echo 'ATUALIZACAO AUTOMATICA LIGADA'
