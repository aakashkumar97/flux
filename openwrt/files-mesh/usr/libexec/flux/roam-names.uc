#!/usr/bin/ucode
// Flux: keep the roaming service's network names right (/etc/init.d/flux-roam).
//
// usteer (2026.12.16, OpenWrt 25.12.7) reads the SSID of an access point once, when hostapd registers it on ubus.
// An access point that starts later - its radio also joins another Wi-Fi for internet, or first listens for radar
// (DFS) - has no SSID yet at that moment, so usteer keeps an empty name until it is restarted: it neither tells the
// other routers about this network nor moves devices on it. Seen on hardware 2026-12-26 after every radio restart.
//
// Asleep until hostapd or usteer registers something. Then it waits for the access point to run and restarts
// usteer if the name is missing. It changes no settings.
'use strict';

import * as ubus from 'ubus';
import * as uloop from 'uloop';

const SETTLE = 3000;                 // usteer connects to a new access point first
const EVERY = 5000;                  // while an access point has not started yet
const WAIT_MAX = 15 * 60;            // a DFS radio may listen for 10 minutes before it starts
const TRIES = 3, WINDOW = 10 * 60;   // restarts of usteer at most

uloop.init();
let conn = ubus.connect();
if (!conn) exit(1); // procd starts it again

let restarts = [];
let since = 0;
let seen = false; // missing at the last look too: usteer fills its list a moment after it (re)starts
let timer;

const log = (msg) => system(['logger', '-t', 'flux-roam', msg], 2000);
const now = () => clock(true)[0];

// 'missing': an access point runs but usteer has no name for it; 'waiting': one has not started yet.
function look() {
	let state = 'ok';
	let nodes = conn.call('usteer', 'local_info');
	for (let path, node in nodes) {
		if (type(node) != 'object' || node.ssid !== '') continue;
		let ap = conn.call(path, 'get_status');
		if (!ap) continue; // gone again
		if (ap.status == 'ENABLED' && length(ap.ssid)) return 'missing';
		state = 'waiting';
	}
	return state;
}

function check() {
	let state = look(), t = now();
	if (state == 'waiting' && t - since < WAIT_MAX) {
		timer.set(EVERY);
		return;
	}
	if (state != 'missing') {
		seen = false;
		return;
	}
	if (!seen) {
		seen = true;
		timer.set(EVERY);
		return;
	}
	seen = false;
	restarts = filter(restarts, (r) => t - r < WINDOW);
	if (length(restarts) >= TRIES) {
		log('the roaming service still has no name for a Wi-Fi network after ' + TRIES + ' restarts');
		return;
	}
	push(restarts, t);
	log('the roaming service missed the name of a Wi-Fi network that started late: restarting it');
	system(['/etc/init.d/usteer', 'restart'], 20000); // registers on ubus again -> checked again
}

timer = uloop.timer(SETTLE, check);
since = now();

const listener = conn.listener('ubus.object.add', (ev, msg) => {
	let path = msg?.path;
	if (type(path) != 'string' || (path != 'usteer' && index(path, 'hostapd.') != 0)) return;
	since = now();
	timer.set(SETTLE);
});

uloop.run();
uloop.done();
