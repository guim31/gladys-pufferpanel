// A minimal Minecraft Server List Ping (1.7+) responder: what the panel
// queries for the players of a "minecraft" server (tools/setup-real-panel.sh).
import net from 'node:net';
const status = JSON.stringify({
  version: { name: '1.21.4', protocol: 769 },
  players: {
    max: 20,
    online: 2,
    sample: [
      { name: 'Steve', id: '00000000-0000-4000-8000-000000000001' },
      { name: 'Alex', id: '00000000-0000-4000-8000-000000000002' },
    ],
  },
  description: { text: 'Test' },
});
const varint = (n) => {
  const out = [];
  do {
    let b = n & 0x7f;
    n >>>= 7;
    if (n) b |= 0x80;
    out.push(b);
  } while (n);
  return Buffer.from(out);
};
const readVarint = (buf, off) => {
  let n = 0,
    shift = 0,
    b;
  do {
    if (off >= buf.length) return null;
    b = buf[off++];
    n |= (b & 0x7f) << shift;
    shift += 7;
  } while (b & 0x80);
  return [n, off];
};
const packet = (id, payload) => {
  const body = Buffer.concat([varint(id), payload]);
  return Buffer.concat([varint(body.length), body]);
};
net
  .createServer((sock) => {
    let buf = Buffer.alloc(0);
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        const r = readVarint(buf, 0);
        if (!r) return;
        const [len, off] = r;
        if (buf.length < off + len) return;
        const body = buf.subarray(off, off + len);
        buf = buf.subarray(off + len);
        const [id, p] = readVarint(body, 0);
        if (id === 0 && body.length === 1) {
          const s = Buffer.from(status);
          sock.write(packet(0, Buffer.concat([varint(s.length), s])));
        } else if (id === 1) {
          sock.write(packet(1, body.subarray(p)));
        }
      }
    });
    sock.on('error', () => {});
  })
  .listen(25565, () => console.log('SLP on 25565'));
