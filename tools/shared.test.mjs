import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { _electron as electron } from 'playwright-core'

const old = 'v1.0.0'
const modern = 'v1.7.0'
const key = 'dooramp95.settings.v1'
const season = 'dooramp95.season.v1.0'
const mouse = [[-1,-1,-1,-1,0,1,3,4,2,-1], Array(10).fill(-1)]

async function run(profile, fn) {
  const packaged = process.env.CHECK_PACKAGED === '1'
  const app = await electron.launch({
    ...(packaged ? {
      executablePath: resolve("dist/win-unpacked/Dooramp '95 Launcher.exe"),
      args: ['--user-data-dir=' + profile]
    } : { args: ['.'] }),
    env: { ...process.env, DOORAMP_TEST_PROFILE: profile },
    timeout: 30000
  })
  try {
    // Ignore the temporary same-origin document used to migrate old preferences.
    const isHome = page => page.url().endsWith('/ui/index.html')
    const home = app.windows().find(isHome) || await app.waitForEvent('window', {
      predicate: async page => {
        try { await page.waitForURL('**/ui/index.html', {timeout:12000}); return true }
        catch { return false }
      }, timeout:20000
    })
    home.setDefaultTimeout(12000)
    await home.waitForSelector('#play:enabled')
    const send = async (action, id) => {
      const result = await home.evaluate(([a, v]) => window.launcher.command(a, v), [action, id])
      assert.equal(result.error, undefined)
      return result.data
    }
    const launch = async id => {
      const [game] = await Promise.all([app.waitForEvent('window', {timeout: 15000}), send('play', id)])
      game.setDefaultTimeout(12000)
      await game.waitForSelector('canvas[data-screen]')
      return game
    }
    const close = async game => {
      await game.close()
      await home.waitForFunction(() => document.visibilityState === 'visible')
    }
    await fn({ app, send, launch, close })
  } finally { await app.close() }
}

const readPrefs = game => game.evaluate(k => JSON.parse(localStorage.getItem(k)), key)
const readSeason = game => game.evaluate(k => localStorage.getItem(k), season)
const markSeason = (game, id) => game.evaluate(([k, v]) => localStorage.setItem(k, v), [season, id])

test('import the last selected build, share settings before startup, preserve season slots and reset preferences', async () => {
  mkdirSync('.cache', {recursive: true})
  const profile = mkdtempSync(resolve('.cache/shared-settings-'))
  const file = join(profile, 'game-settings.json')

  await run(profile, async ({launch, close}) => {
    const a = await launch(old)
    await a.keyboard.press('m')
    await a.keyboard.press('m')
    assert.equal((await readPrefs(a)).mute, false)
    await markSeason(a, old)
    await close(a)

    const b = await launch(modern)
    assert.equal(await readSeason(b), null)
    await markSeason(b, modern)
    await b.keyboard.press('m')
    assert.equal((await readPrefs(b)).mute, true)
    await b.evaluate(([k, buttons]) => {
      const prefs = JSON.parse(localStorage.getItem(k))
      prefs.touchSize = 'large'
      prefs.bindings.mouse = buttons
      localStorage.setItem(k, JSON.stringify(prefs))
    }, [key, mouse])
    await close(b)
  })

  // Recreate an Alpha 4 profile. Only the two game partitions hold settings.
  assert.equal(JSON.parse(readFileSync(join(profile, 'launcher.json'), 'utf8')).selected, modern)
  assert.ok(existsSync(file))
  renameSync(file, file + '.before-migration')

  await run(profile, async ({launch, close}) => {
    // Go directly to a different game. Its stale, unmuted settings must lose.
    const a = await launch(old)
    assert.equal((await readPrefs(a)).mute, true)
    assert.equal(await readSeason(a), old)
    // This saves the older schema. Close immediately, before any polling timer.
    await a.keyboard.press('m')
    await close(a)
  })
  assert.ok(existsSync(file))

  await run(profile, async ({app, send, launch, close}) => {
    const b = await launch(modern)
    assert.equal(await readSeason(b), modern)
    assert.equal((await readPrefs(b)).mute, false)
    // The game uses its in-memory options to toggle and persist, so this also
    // validates that settings were imported before the game initialized.
    await b.keyboard.press('m')
    const prefs = await readPrefs(b)
    assert.equal(prefs.mute, true)
    assert.equal(prefs.touchSize, 'large')
    assert.deepEqual(prefs.bindings.mouse, mouse)
    await close(b)

    const a = await launch(old)
    assert.equal((await readPrefs(a)).mute, true)
    assert.equal(await readSeason(a), old)
    await close(a)

    await app.evaluate(({dialog}) => {
      dialog.showMessageBox = async () => ({response: 1, checkboxChecked: false})
    })
    await send('reset', old)
  })

  await run(profile, async ({launch, close}) => {
    for (const id of [modern, old]) {
      const game = await launch(id)
      assert.equal(await readSeason(game), id)
      const reset = await readPrefs(game)
      assert.equal(reset?.mute ?? false, false)
      if (id === modern) assert.equal(reset?.touchSize ?? 'medium', 'medium')
      await close(game)
    }
  })
})
