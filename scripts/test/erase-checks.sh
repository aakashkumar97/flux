#!/bin/sh
# usage: scripts/test/erase-checks.sh <throw-away-openwrt-container>
# "Erase this network's passwords" when an access point leaves the mesh (flux.mesh leave {erase}): a known
# Wi-Fi password is planted everywhere such a router keeps one, then the whole file system is searched for it.
# e.g.: docker run -d --name fx-er --cap-add NET_ADMIN ghcr.io/openwrt/rootfs:x86_64-25.12.7 /sbin/init
# Never run it against a real router.
set -u
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
C=${1:?container}
D=$(command -v docker || command -v podman)
fail=0
x() { $D exec "$C" sh -c "$1" 2>/dev/null; }
is() { if [ "$2" = "$3" ]; then echo "  PASS  $1"; else echo "  FAIL  $1 (got '$2', want '$3')"; fail=1; fi; }

x "mkdir -p /usr/libexec/rpcd /usr/libexec/flux"
$D cp "$ROOT/openwrt/files-mesh/usr/libexec/rpcd/flux.mesh" "$C:/usr/libexec/rpcd/flux.mesh" >/dev/null 2>&1
$D cp "$ROOT/openwrt/files-mesh/usr/libexec/flux/mesh-guard" "$C:/usr/libexec/flux/mesh-guard" >/dev/null 2>&1
x "chmod 755 /usr/libexec/rpcd/flux.mesh /usr/libexec/flux/mesh-guard"

# An access point ($1 = adopt|monitor) with the Gateway's password GW and its own OWN in all the usual places.
plant() {
	$D exec -i "$C" sh -s "$1" >/dev/null 2>&1 <<'P'
GW=GwSecret-4711; OWN=OwnSecret-0815
rm -rf /etc/flux /var/run/flux-history /tmp/flux-*; mkdir -p /etc/flux/pre-adopt /etc/flux/snapshots/peers /etc/flux/history/blobs /etc/flux/restore-guard/undo /var/run/flux-history
wifi() { # key of the main Wi-Fi
	printf "config wifi-device 'radio0'\n\toption type 'mac80211'\n\toption band '5g'\n\nconfig wifi-iface 'main'\n\toption device 'radio0'\n\toption mode 'ap'\n\toption network 'lan'\n\toption ssid 'Home'\n\toption encryption 'psk2'\n\toption key '$1'\n"
}
if [ "$1" = monitor ]; then wifi $OWN > /etc/config/wireless; else wifi $GW > /etc/config/wireless; fi
printf "\nconfig wifi-iface 'guest'\n\toption device 'radio0'\n\toption mode 'ap'\n\toption network 'guest'\n\toption ssid 'Mine'\n\toption encryption 'psk2'\n\toption key '$OWN'\n" >> /etc/config/wireless
wifi $OWN > /etc/flux/pre-adopt/wireless
printf "\nconfig wifi-iface 'old'\n\toption device 'radio0'\n\toption mode 'ap'\n\toption network 'lan'\n\toption ssid 'Home'\n\toption key '$GW'\n" >> /etc/flux/pre-adopt/wireless
for c in network dhcp firewall system; do cp /etc/config/$c /etc/flux/pre-adopt/; done
for f in snapshots/1-1.json snapshots/peers/192.168.1.1.json history/blobs/a restore-guard/undo/wireless; do echo "$GW" > /etc/flux/$f; done
echo "$GW" > /var/run/flux-history/pending.json; echo "$GW" > /tmp/flux-backup.tar.gz
touch /etc/config/flux; uci -q delete flux.mesh; uci set flux.mesh=mesh; uci set flux.mesh.role=agent; uci set flux.mesh.mode=$1; uci set flux.mesh.gateway_ip=192.168.1.254; uci commit flux
P
}
leave() { x "printf '%s' '$1' | /usr/libexec/rpcd/flux.mesh call leave"; }
got() { printf '%s' "$1" | grep -o "\"$2\": [a-z]*" | cut -d' ' -f2; }
where() { x "grep -rl $1 /etc /tmp /var /root /usr /lib /www 2>/dev/null | sort -u | tr '\n' ' '"; }
quiet() { x "/usr/libexec/flux/mesh-guard cancel; for p in \$(pgrep -f 'mesh-guard watch'); do kill \$p; done"; }

echo "--- Adopted AP, erase"
plant adopt
is "the password is in many places before" "$(where GwSecret-4711 | wc -w | awk '{print ($1 >= 7)}')" 1
r=$(leave '{"restore_snapshot":false,"erase":true}')
is "left, and says it erased" "$(got "$r" ok) $(got "$r" erased)" "true true"
is "the Gateway's password is nowhere" "$(where GwSecret-4711)" ""
is "its own guest Wi-Fi stays" "$(x 'uci -q get wireless.guest.key')" "OwnSecret-0815"
is "radio kept, no main Wi-Fi" "$(x 'uci -q get wireless.radio0; uci -q get wireless.main')" "wifi-device"
is "it is on its own again" "$(x 'uci -q get flux.mesh.role')" "standalone"

echo "--- Adopted AP, erase and back to the settings from before"
plant adopt
r=$(leave '{"restore_snapshot":true,"erase":true}')
is "restored and erased" "$(got "$r" restored) $(got "$r" erased)" "true true"
is "the Gateway's password is nowhere, also not in the way back" "$(where GwSecret-4711)" ""
is "its own Wi-Fi from before is back" "$(x 'uci -q get wireless.main.key')" "OwnSecret-0815"
quiet

echo "--- the Wi-Fi configuration in RAM"
plant adopt
x "printf 'ssid=Home\nsae_password=GwSecret-4711\n' > /var/run/hostapd-phy0.conf; printf 'ssid=Home\nsae_password=GwSecret-4711\n' > /var/run/hostapd-phy1.conf"
r=$(leave '{"restore_snapshot":false,"erase":true}')
is "still in use: left alone" "$(x 'ls /var/run/hostapd-phy0.conf')" "/var/run/hostapd-phy0.conf"
is "the password is not on a command line" "$(x "cat /proc/[0-9]*/cmdline | tr '\\0' ' ' | grep -c 'GwSecret-471[1]'")" 0
sleep 3 # the Wi-Fi restarts: OpenWrt keeps the old configuration as .prev; phy1 was switched off meanwhile
x "mv /var/run/hostapd-phy0.conf /var/run/hostapd-phy0.conf.prev; printf 'ssid=Mine\n' > /var/run/hostapd-phy0.conf"
sleep 5
is "the copy from before is gone" "$(x 'ls /var/run/hostapd-phy0.conf*')" "/var/run/hostapd-phy0.conf"
sleep 70
is "the password is nowhere, RAM included" "$(where GwSecret-4711)" ""
sleep 14
is "the watcher ended" "$(x "cat /proc/[0-9]*/cmdline | tr '\\0' ' ' | grep -c 'wpa-supplicant-\*'")" 0
x 'rm -f /var/run/hostapd-phy*'

echo "--- Adopted AP that needs the password for a Wi-Fi uplink"
plant adopt
x "printf \"\nconfig wifi-iface 'up'\n\toption device 'radio0'\n\toption mode 'sta'\n\toption network 'wwan'\n\toption ssid 'Home'\n\toption key 'GwSecret-4711'\n\" >> /etc/config/wireless"
r=$(leave '{"restore_snapshot":false,"erase":true}')
is "does not claim that everything is gone" "$(got "$r" ok) $(got "$r" erased)" "true false"
is "the uplink is not cut" "$(x 'uci -q get wireless.up.key')" "GwSecret-4711"

echo "--- Monitored AP, erase"
plant monitor
r=$(leave '{"erase":true}')
is "left, and says it erased" "$(got "$r" ok) $(got "$r" erased)" "true true"
is "its own Wi-Fi stays" "$(x 'uci -q get wireless.main.key')" "OwnSecret-0815"
is "no copies of other routers' settings" "$(x 'ls -d /etc/flux/snapshots/peers')" ""

echo "--- without erase nothing is deleted"
plant adopt
r=$(leave '{"restore_snapshot":false}')
is "left" "$(got "$r" ok)$(got "$r" erased)" "true"
is "it keeps its Wi-Fi and copies" "$(x 'uci -q get wireless.main.key') $(x 'ls /etc/flux/snapshots/peers')" "GwSecret-4711 192.168.1.1.json"

[ $fail = 0 ] && echo "ALL PASSED" || echo "FAILED"
exit $fail
