// Local preview only. Keep the game, room creation and host token on loopback.
import { createServer } from 'node:http'
import { isIPv4 } from 'node:net'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { preview } from 'vite'

const address = process.argv[2] ?? '127.0.0.1'
if (!isIPv4(address) || !/^(127\.0\.0\.1$|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address)) {
  throw new Error('Use 127.0.0.1 or the private IPv4 address of this computer on trusted Wi-Fi.')
}
const sdk = new URL('../../sdk/', import.meta.url)
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: sdk, encoding: 'utf8' }).trim()
if (revision !== '35e3a4132e9a8eced61333e1b179463ba9e55c09') throw new Error('Expected ../sdk at v0.40.5')
const { ControllerHost, serveControllerAssets } = await import(new URL('adapters/node-host.mjs', sdk))
const license = await readFile(new URL('LICENSE.md', sdk))
const gameOrigin = 'http://127.0.0.1:4174'
const phoneOrigin = `http://${address}:4175`

async function assets(req, res) {
  const path = new URL(req.url, phoneOrigin).pathname
  if (path === '/sdk/LICENSE.md') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end(license)
  } else if (path === '/sdk/web/telemetry.mjs') {
    // No install identifier, usage counts or events endpoint for this game.
    res.writeHead(200, { 'Content-Type': 'text/javascript' }).end('export function track() {}')
  } else if (!await serveControllerAssets(req, res)) {
    res.writeHead(404).end()
  }
}

async function openRoom(res) {
  // A second tab cannot replace an active driver. The port is held until end.
  const server = createServer((req, reply) => {
    assets(req, reply).catch(() => reply.destroy())
  })
  server.listen(4175, address)
  await once(server, 'listening')
  const host = new ControllerHost({
    server, origin: phoneOrigin, allowedOrigins: [gameOrigin], maxPlayers: 1,
    game: { id: 'cartoon-car', name: 'Cartoon Car Adventure', controls: {} },
  })
  function end() {
    clearInterval(timer)
    server.close()
    for (const id of host.players.keys()) host.remove(id)
    void host.close()
  }
  // Allow a short host reconnect, then reap abandoned tabs and failed handshakes.
  let lastSeen = Date.now()
  const timer = setInterval(() => {
    if (host.hosts.size) lastSeen = Date.now()
    if (Date.now() - lastSeen > 20000 || Date.now() >= host.expires) end()
  }, 1000)
  host.on('command', ({ command }) => { if (command === 'end') end() })
  try {
    const { room, endpoint, hostToken, joinURL } = host.credentials()
    const qrSVG = await host.qrSVG()
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify({ room, endpoint, hostToken, joinURL, qrSVG, expires: new Date(host.expires) }))
  } catch (error) {
    end()
    throw error
  }
}

await preview({
  configFile: false,
  build: { outDir: 'dist-phone' },
  preview: { host: '127.0.0.1', port: 4174, strictPort: true, cors: false },
  plugins: [{
    name: 'local-wheel',
    configurePreviewServer({ middlewares }) {
      middlewares.use((req, res, next) => {
        if (req.url === '/relay/api/rooms') {
          if (req.method !== 'POST' || req.headers.origin !== gameOrigin || req.headers.host !== '127.0.0.1:4174') {
            return res.writeHead(403).end()
          }
          openRoom(res).catch(() => res.writeHead(503).end())
        } else if (req.url.startsWith('/sdk/')) {
          assets(req, res).catch(() => res.destroy())
        } else next()
      })
    },
  }],
})
console.log(`Open ${gameOrigin} on the computer. Phone play uses ${phoneOrigin} after Connect.`)
