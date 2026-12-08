'use strict';

const express = require('express');
const app = express();
app.set('trust proxy', 'loopback'); // nginx sits in front: req.ip, req.secure and req.hostname come from its headers

// Maia's site answers only on its own host names (see maia-server.js) and is
// mounted before the house so nothing of the house shows there, nor the reverse.
const maia = require('./maia-server.js')();
app.use(maia.middleware);
// Flux, the money flows of the public administrations, the same way (flux-server.js).
const flux = require('./flux-server.js')();
app.use(flux.middleware);
// Next RER and bus passages for the Garmin app in transport-watch/ (transport-server.js).
const transport = require('./transport-server.js')();
app.use('/api/transport', transport.router);

app.use(express.static(__dirname + '/public', {
	setHeaders: (res, path) => {
		if (path.includes("chemical-rakoon")) {
			res.header("Cross-Origin-Embedder-Policy", "require-corp");
			res.header("Cross-Origin-Opener-Policy", "same-origin");
		}
		else if (path.endsWith('.gz')) {
			res.header("Content-Encoding", "gzip");
		}
	}
}));

app.get('/log', (req, res) => {
	console.log(req.query);
	res.send();
})
let server;

const http = require('http');

server = http.createServer(app);
const port = Number(process.env.PORT) || 8080;
server.listen(port, '127.0.0.1', () => {
	console.log("Server is running");
});

const socket = require('socket.io');
const io = socket(server);
io.sockets.on('connection', newConnection);
const glyphs = require('./glyphs-server.js')(io);
require('./vitrine-server.js')(io);
maia.attach(io);

// The forge (/glyphs-editor.html) writes the glyphs data file back. It needs
// the token in GLYPHS_EDIT_TOKEN or in a .glyphs-edit-token file beside this
// file (read on each request, so it can be set without a restart), and the
// service needs write access to public/glyphs-data.js.
const fs = require('fs');
const crypto = require('crypto');
const GlyphsRules = require('./public/glyphs-spells.js');
const GLYPHS_DATA = __dirname + '/public/glyphs-data.js';
const glyphsToken = () => {
	if (process.env.GLYPHS_EDIT_TOKEN) return process.env.GLYPHS_EDIT_TOKEN.trim();
	try { return fs.readFileSync(__dirname + '/.glyphs-edit-token', 'utf8').trim(); } catch { return ''; }
};
const sameToken = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
app.post('/glyphs/data', express.json({ limit: '4mb' }), (req, res) => {
	const token = glyphsToken();
	if (!token) return res.status(503).json({ ok: false, message: 'Saving is off on this server: set GLYPHS_EDIT_TOKEN or write a .glyphs-edit-token file beside server.js. Download the file instead.' });
	if (!sameToken(String(req.get('x-glyphs-token') || ''), token)) return res.status(401).json({ ok: false, message: 'Wrong token.' });
	const data = req.body && req.body.data;
	const problems = GlyphsRules.validate(data);
	if (problems.length) return res.status(400).json({ ok: false, problems });
	try { fs.writeFileSync(GLYPHS_DATA, GlyphsRules.serialize(data)); } catch (error) { return res.status(500).json({ ok: false, message: `Could not write the data file: ${error.message}` }); }
	glyphs.reload(data);
	res.json({ ok: true });
});

const pieceArray = [
	{ id: 0, x: 100, y: 670, w: 70, h: 70, color: 'blue' },
	{ id: 1, x: 100, y: 590, w: 70, h: 70, color: 'blue' },
	{ id: 2, x: 100, y: 510, w: 70, h: 70, color: 'blue' },
	{ id: 2, x: 140, y: 430, w: 70, h: 70, color: 'blue' },
	{ id: 2, x: 180, y: 670, w: 70, h: 70, color: 'blue' },
	{ id: 2, x: 180, y: 590, w: 70, h: 70, color: 'blue' },
	{ id: 2, x: 180, y: 510, w: 70, h: 70, color: 'blue' },
	{ id: 3, x: 700, y: 670, w: 70, h: 70, color: 'red' },
	{ id: 4, x: 700, y: 590, w: 70, h: 70, color: 'red' },
	{ id: 5, x: 700, y: 510, w: 70, h: 70, color: 'red' },
	{ id: 5, x: 660, y: 430, w: 70, h: 70, color: 'red' },
	{ id: 5, x: 620, y: 670, w: 70, h: 70, color: 'red' },
	{ id: 5, x: 620, y: 590, w: 70, h: 70, color: 'red' },
	{ id: 5, x: 620, y: 510, w: 70, h: 70, color: 'red' }
];

const dices = [
	'0',
	'1', '1', '1', '1',
	'2', '2', '2', '2', '2', '2',
	'3', '3', '3', '3',
	'4'
];

function newConnection(socket) {
	socket.on('mouse', mouseMsg);
	socket.on('movingUrPiece', movingUrPieceMsg);
	socket.on('getUrPieces', getUrPiecesMsg);
	socket.on('rollingUrDices', rollingUrDicesMsg);
	socket.on('camera', cameraImage);

	socket.on('marvinMove', marvinMove);
	function marvinMove(data) {
		socket.broadcast.emit('marvinMove', data);
	}

	socket.on('jocelynMove', jocelynMove);
	function jocelynMove(data) {
		socket.broadcast.emit('jocelynMove', data);
	}

	function cameraImage(data) {
		socket.broadcast.emit('camera', data);
	}
	function mouseMsg(data) {
		socket.broadcast.emit('mouse', data);
	}
	// A pawn stays on the 800 x 800 board. Anything else a client sends (a
	// fractional or out-of-range index, a coordinate that is not a number) is
	// dropped: pieceArray[1.5] is undefined, and writing to it stopped the
	// whole server, every site in it.
	function movingUrPieceMsg(data) {
		if (!data || typeof data !== 'object') return;
		const index = data.index, x = Number(data.x), y = Number(data.y);
		if (!Number.isInteger(index) || index < 0 || index >= pieceArray.length) return;
		if (typeof data.x !== 'number' || typeof data.y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return;
		const onBoard = v => Math.min(800, Math.max(0, v));
		pieceArray[index].x = onBoard(x);
		pieceArray[index].y = onBoard(y);
		socket.broadcast.emit('movingUrPiece', { index, x: pieceArray[index].x, y: pieceArray[index].y });
	}
	function getUrPiecesMsg() {
		socket.emit('getUrPieces', pieceArray);
	}
	// A client may send anything, or nothing: read it without trusting it.
	function rollingUrDicesMsg(data) {
		const isRolling = Boolean(data && data.isRolling);
		let resultDices;
		if (!isRolling)
			resultDices = dices[Math.floor(Math.random() * dices.length)];
		data = {
			isRolling,
			resultDices
		};

		socket.broadcast.emit('rollingUrDices', data);
		socket.emit('rollingUrDices', data);
	}
}
