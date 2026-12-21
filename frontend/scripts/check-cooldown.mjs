#!/usr/bin/env node
// Lists the packages locked in package-lock.json that were published fewer
// than N days ago: the cooldown Dependabot keeps for npm
// (.github/dependabot.yml), checked here for updates made by hand.
//
// Usage (from frontend/):
//   node scripts/check-cooldown.mjs [days] [--allow name@version ...]
// days defaults to 7. --allow accepts a young version on purpose, e.g. a
// security fix with no older fixed release; it is still listed, marked.
// Exits 1 when a version that is not allowed is younger than the cooldown.
// Needs network access to registry.npmjs.org. Not run in CI.

import { readFile } from 'node:fs/promises'

const DAY_MS = 24 * 60 * 60 * 1000
const REGISTRY = 'https://registry.npmjs.org'
const CONCURRENCY = 8

function parseArgs(argv) {
  let days = 7
  const allowed = new Set()
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--allow') {
      allowed.add(argv[++i])
    } else if (/^\d+$/.test(argv[i])) {
      days = Number(argv[i])
    } else {
      throw new Error(`unknown argument: ${argv[i]}`)
    }
  }
  return { days, allowed }
}

// name@version of every installed package in the lockfile, deduplicated
async function lockedPackages() {
  const lockUrl = new URL('../package-lock.json', import.meta.url)
  const lock = JSON.parse(await readFile(lockUrl, 'utf8'))
  const found = new Map()
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (!path || entry.link || !entry.version) continue
    const name = entry.name ?? path.slice(path.lastIndexOf('node_modules/') + 13)
    found.set(`${name}@${entry.version}`, { name, version: entry.version })
  }
  return [...found.values()]
}

async function publishTime({ name, version }) {
  const url = `${REGISTRY}/${name.replace('/', '%2F')}`
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
  const time = (await response.json()).time?.[version]
  if (!time) throw new Error(`${name}@${version}: no publish time`)
  return new Date(time)
}

async function mapLimited(items, limit, fn) {
  const results = new Array(items.length)
  let next = 0
  async function worker() {
    while (next < items.length) {
      const i = next++
      results[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: limit }, worker))
  return results
}

const { days, allowed } = parseArgs(process.argv.slice(2))
const packages = await lockedPackages()
const now = Date.now()
const times = await mapLimited(packages, CONCURRENCY, publishTime)

const young = packages
  .map((pkg, i) => ({ ...pkg, published: times[i] }))
  .filter((pkg) => now - pkg.published.getTime() < days * DAY_MS)
  .sort((a, b) => a.published - b.published)

let blocking = 0
for (const pkg of young) {
  const id = `${pkg.name}@${pkg.version}`
  const age = ((now - pkg.published.getTime()) / DAY_MS).toFixed(1)
  const mark = allowed.has(id) ? ' (allowed)' : ''
  if (!mark) blocking++
  console.log(`${id}  ${pkg.published.toISOString()}  ${age} days${mark}`)
}
console.log(
  `${packages.length} locked versions, ${young.length} younger than ` +
    `${days} days, ${young.length - blocking} of them allowed.`,
)
process.exit(blocking ? 1 : 0)
