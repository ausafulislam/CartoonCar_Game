export type PhoneStatus = 'idle' | 'opening' | 'scan' | 'paired' | 'away' | 'failed'
type Action = [id: string, label: string, run: () => void]
type Roster = ReadonlyMap<string, { id: string; connected: boolean }> & { online: boolean }
type PhoneEvent = { playerId: string; event: string; payload?: { id: string; key: string } }
type Input = { axes: number[]; buttons: number[] }

const seat = { playerLabel: 'P1 PHONE', playerColor: '#25dfc4' }
const wheel = {
  ...seat, kind: 'gamepad', title: 'Cartoon Car Adventure', modes: ['wheel'],
  faceLabels: { 'face.south': 'GAS', 'face.east': 'BRAKE', 'face.west': 'SOUND', 'face.north': 'PAUSE' },
  instruments: { lcd: ['P1 PHONE', 'CARTOON CAR', 'START TO PAUSE'] },
}

export class PhoneDriver {
  input = { steer: 0, gas: 0, brake: 0 }
  invite?: { url: string; svg: string; code?: string }
  pause?: () => void
  private sound?: () => void
  private actions: Action[] = []
  private screen = ''
  private revision = 0
  private send?: () => void
  private session?: AbortController
  private changed: (status: PhoneStatus) => void
  private view: object = {}
  private pressed = false

  constructor(changed: (status: PhoneStatus) => void) {
    this.changed = changed
  }

  private release() {
    this.input.steer = this.input.gas = this.input.brake = 0
    this.pressed = false
  }

  // React refreshes callbacks on render. Only send a view when the choices change.
  menu(text: string, choices: (Action | false)[], sub = '') {
    const actions = choices.filter((item): item is Action => !!item)
    this.pause = undefined
    this.actions = actions
    const screen = JSON.stringify([text, sub, actions.map(([key, label]) => [key, label])])
    if (this.screen === screen) return
    this.screen = screen
    this.release()
    const id = String(++this.revision)
    this.view = {
      ...seat, kind: 'surface',
      surface: {
        v: 1, id, root: { type: 'column', children: [
          { type: 'lcd', title: 'CARTOON CAR  /  P1 PHONE', text, sub },
          ...(actions.length ? [{
            type: 'keys', shape: 'tile', columns: actions.length,
            keys: actions.map(([key, label], index) => ({
              id: key, label, event: 'choose', payload: { id, key },
              color: index === 0 ? seat.playerColor : '#81caff',
            })),
          }] : []),
        ] },
      },
    }
    this.send?.()
  }

  drive(pause: () => void, sound: () => void) {
    this.pause = pause
    this.sound = sound
    if (this.screen === 'drive') return
    this.screen = 'drive'
    this.actions = []
    this.view = wheel
    this.send?.()
  }

  private read({ axes, buttons }: Input) {
    if (!this.pause || document.hidden) return
    const button = (i: number) => Number.isFinite(buttons[i]) ? Math.min(1, Math.max(0, buttons[i])) : 0
    const turn = axes[0]
    // Keep fine adjustments near centre without losing full lock at either end.
    const x = Number.isFinite(turn) ? Math.max(-1, Math.min(1, turn)) : 0
    const trim = (button(5) - button(4)) * 0.15
    this.input.steer = Math.abs(x) < 0.03 ? trim : x * (0.4 + 0.6 * Math.abs(x))
    this.input.gas = Math.max(button(7), button(0))
    this.input.brake = Math.max(button(6), button(1))
    const pause = buttons[9] || buttons[3]
    const sound = buttons[8] || buttons[2]
    if (!this.pressed && pause) this.pause()
    else if (!this.pressed && sound) this.sound?.()
    this.pressed = !!(pause || sound)
  }

  disconnect = (status: PhoneStatus = 'idle') => {
    this.session?.abort()
    this.session = this.invite = this.send = undefined
    this.release()
    this.changed(status)
  }

  async connect() {
    if (this.session) return
    const session = this.session = new AbortController()
    const { signal } = session
    this.changed('opening')
    try {
      if (location.origin !== 'http://127.0.0.1:4174') throw new Error('Use the local phone preview')
      const path = '/sdk/src/relay-host.mjs'
      const { createRoom, trackPlayers } = await import(/* @vite-ignore */ path)
      if (signal.aborted) return
      const room = await createRoom({
        relay: location.origin, maxPlayers: 1, peer: false, localControllers: false,
        game: { id: 'cartoon-car', name: 'Cartoon Car Adventure' },
      })
      if (signal.aborted) return room.close()

      this.invite = { url: room.joinURL, svg: room.qrSVG, code: room.joinCode }
      let player: string | undefined
      let paired = false
      let timeout: number | undefined
      const fail = () => {
        if (signal.aborted) return
        if (paired) this.pause?.()
        this.disconnect('failed')
      }
      const ready = (id: string) => paired && id === player && room.players.get(id)?.connected
      this.send = () => { if (player && ready(player)) room.view(player, this.view) }
      // A lost connection keeps P1. An empty roster after a reservation
      // means the seat expired and the invitation must be retired.
      const players = trackPlayers(room, {
        changed: (roster: Roster) => {
          if (signal.aborted) return
          window.clearTimeout(timeout)
          timeout = roster.online ? undefined : window.setTimeout(fail, 12000)

          const seat = roster.values().next().value
          if (!seat && roster.online) {
            if (player) return fail()
            this.changed('scan')
          } else if (!roster.online || !seat?.connected) {
            this.release()
            if (paired) this.pause?.()
            paired = false
            this.changed(player ? 'away' : 'opening')
          } else if (!paired && (!player || player === seat.id)) {
            player = seat.id
            paired = true
            this.changed('paired')
            this.send?.()
          }
        },
      })
      const off = [
        room.on('input', ({ playerId, input }: { playerId: string; input: Input }) => {
          if (ready(playerId)) this.read(input)
        }),
        room.on('event', ({ playerId, event, payload }: PhoneEvent) => {
          if (!ready(playerId)) return
          if (event === 'controller-leave') {
            this.pause?.()
            this.disconnect()
          } else if (event === 'choose' && !document.hidden && payload?.id === String(this.revision)) {
            const action = this.actions.find(([key]) => key === payload.key)
            if (action) {
              this.actions = []
              action[2]()
            }
          }
        }),
        room.on('error', ({ code }: { code?: string }) => {
          if (code || timeout === undefined) fail()
        }),
      ]
      signal.addEventListener('abort', () => {
        window.clearTimeout(timeout)
        players.close()
        off.forEach((remove) => remove())
        room.close()
      })
    } catch {
      if (!signal.aborted) this.disconnect('failed')
    }
  }
}
