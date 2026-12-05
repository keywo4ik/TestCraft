const http = require('http');
const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');

const PORT = process.env.PORT || 3000;

// ---------- HTTP: раздаём клиент ----------
const server = http.createServer((req, res) => {
    if (req.url === '/' || req.url === '/index.html') {
        const file = path.join(__dirname, 'index.html');
        if (fs.existsSync(file)) {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            fs.createReadStream(file).pipe(res);
            return;
        }
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('index.html not found. Put client file next to server.js\n');
        return;
    }
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('TestCraft Server OK. Players: ' + players.size + '\n');
});

const wss = new WebSocket.Server({ server });

// ---------- Состояние ----------
let nextId = 1;
const players = new Map(); // id -> { name, pos, yaw, ws }
const actions = [];        // [{op:'place'|'remove', x, y, z, type?}]

function broadcast(msg, excludeId = null) {
    const data = JSON.stringify(msg);
    for (const [id, p] of players) {
        if (id === excludeId) continue;
        if (p.ws.readyState === WebSocket.OPEN) p.ws.send(data);
    }
}

function stateSnapshot() {
    const playersState = {};
    for (const [id, p] of players) {
        playersState[id] = { name: p.name, pos: p.pos, yaw: p.yaw };
    }
    return { players: playersState, actions };
}

// ---------- Подключения ----------
wss.on('connection', (ws) => {
    let myId = null;

    ws.on('message', (raw) => {
        let msg;
        try { msg = JSON.parse(raw); } catch { return; }

        if (msg.type === 'join') {
            myId = nextId++;
            const name = String(msg.name || 'Player').slice(0, 16);
            players.set(myId, { name, pos: [0, 3, 0], yaw: 0, ws });
            console.log(`[+] ${name} (id=${myId}); онлайн: ${players.size}`);

            ws.send(JSON.stringify({ type: 'welcome', id: myId, state: stateSnapshot() }));
            broadcast({ type: 'player_joined', id: myId, name, pos: [0, 3, 0], yaw: 0 }, myId);
            return;
        }

        if (myId === null) return;
        const me = players.get(myId);
        if (!me) return;

        if (msg.type === 'move') {
            me.pos = Array.isArray(msg.pos) ? msg.pos : me.pos;
            me.yaw = typeof msg.yaw === 'number' ? msg.yaw : me.yaw;
            broadcast({ type: 'player_moved', id: myId, pos: me.pos, yaw: me.yaw }, myId);
        }
        else if (msg.type === 'place_block') {
            const act = { op: 'place', x: msg.x|0, y: msg.y|0, z: msg.z|0, type: msg.blockType|0 };
            actions.push(act);
            broadcast({ type: 'block_placed', ...act }, myId);
        }
        else if (msg.type === 'remove_block') {
            const act = { op: 'remove', x: msg.x|0, y: msg.y|0, z: msg.z|0 };
            actions.push(act);
            broadcast({ type: 'block_removed', ...act }, myId);
        }
        else if (msg.type === 'chat') {
            broadcast({ type: 'chat', id: myId, name: me.name, text: String(msg.text || '').slice(0, 200) });
        }
    });

    ws.on('close', () => {
        if (myId === null) return;
        const p = players.get(myId);
        players.delete(myId);
        console.log(`[-] ${p?.name} (id=${myId}); онлайн: ${players.size}`);
        broadcast({ type: 'player_left', id: myId });
    });
});

server.listen(PORT, () => {
    console.log(`TestCraft server running on http://localhost:${PORT}`);
});
