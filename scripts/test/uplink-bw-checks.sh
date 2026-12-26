#!/bin/sh
# usage: scripts/test/uplink-bw-checks.sh <running-openwrt-container>
# e.g.: docker run -d --name fx-bw --cap-add NET_ADMIN --cap-add SYS_ADMIN --cap-add NET_RAW \
#         --sysctl net.ipv6.conf.all.forwarding=1 \
#         --sysctl net.ipv6.conf.default.forwarding=1 ghcr.io/openwrt/rootfs:x86_64-25.12.7 /sbin/init
# Runs two router-side helpers for real inside a throwaway OpenWrt 25.12+ rootfs container:
#  - uplink-revive.uc + 97-flux-uplink (HW-22) against a fake `ubus` that plays netifd;
#  - fw-rules.uc: nft loads the speed limit rules and learns a device's IPv6 addresses from its packets.
# Never run it against a real router: it replaces /bin/ubus and the wireless config.
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
C=${1:?container name or id}
D=$(command -v docker || command -v podman)
fail=0
x() { $D exec "$C" sh -c "$1" 2>/dev/null; }
is() { if [ "$2" = "$3" ]; then echo "  PASS  $1"; else echo "  FAIL  $1 (got '$2', want '$3')"; fail=1; fi; }

x "mkdir -p /usr/libexec/flux /etc/hotplug.d/iface /t /var/lock"
for f in usr/libexec/flux/uplink-revive.uc usr/libexec/flux/fw-rules.uc etc/hotplug.d/iface/97-flux-uplink; do
	$D cp "$ROOT/openwrt/files/$f" "$C:/$f" >/dev/null 2>&1
	x "chmod 755 /$f"
done

echo "--- Wi-Fi uplink left without its device"
x "[ -e /t/ubus.real ] || cp /bin/ubus /t/ubus.real; rm -f /bin/ubus; cat > /bin/ubus <<'U'
#!/bin/sh
[ \"\$1\" = -t ] && shift 2
case \"\$2 \$3\" in
	'network.wireless status') echo '{\"radio1\":{\"interfaces\":[{\"ifname\":\"sta9\",\"config\":{\"mode\":\"sta\",\"network\":[\"wwan\"]}}]}}' ;;
	'network.interface.wwan status') cat /t/state ;;
	'network.interface.wwan down') echo down >> /t/did ;;
	'network.interface.wwan up') echo up >> /t/did; [ -e /t/broken ] || echo '{\"up\":true,\"available\":true,\"autostart\":true}' > /t/state ;;
	*) exit 4 ;;
esac
U
chmod 755 /bin/ubus; mkdir -p /t/net/sta9; echo 1 > /t/net/sta9/carrier"
STUCK='{"up":false,"available":false,"autostart":true}'
run() { x "rm -f /t/did; echo '$1' > /t/state; FLUX_SYSNET=/t/net FLUX_UPLINK_DIR=/t FLUX_UPLINK_STEP=0 /usr/libexec/flux/uplink-revive.uc watch wwan >/dev/null; tr '\n' ' ' < /t/did"; }
x "rm -f /t/flux-uplink-* /t/broken"
is "stuck: down, then up, once" "$(run "$STUCK")" "down up "
is "stopped by the user: left alone" "$(run '{"up":false,"available":false,"autostart":false}')" ""
is "only waiting for an address: left alone" "$(run '{"up":false,"available":true,"autostart":true}')" ""
x "echo 0 > /t/net/sta9/carrier"
is "Wi-Fi not connected: left alone" "$(run "$STUCK")" ""
x "echo 1 > /t/net/sta9/carrier; rm -f /t/flux-uplink-*; touch /t/broken"
is "it does not help: three times, then no more" "$(run "$STUCK")" "down up down up down up "
is "... also at the next event" "$(run "$STUCK")" ""
is "a name with other characters is refused" "$(x "/usr/libexec/flux/uplink-revive.uc check 'a;b' >/dev/null; echo \$?")" "1"

x "rm -f /t/flux-uplink-* /t/broken; cp /usr/libexec/flux/uplink-revive.uc /t/keep.uc
printf '#!/bin/sh\necho \"\$*\" >> /t/called\n' > /usr/libexec/flux/uplink-revive.uc
printf \"config wifi-iface 'up'\n\toption mode 'sta'\n\tlist network 'wwan'\nconfig wifi-iface 'ap'\n\toption mode 'ap'\n\toption network 'lan'\n\" > /etc/config/wireless"
ev() { x "rm -f /t/called; ACTION=$1 INTERFACE=$2 sh /etc/hotplug.d/iface/97-flux-uplink; sleep 1; cat /t/called"; }
is "event: the Wi-Fi uplink went down" "$(ev ifdown wwan)" "watch wwan"
is "event: another interface went down" "$(ev ifdown lan)" ""
is "event: it came up" "$(ev ifup wwan)" ""
x "cp /t/keep.uc /usr/libexec/flux/uplink-revive.uc; rm -f /bin/ubus; cp /t/ubus.real /bin/ubus"

echo "--- speed limits for IPv4 and IPv6"
x "command -v ip-full >/dev/null || [ -x /usr/libexec/ip-full ] || { apk update; apk add ip-full; }" >/dev/null
x "ip link del r-dev; ip netns del dev; ip netns add dev && ip link add r-dev type veth peer name eth0 netns dev
E='nsenter --net=/var/run/netns/dev'; command -v nsenter >/dev/null || apk add nsenter >/dev/null
\$E ip link set eth0 address 02:71:00:00:01:10; ip -6 addr add fd71:1::1/64 dev r-dev nodad; ip link set r-dev up
\$E ip -6 addr add fd71:1::10/64 dev eth0 nodad; \$E ip link set eth0 up; \$E ip -6 route add default via fd71:1::1
# fw4 drops neighbour discovery on a port outside its zones: name the router's MAC address by hand.
\$E ip -6 neigh replace fd71:1::1 lladdr \$(cat /sys/class/net/r-dev/address) dev eth0
ip link add far type dummy; ip -6 addr add fd71:3::1/64 dev far nodad; ip link set far up"
limits() { x "printf \"$1\" > /t/flux; FLUX_UCI_FILE=/t/flux /usr/libexec/flux/fw-rules.uc --apply; echo \$?"; }
ONE="config bw_limit 'one'\n\toption mac '02:71:00:00:01:10'\n\toption ip '10.71.1.10'\n\toption down_mbps '20'\n"
is "nft loads the rules" "$(limits "$ONE")" "0"
is "one limit for both families" "$(x "nft list chain inet flux forward | grep -c 'limit name \"dl_027100000110\" drop'")" "2"
x "nsenter --net=/var/run/netns/dev ping -6 -c1 -W1 fd71:3::99; true" >/dev/null
is "the device's IPv6 address is learned" "$(x "nft list set inet flux ip6_027100000110 | grep -c fd71:1::10")" "1"
is "the same device twice does not break the firewall" "$(limits "$ONE$(printf '%s' "$ONE" | sed "s/'one'/'two'/")")" "0"
is "without an IPv4 address: IPv6 only" "$(limits "$(printf '%s' "$ONE" | sed 's/\\n\\toption ip .10.71.1.10.//')")$(x "nft list chain inet flux forward | grep -c 'ip daddr'")" "00"
is "no limit left: no table" "$(limits "")$(x "nft list tables | grep -c 'inet flux'")" "00"

[ $fail = 0 ] && echo "ALL PASSED" || echo "FAILED"
exit $fail
