const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(__dirname + "/public"));
app.get("/", (req, res) => res.sendFile(__dirname + "/client.html"));

const PORT = process.env.PORT || 3000;

const rooms = new Map();

function shuffle(array) {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
}

function generateBoard() {
    const nums = Array.from({ length: 25 }, (_, i) => i + 1);
    shuffle(nums);
    return nums;
}

function countCompletedLines(board, selected) {
    const size = 5;
    let lines = 0;
    for (let r = 0; r < size; r++) {
        if (board.slice(r * size, r * size + size).every(n => selected.has(n))) lines++;
    }
    for (let c = 0; c < size; c++) {
        let ok = true;
        for (let r = 0; r < size; r++) {
            if (!selected.has(board[r * size + c])) {
                ok = false; break;
            }
        }
        if (ok) lines++;
    }
    if ([0, 6, 12, 18, 24].every(i => selected.has(board[i]))) lines++;
    if ([4, 8, 12, 16, 20].every(i => selected.has(board[i]))) lines++;
    return lines;
}

io.on("connection", socket => {
    socket.on("createRoom", ({ roomId, name }, cb) => {
        if (rooms.has(roomId)) return cb({ ok: false, error: "Room exists" });
        const board = generateBoard();
        const room = {
            players: new Map(),
            turnIndex: 0,
            selectedNumbers: new Set()
        };
        room.players.set(socket.id, { name, board });
        rooms.set(roomId, room);
        socket.join(roomId);
        socket.data.roomId = roomId;
        cb({ ok: true });
        io.to(roomId).emit("lobbyUpdate", getRoomSummary(room));
    });

    socket.on("joinRoom", ({ roomId, name }, cb) => {
        const room = rooms.get(roomId);
        if (!room) return cb({ ok: false, error: "Room not found" });
        const board = generateBoard();
        room.players.set(socket.id, { name, board });
        socket.join(roomId);
        socket.data.roomId = roomId;
        cb({ ok: true });
        io.to(roomId).emit("lobbyUpdate", getRoomSummary(room));
    });

    socket.on("startGame", () => {
        const room = getRoom(socket);
        if (!room) return;
        room.turnIndex = 0;
        io.to(socket.data.roomId).emit("gameStarted", {
            turnPlayer: getCurrentPlayerName(room),
            boards: getBoardsForAll(room)
        });
    });

    socket.on("newGame", () => {
        const room = getRoom(socket);
        if (!room) return;
        room.selectedNumbers = new Set();
        room.turnIndex = 0;
        for (const [id, player] of room.players.entries()) {
            player.board = generateBoard();
        }
        io.to(socket.data.roomId).emit("gameStarted", {
            turnPlayer: getCurrentPlayerName(room),
            boards: getBoardsForAll(room)
        });
    });

    socket.on("pickNumber", number => {
        const room = getRoom(socket);
        if (!room) return;
        const playerIds = Array.from(room.players.keys());
        const currentPlayerId = playerIds[room.turnIndex];
        if (socket.id !== currentPlayerId) return;
        if (room.selectedNumbers.has(number)) return;
        room.selectedNumbers.add(number);
        const player = room.players.get(socket.id);
        const lines = countCompletedLines(player.board, room.selectedNumbers);
        if (lines >= 5) {
            io.to(socket.data.roomId).emit("playerBingo", { name: player.name });
        }
        io.to(socket.data.roomId).emit("numberPicked", { number });
        room.turnIndex = (room.turnIndex + 1) % room.players.size;
        io.to(socket.data.roomId).emit("turnUpdate", {
            turnPlayer: getCurrentPlayerName(room)
        });
    });

    socket.on("chatMessage", ({ name, message }) => {
        const roomId = socket.data.roomId;
        if (roomId) {
            io.to(roomId).emit("chatMessage", { name, message });
        }
    });

    socket.on("disconnect", () => {
        const room = getRoom(socket);
        if (!room) return;
        room.players.delete(socket.id);
        if (room.players.size === 0) {
            rooms.delete(socket.data.roomId);
        } else {
            if (room.turnIndex >= room.players.size) {
                room.turnIndex = 0;
            }
            io.to(socket.data.roomId).emit("lobbyUpdate", getRoomSummary(room));
        }
    });
});

function getRoom(socket) {
    if (!socket.data.roomId) return null;
    return rooms.get(socket.data.roomId);
}
function getRoomSummary(room) {
    return {
        players: Array.from(room.players.values()).map(p => p.name),
        turnIndex: room.turnIndex
    };
}
function getCurrentPlayerName(room) {
    const ids = Array.from(room.players.keys());
    return room.players.get(ids[room.turnIndex]).name;
}
function getBoardsForAll(room) {
    const boards = {};
    for (const [id, p] of room.players.entries()) {
        boards[id] = p.board;
    }
    return boards;
}

server.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});
