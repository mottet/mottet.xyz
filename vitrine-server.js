'use strict';

// Vitrine games between two players. A table is a four-letter code; the server
// keeps the cabinet and checks every move. A player whose phone sleeps keeps
// the seat for a while and takes it back with the seat key the page stored.
const Rules = require('./public/vitrine-rules.js');
const crypto = require('crypto');

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const SEAT_GRACE_MS = 3 * 60 * 1000; // an empty seat waits this long for its player
const WAITING_MS = 60 * 60 * 1000; // an unanswered invitation lapses after an hour

module.exports = function attachVitrine(io) {
  const tables = new Map();
  const newCode = () => {
    let code;
    do { code = Array.from({ length: 4 }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join(''); } while (tables.has(code));
    return code;
  };
  const seatOf = (table, socket) => table.seats.findIndex(seat => seat.socket === socket);
  const tableOf = socket => tables.get(socket.data.vitrineTable);
  const view = (table, side) => ({
    code: table.code, side, squares: table.squares, score: table.score,
    present: table.seats.map(seat => !!seat.socket), again: table.again,
    joined: table.seats.length === 2, game: table.game
  });
  const broadcast = table => table.seats.forEach((seat, side) => seat.socket && seat.socket.emit('vitrine:state', view(table, side)));
  const close = (table, reason) => {
    clearTimeout(table.timer);
    table.seats.forEach(seat => { if (seat.socket) { seat.socket.emit('vitrine:closed', { reason }); delete seat.socket.data.vitrineTable; } });
    tables.delete(table.code);
  };
  const sit = (table, side, socket) => {
    table.seats[side].socket = socket;
    socket.data.vitrineTable = table.code;
  };
  // A player who leaves on purpose ends the table; a lost connection keeps
  // the seat for the grace period.
  function leave(socket, deliberate) {
    const table = tableOf(socket);
    delete socket.data.vitrineTable;
    if (!table) return;
    const side = seatOf(table, socket);
    if (side < 0) return;
    if (deliberate || table.seats.length < 2) {
      if (deliberate) return close(table, 'left');
      table.seats[side].socket = null;
      clearTimeout(table.timer);
      table.timer = setTimeout(() => close(table, 'lapsed'), WAITING_MS);
      return;
    }
    table.seats[side].socket = null;
    broadcast(table);
    clearTimeout(table.timer);
    table.timer = setTimeout(() => close(table, 'gone'), SEAT_GRACE_MS);
  }

  io.on('connection', socket => {
    const reply = ack => typeof ack === 'function' ? ack : () => {};
    socket.on('vitrine:create', (options, ack) => {
      leave(socket, true);
      const table = {
        code: newCode(), squares: !!(options && options.squares), score: [0, 0], again: [false, false], first: 0,
        seats: [{ socket: null, key: crypto.randomBytes(12).toString('hex') }], game: null, timer: null
      };
      table.game = Rules.newGame({ squares: table.squares, first: 0 });
      tables.set(table.code, table);
      sit(table, 0, socket);
      table.timer = setTimeout(() => close(table, 'lapsed'), WAITING_MS);
      reply(ack)({ code: table.code, key: table.seats[0].key, side: 0 });
      broadcast(table);
    });
    socket.on('vitrine:join', (code, ack) => {
      const table = tables.get(String(code || '').trim().toUpperCase());
      if (!table) return reply(ack)({ error: 'No cabinet is waiting under that code.' });
      if (seatOf(table, socket) >= 0) return reply(ack)({ error: 'You are already at that cabinet.' });
      if (table.seats.length >= 2) return reply(ack)({ error: 'That cabinet already has two players.' });
      leave(socket, true);
      table.seats.push({ socket: null, key: crypto.randomBytes(12).toString('hex') });
      sit(table, 1, socket);
      clearTimeout(table.timer);
      reply(ack)({ code: table.code, key: table.seats[1].key, side: 1 });
      broadcast(table);
    });
    socket.on('vitrine:rejoin', (data, ack) => {
      const table = tables.get(String(data && data.code || '').toUpperCase());
      const side = table ? table.seats.findIndex(seat => seat.key === (data && data.key)) : -1;
      if (side < 0) return reply(ack)({ error: 'That game has ended.' });
      if (table.seats[side].socket && table.seats[side].socket !== socket) table.seats[side].socket.emit('vitrine:closed', { reason: 'moved' });
      sit(table, side, socket);
      if (table.seats.length === 2 && table.seats.every(seat => seat.socket)) clearTimeout(table.timer);
      reply(ack)({ code: table.code, key: data.key, side });
      broadcast(table);
    });
    socket.on('vitrine:give', piece => {
      const table = tableOf(socket);
      if (!table || table.seats.length < 2) return;
      const problem = Rules.give(table.game, seatOf(table, socket), piece);
      if (problem) return socket.emit('vitrine:refused', problem);
      broadcast(table);
    });
    socket.on('vitrine:place', cell => {
      const table = tableOf(socket);
      if (!table || table.seats.length < 2) return;
      const problem = Rules.place(table.game, seatOf(table, socket), cell);
      if (problem) return socket.emit('vitrine:refused', problem);
      if (table.game.phase === 'over' && table.game.winner >= 0) table.score[table.game.winner] += 1;
      broadcast(table);
    });
    // Both players ask for another game; the other side chooses first.
    socket.on('vitrine:again', () => {
      const table = tableOf(socket);
      if (!table || table.game.phase !== 'over') return;
      table.again[seatOf(table, socket)] = true;
      if (table.again.every(Boolean)) {
        table.first = 1 - table.first;
        table.game = Rules.newGame({ squares: table.squares, first: table.first });
        table.again = [false, false];
      }
      broadcast(table);
    });
    socket.on('vitrine:leave', () => leave(socket, true));
    socket.on('disconnect', () => leave(socket, false));
  });

  return { tables };
};
