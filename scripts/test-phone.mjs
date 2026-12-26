// Run with scripts/phone.mjs on loopback and CHROME_PATH set to a sandboxed Chrome.
import assert from 'node:assert/strict'
import { withControllerTest, waitFor } from '../../sdk/testing/index.mjs'

await withControllerTest({}, async (browser) => {
  const game = await browser.openPage('http://127.0.0.1:4174/')
  const click = (selector) => game.evaluate(`document.querySelector('${selector}').click()`)
  const scene = 'window.__ccaGame?.scene.keys.RacingScene'
  const read = () => game.evaluate(`(() => {
    const s = ${scene}
    return { x: s.player.x, speed: s.speed, distance: s.distance, ...s.opts.wheel }
  })()`)
  const neutral = async () => {
    const { steer, gas, brake } = await read()
    assert.deepEqual([steer, gas, brake], [0, 0, 0])
  }

  await game.waitFor('!!document.querySelector(".phone-entry")')
  await click('.phone-entry')
  await game.waitFor('!!document.querySelector("dialog[open]")')
  assert.equal(await game.evaluate(`performance.getEntriesByType("resource").some(r => r.name.includes("/sdk/") || r.name.includes("/relay/"))`), false)
  await click('dialog .green')
  const url = await game.waitFor('document.querySelector("dialog a")?.href')
  assert.equal(new URL(url).origin, 'http://127.0.0.1:4175')
  const phone = await browser.openPhone(url, { name: 'Racer', orientation: 'landscape' })
  const { playerId } = await phone.ready()
  const control = (id) => waitFor(async () => (await phone.controls()).some(c => c.id === id))
  const tap = async (id) => { await control(id); await phone.tap(id) }

  try {
    await tap('level')
    await tap('play')
    await control('wheel')
    await game.waitFor(`${scene}?.state === 'playing'`, { timeoutMs: 40000 })
    const start = await read()
    await phone.slide('trigger.right', 1)
    await phone.stick(0.2, 0)
    const drive = await waitFor(async () => {
      const s = await read()
      return s.gas === 1 && s.steer > 0 && s.steer < 0.2 && s.x > start.x && s.speed > 310 && s
    })
    assert.ok(Object.values(drive).every(Number.isFinite))
    console.log('Steering with gas', start, drive)
    await phone.release('trigger.right')
    await phone.slide('trigger.left', 1)
    await waitFor(async () => { const s = await read(); return s.brake === 1 && s.speed < drive.speed })
    await phone.disconnect()
    await game.waitFor(`${scene}.scene.isPaused()`)
    await neutral()
    const paused = await read()
    await phone.release()
    assert.equal((await phone.reconnect()).playerId, playerId)
    await control('resume')
    assert.deepEqual(await read(), paused)
    await tap('resume')
    await waitFor(async () => (await read()).distance > paused.distance)
    await neutral()
    await tap('face.north')
    await tap('restart')
    await game.waitFor(`${scene}.state === 'countdown' && ${scene}.distance === 0`)
    await neutral()
    assert.equal(await game.evaluate('JSON.parse(localStorage.getItem("cartoon-car-adventure-save-v1")).stats.runs'), 2)
    await tap('menu.start')
    await tap('home')
    await tap('endless')
    await game.waitFor(`${scene}?.opts.level === null`)
    assert.deepEqual(game.errors(), [])
    assert.deepEqual(phone.errors(), [])
    console.log('Brake, reserved P1, pause, resume, restart and Endless passed')
  } finally {
    await game.send('Page.reload')
    await waitFor(async () => {
      try {
        await fetch('http://127.0.0.1:4175/join', { method: 'HEAD' })
        return false
      } catch {
        return true
      }
    }, { message: 'The room stayed open after reload' })
  }
})
