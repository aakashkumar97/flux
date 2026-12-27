#!/usr/bin/ucode
// Flux HW-22, router side: bring a Wi-Fi uplink back that OpenWrt 25.12.7 leaves off.
//
// VERIFIED on 25.12.7 (plain uci + reload_config, no Flux): after a change to an interface that rides on
// a Wi-Fi client (STA), netifd leaves it `up:false, available:false, autostart:true, NO_DEVICE` although
// the STA is still connected, and undoing the change does not help. `up` alone does nothing; `down` + `up`
// does. The app repairs this too (src/lib/uplinkRevive.ts), but only while a tab is open: after the
// router's own rollback the user is usually cut off from it. /etc/hotplug.d/iface/97-flux-uplink starts
// this when an interface goes down.
//
//   uplink-revive.uc check NAME    -> {"state":"stuck"}  (gone | off | up | waiting | stuck)
//   uplink-revive.uc watch NAME    -> looks for a minute, restarts NAME when it stays stuck
import { readfile, writefile, popen } from 'fs';

const SYSNET = getenv('FLUX_SYSNET') || '/sys/class/net';
const LOG_DIR = getenv('FLUX_UPLINK_DIR') || '/tmp';
const DRY_RUN = getenv('FLUX_UPLINK_DRY') == '1';
const STEP = +(getenv('FLUX_UPLINK_STEP') ?? '5');  // s between looks
const LOOKS = 12;                                   // looks per event: a minute
const STUCK_LOOKS = 3;                              // a Wi-Fi restart passes through this state for a moment
const UP_LOOKS = 2;
const MAX_RESTARTS = 3, SPAN = 600;                 // never restart in a circle: 3 times in 10 minutes

function ask(object, method) {
	let p = popen(`ubus -t 10 call ${object} ${method} 2>/dev/null`, 'r');
	if (!p) return null;
	let txt = p.read('all');
	p.close();
	try { return json(txt); } catch (e) { return null; }
}

// The connected Wi-Fi client (STA) this interface rides on.
function stationOf(name) {
	for (let radio, r in ask('network.wireless', 'status') || {}) {
		if (type(r) != 'object' || type(r.interfaces) != 'array') continue;
		for (let i in r.interfaces) {
			if (type(i?.ifname) != 'string' || !match(i.ifname, /^[a-zA-Z0-9._-]{1,32}$/)) continue;
			let nets = i.config?.network;
			if (i.config?.mode != 'sta' || index(type(nets) == 'array' ? nets : [nets], name) < 0) continue;
			if (trim(readfile(`${SYSNET}/${i.ifname}/carrier`) || '') == '1') return i.ifname;
		}
	}
	return null;
}

function state(name) {
	let s = ask('network.interface.' + name, 'status');
	if (type(s) != 'object') return 'gone';
	if (s.up === true) return 'up';
	if (s.autostart !== true) return 'off';   // stopped on purpose
	return s.available === false && stationOf(name) ? 'stuck' : 'waiting';
}

const now = () => +split(readfile('/proc/uptime') || '0', ' ')[0];

function restart(name) {
	let path = `${LOG_DIR}/flux-uplink-${name}`;
	let times = filter(map(split(trim(readfile(path) || ''), ' '), (t) => +t), (t) => t > 0 && now() - t < SPAN);
	if (length(times) >= MAX_RESTARTS) return false;
	push(times, now());
	writefile(path, join(' ', times));
	if (DRY_RUN) return true;
	system(['logger', '-t', 'flux', `HW-22: ${name} was left without its Wi-Fi device; restarting it`], 5000);
	system(['ubus', 'call', 'network.interface.' + name, 'down'], 15000);
	system(['ubus', 'call', 'network.interface.' + name, 'up'], 15000);
	return true;
}

let mode = ARGV[0], name = ARGV[1];
if (type(name) != 'string' || !match(name, /^[a-zA-Z0-9_]{1,32}$/) || (mode != 'check' && mode != 'watch')) {
	print('{"error":"usage: uplink-revive.uc check|watch NAME"}\n');
	exit(1);
}
if (mode == 'check') {
	print(sprintf('%J\n', { state: state(name) }));
	exit(0);
}
let stuck = 0, up = 0, restarted = 0;
for (let i = 0; i < LOOKS; i++) {
	system(['sleep', '' + STEP]);
	let s = state(name);
	if (s == 'gone' || s == 'off') break;
	up = s == 'up' ? up + 1 : 0;
	stuck = s == 'stuck' ? stuck + 1 : 0;
	if (up >= UP_LOOKS) break;
	if (stuck < STUCK_LOOKS) continue;
	if (!restart(name)) break;
	restarted++;
	stuck = 0;
}
print(sprintf('%J\n', { restarted }));
