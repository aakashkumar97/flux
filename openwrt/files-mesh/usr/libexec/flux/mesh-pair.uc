#!/usr/bin/env ucode
// Pairing keys (U-PAIR): an access point proves it belongs to this mesh, and the Gateway proves it is its Gateway.
//   mesh-pair.uc new            Gateway: a new key, waiting for the router that joins with it -> {kid,key}
//   mesh-pair.uc check          Gateway: stdin {nonce, idents:{ip:identity}} -> idents, each with
//                               paired yes | no | old (its Flux cannot pair) | removed
//   mesh-pair.uc revoke <ip>    Gateway: the router at this address was removed
//   mesh-pair.uc accept         AP: stdin {kid,key} becomes this router's key
//   mesh-pair.uc forget         AP: delete it
//   mesh-pair.uc kid            AP: the id of its key
//   mesh-pair.uc answer         both: stdin {nonce, at, kid, ...what identity says} -> {kid, proof, member}
//   mesh-pair.uc verify         AP: stdin {nonce, reply} -> exit 0 when its own Gateway wrote this reply
//   mesh-pair.uc nonce          32 random hex characters
//   mesh-pair.uc pin <ip> [fresh]  Gateway: {proven, pin} of the access point at this address. pin: SHA-256 of the
//                               public key of its HTTPS certificate (base64); '' when it has no HTTPS.
//                               Asks the router when nothing is known yet, or again with `fresh`.
//
// The key is made on the Gateway and handed over inside the locked join code (or over a sign-in the person made).
// After that only HMAC-SHA256 answers to a fresh question travel. Keys are read from stdin and root-only files,
// never from the command line. An answer names the address that was asked, so another router cannot pass on a
// question and use the answer as its own. Someone on that very address could still pass questions on: the answer
// also names the router's HTTPS key, and rpcd/flux.ap talks to nothing else (U-PIN).
//
// Gateway: /etc/flux/mesh-keys.json {kid: {key, until}}               made, nobody has used it yet
//                                   {kid: {key, jid, ip, at, https_key}} belongs to the router with this join id
//                                   {kid: {key, jid, ip, at, removed}} no longer a member; kept to tell it so
'use strict';

import { sha256 } from 'digest';
import { access, chmod, mkdir, open, popen, readfile, rename, stdin, unlink } from 'fs';
import { cursor } from 'uci';

const DIR = getenv('FLUX_PAIR_DIR') || '/etc/flux';
const KEYS = DIR + '/mesh-keys.json';
const MINE = DIR + '/mesh-key';
const WAIT = 86400;      // a key nobody proved within a day is dropped (the join code itself lasts 10 minutes)
const MAX_WAITING = 16;
const MAX_REMOVED = 32;

const hex = (v, n) => type(v) == 'string' && length(v) == n && !match(v, /[^0-9a-f]/);
const parse = (s) => { try { return json(s || 'null'); } catch (e) { return null; } };
const input = () => parse(stdin.read('all')) || {};

function random(n) {
	let f = open('/dev/urandom', 'r'), b = f?.read(n);
	f?.close();
	if (length(b) != n) die('no random source');
	return hexenc(b);
}

// HMAC-SHA256, as _UC_JOIN in rpcd/flux.mesh; keys here are always 64 characters.
function hmac(key, msg) {
	let ipad = '', opad = '';
	for (let i = 0; i < 64; i++) {
		let k = ord(key, i);
		ipad += chr(k ^ 0x36);
		opad += chr(k ^ 0x5c);
	}
	return sha256(opad + hexdec(sha256(ipad + msg)));
}

function same(a, b) {
	if (type(a) != 'string' || type(b) != 'string' || length(a) != length(b)) return false;
	let d = 0;
	for (let i = 0; i < length(a); i++) d |= ord(a, i) ^ ord(b, i);
	return d == 0;
}

// What is signed. JSON, so no value can run over into the next one.
const text = (...v) => sprintf('%J', map(v, (x) => '' + (x ?? '')));
const apText = (q, d) => text('FP1:ap', q.nonce, d.kid, q.at, d.role, d.mode, d.mesh_id, d.join_id, d.https_key);
const gwText = (q, d) => text('FP1:gw', q.nonce, d.kid, d.role, d.mesh_id, d.member, d.light);

function save(path, data) {
	mkdir(DIR, 0o700);
	let tmp = path + '.new';
	unlink(tmp);
	let f = open(tmp, 'wx', 0o600);
	if (!f) return false;
	let ok = f.write(data) == length(data);
	ok = f.flush() !== null && ok;
	f.close();
	chmod(tmp, 0o600);
	return (ok && rename(tmp, path)) ? true : (unlink(tmp), false);
}

// One at a time: a scan that started earlier must not write back a key that was removed meanwhile.
let lock;
function locked() {
	mkdir(DIR, 0o700);
	lock = open(getenv('FLUX_PAIR_LOCK') || '/var/lock/flux-pair.lock', 'w', 0o600);
	if (!lock?.lock('x')) die('cannot lock the pairing keys');
	let all = parse(readfile(KEYS));
	if (type(all) != 'object') all = {};
	for (let kid, e in all)
		if (!hex(kid, 16) || type(e) != 'object' || !hex(e.key, 64)) delete all[kid];
	return all;
}

function tidy(all) {
	for (let kid in keys(all)) if (all[kid].until && all[kid].until < time()) delete all[kid];
	let drop = (field, max) => {
		let k = sort(filter(keys(all), (x) => all[x][field]), (a, b) => all[b][field] - all[a][field]);
		for (let kid in slice(k, max)) delete all[kid];
	};
	drop('until', MAX_WAITING);
	drop('removed', MAX_REMOVED);
	return all;
}
const store = (all) => save(KEYS, sprintf('%J\n', tidy(all)));

function mine() {
	let m = parse(readfile(MINE));
	return hex(m?.kid, 16) && hex(m?.key, 64) ? m : null;
}

const isIp = (ip) => type(ip) == 'string' && !!match(ip, /^[0-9]{1,3}(\.[0-9]{1,3}){3}$/);
const isPin = (v) => type(v) == 'string' && !!match(v, /^[A-Za-z0-9+\/]{43}=$/); // goes into a curl command

// SHA-256 of the public key (SubjectPublicKeyInfo) in a DER or PEM certificate, as curl --pinnedpubkey wants it.
function publicKeyPin(cert) {
	let m = match(cert, /-----BEGIN CERTIFICATE-----([^-]+)-----END/);
	if (m) cert = b64dec(replace(m[1], /[^A-Za-z0-9+\/=]/g, ''));
	let size = length(cert);
	// One DER element at p: its tag, where its content starts and where it ends.
	let at = (p) => {
		let n = ord(cert, p + 1), body = p + 2;
		if (n & 128) {
			let k = n & 127;
			if (k < 1 || k > 3) die('not a certificate');
			for (n = 0; k > 0; k--) n = n * 256 + ord(cert, body++);
		}
		if (p < 0 || body + n > size) die('not a certificate');
		return { tag: ord(cert, p), body, end: body + n };
	};
	let p = at(at(0).body).body;
	if (at(p).tag == 0xa0) p = at(p).end;                // version
	for (let i = 0; i < 5; i++) p = at(p).end;           // serial, algorithm, issuer, validity, subject
	return b64enc(hexdec(sha256(substr(cert, p, at(p).end - p))));
}

// The key this router's own web server uses for HTTPS, '' without HTTPS.
function ownPin() {
	try {
		let u = cursor().get_all('uhttpd', 'main');
		if (!length(u?.listen_https) || !access('/lib/libustream-ssl.so')) return '';
		return publicKeyPin(readfile(u.cert || '/etc/uhttpd.crt'));
	} catch (e) {
		return '';
	}
}

function ownAddress(ip) {
	if (!isIp(ip)) return false;
	let p = popen('ip -4 addr show 2>/dev/null', 'r'), all = p?.read('all') || '';
	p?.close();
	return index(all, ' ' + ip + '/') >= 0;
}

function check(q) {
	let idents = type(q.idents) == 'object' ? q.idents : {}, all = locked(), changed = false;
	for (let ip, d in idents) {
		if (type(d) != 'object') continue;
		let e = hex(d.kid, 16) ? all[d.kid] : null;
		let ok = e && hex(q.nonce, 32) && same(hmac(e.key, apText({ nonce: q.nonce, at: ip }, d)), d.proof);
		d.paired = d.pairing ? 'no' : 'old';
		// A waiting key belongs to the first router that proves it; from then on only to that one.
		if (ok && e.until && e.until >= time() && d.role == 'agent' && hex(d.join_id, 16)) {
			e = all[d.kid] = { key: e.key, jid: d.join_id, ip, at: time() };
			changed = true;
		}
		if (ok && !e.until && e.jid == d.join_id) {
			d.paired = e.removed ? 'removed' : 'yes';
			if (!e.removed) {
				let key = isPin(d.https_key) ? d.https_key : '';
				if (e.ip != ip || e.https_key !== key) { e.ip = ip; e.https_key = key; changed = true; }
				for (let kid, o in all)
					if (kid != d.kid && !o.removed && o.ip == ip) { o.ip = ''; changed = true; }
			}
		}
		delete d.kid;
		delete d.proof;
		delete d.https_key;
		delete d.pairing;
	}
	if (changed) store(all);
	return idents;
}

function answer(q) {
	if (!hex(q.nonce, 32)) return {};
	if (q.role == 'agent') {
		let m = mine();
		if (!m || !ownAddress(q.at)) return {};
		let https_key = ownPin();
		return { kid: m.kid, https_key, proof: hmac(m.key, apText(q, { ...q, kid: m.kid, https_key })) };
	}
	// A Gateway that left the mesh still says so with proof: its keys stay.
	let e = hex(q.kid, 16) ? parse(readfile(KEYS))?.[q.kid] : null;
	if (!hex(e?.key, 64)) return {};
	let member = e.removed ? 'removed' : 'member';
	return { kid: q.kid, member, proof: hmac(e.key, gwText(q, { ...q, member })) };
}

// Ask one router who it is. Its certificate cannot be checked yet; the proof in the answer is what counts.
function ask(ip, nonce) {
	let body = sprintf('%J', { jsonrpc: '2.0', id: 1, method: 'call',
		params: ['00000000000000000000000000000000', 'flux.mesh', 'identity', { nonce, at: ip }] });
	for (let scheme in ['https', 'http']) {
		let p = popen("curl -sk --connect-timeout 2 -m 4 -H 'Content-Type: application/json' --data-binary '" + body +
			"' '" + scheme + '://' + ip + "/ubus' 2>/dev/null", 'r');
		let d = parse(p?.read(65536))?.result?.[1];
		p?.close();
		if (type(d) == 'object') return d;
	}
	return null;
}

function pinOf(ip, fresh) {
	let known = () => {
		let all = parse(readfile(KEYS));
		for (let kid, e in (type(all) == 'object' ? all : {}))
			if (e?.ip == ip && !e.removed && !e.until && type(e.https_key) == 'string') return { proven: true, pin: e.https_key };
		return { proven: false };
	};
	let k = fresh ? { proven: false } : known();
	if (k.proven || !isIp(ip)) return k;
	let nonce = random(16), d = ask(ip, nonce);
	return (d && check({ nonce, idents: { [ip]: d } })[ip]?.paired == 'yes') ? known() : k;
}

switch (ARGV[0]) {
case 'nonce':
	print(random(16));
	break;
case 'new': {
	let all = locked(), kid = random(8), key = random(32);
	all[kid] = { key, until: time() + WAIT };
	if (!store(all)) die('cannot store the pairing key');
	print(sprintf('%J', { kid, key }));
	break;
}
case 'check': {
	let q = input();
	print(sprintf('%J', check(q)));
	break;
}
case 'revoke': {
	let all = locked(), hit = false;
	for (let kid, e in all)
		if (ARGV[1] && e.ip == ARGV[1] && !e.removed) { e.removed = time(); hit = true; }
	if (hit && !store(all)) exit(1);
	break;
}
case 'accept': {
	let q = input();
	if (!hex(q.kid, 16) || !hex(q.key, 64)) exit(1);
	exit(save(MINE, sprintf('%J\n', { kid: q.kid, key: q.key })) ? 0 : 1);
}
case 'forget':
	unlink(MINE);
	break;
case 'kid':
	print(mine()?.kid || '');
	break;
case 'answer':
	print(sprintf('%J', answer(input())));
	break;
case 'verify': {
	let q = input(), d = q.reply, m = mine();
	exit(m && hex(q.nonce, 32) && type(d) == 'object' && d.kid == m.kid && same(hmac(m.key, gwText(q, d)), d.proof) ? 0 : 1);
}
case 'pin':
	print(sprintf('%J', pinOf(ARGV[1], ARGV[2] == 'fresh')));
	break;
default:
	warn('usage: mesh-pair.uc new|check|revoke|accept|forget|kid|answer|verify|nonce|pin\n');
	exit(2);
}
