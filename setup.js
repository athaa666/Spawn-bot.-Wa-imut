#!/usr/bin/env node
/**
 * ╔══════════════════════════════════╗
 * ║   S-PAWN BOT - AUTO SETUP v2.0  ║
 * ║   Works on: Termux, Linux, VPS  ║
 * ╚══════════════════════════════════╝
 * 
 * Run: node setup.js
 */

import { execSync, exec } from 'child_process'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import readline from 'readline'
import os from 'os'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// ─── DETECT PLATFORM ─────────────────────────────────────────────────────────
const isTermux = process.env.PREFIX?.includes('com.termux') || fs.existsSync('/data/data/com.termux')
const isLinux  = os.platform() === 'linux'
const isMac    = os.platform() === 'darwin'
const isWin    = os.platform() === 'win32'

// ─── COLORS ──────────────────────────────────────────────────────────────────
const c = {
  red:    (s) => `\x1b[31m${s}\x1b[0m`,
  green:  (s) => `\x1b[32m${s}\x1b[0m`,
  yellow: (s) => `\x1b[33m${s}\x1b[0m`,
  cyan:   (s) => `\x1b[36m${s}\x1b[0m`,
  bold:   (s) => `\x1b[1m${s}\x1b[0m`,
  dim:    (s) => `\x1b[2m${s}\x1b[0m`,
}

// ─── BANNER ──────────────────────────────────────────────────────────────────
console.clear()
console.log(c.red(`
╔═══════════════════════════════════════╗
║                                       ║
║   ███████╗    ██████╗  █████╗ ██╗    ║
║   ██╔════╝    ██╔══██╗██╔══██╗██║    ║
║   ███████╗    ██████╔╝███████║██║    ║
║   ╚════██║    ██╔═══╝ ██╔══██║██║    ║
║   ███████║    ██║     ██║  ██║██║    ║
║   ╚══════╝    ╚═╝     ╚═╝  ╚═╝╚═╝    ║
║                                       ║
║     S-PAWN BOT - AUTO SETUP v2.0      ║
║     666 ─ AI Edition                  ║
╚═══════════════════════════════════════╝
`))

const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
const ask = (q) => new Promise(r => rl.question(q, r))

function run(cmd, label = '') {
  try {
    if (label) process.stdout.write(c.dim(`  ${label}... `))
    execSync(cmd, { stdio: 'pipe' })
    if (label) console.log(c.green('✓'))
    return true
  } catch (e) {
    if (label) console.log(c.red('✗'))
    return false
  }
}

function checkCmd(cmd) {
  try { execSync(`which ${cmd}`, { stdio: 'pipe' }); return true }
  catch { return false }
}

// ─── DETECT NODE VERSION ─────────────────────────────────────────────────────
function checkNode() {
  const ver = process.version
  const major = parseInt(ver.slice(1))
  if (major < 18) {
    console.log(c.red(`\n❌ Node.js ${ver} terlalu lama! Butuh v18+`))
    if (isTermux) {
      console.log(c.yellow('   Jalankan: pkg install nodejs-lts'))
    }
    process.exit(1)
  }
  console.log(c.green(`  ✓ Node.js ${ver}`))
}

// ─── INSTALL FFMPEG ──────────────────────────────────────────────────────────
async function installFfmpeg() {
  if (checkCmd('ffmpeg')) {
    console.log(c.green('  ✓ ffmpeg sudah terinstall'))
    return
  }

  console.log(c.yellow('\n  ⚠ ffmpeg tidak ditemukan, mencoba install...'))

  if (isTermux) {
    run('pkg install ffmpeg -y', 'Install ffmpeg (Termux)')
  } else if (isMac) {
    if (checkCmd('brew')) run('brew install ffmpeg', 'Install ffmpeg (Homebrew)')
    else console.log(c.red('  ✗ Install Homebrew dulu: https://brew.sh'))
  } else if (isLinux) {
    if (run('apt-get install ffmpeg -y 2>/dev/null', 'Install ffmpeg (apt)')) return
    if (run('yum install ffmpeg -y 2>/dev/null', 'Install ffmpeg (yum)')) return
    console.log(c.red('  ✗ Gagal auto-install ffmpeg, install manual'))
  } else if (isWin) {
    console.log(c.yellow('  → Windows: Download ffmpeg dari https://ffmpeg.org/download.html'))
    console.log(c.yellow('  → Extract dan tambahkan ke PATH'))
  }
}

// ─── SETUP FOLDERS & FILES ───────────────────────────────────────────────────
function setupFolders() {
  const dirs = ['./database', './sessions', './tmp']
  const files = {
    './database/user.json': '{}',
    './database/aimode.json': '{}',
    './database/history.json': '{}',
  }

  dirs.forEach(d => {
    if (!fs.existsSync(d)) {
      fs.mkdirSync(d, { recursive: true })
      console.log(c.green(`  ✓ Folder ${d} dibuat`))
    }
  })

  Object.entries(files).forEach(([f, def]) => {
    if (!fs.existsSync(f)) {
      fs.writeFileSync(f, def)
      console.log(c.green(`  ✓ File ${f} dibuat`))
    }
  })
}

// ─── GENERATE .ENV CONFIG ────────────────────────────────────────────────────
async function setupConfig() {
  if (fs.existsSync('./.env')) {
    const overwrite = await ask(c.yellow('\n  .env sudah ada. Overwrite? (y/N): '))
    if (overwrite.toLowerCase() !== 'y') return
  }

  console.log(c.cyan('\n  📋 Setup konfigurasi bot\n'))

  const number = await ask(c.cyan('  Nomor WhatsApp (628xxx): '))
  const aiApi   = await ask(c.cyan('  AI API (Enter = default): ')) || 'https://sati-chatbot.vercel.app/api/groq'
  const aiModel = await ask(c.cyan('  AI Model (Enter = default): ')) || 'openai/gpt-oss-120b'
  const defLimit = await ask(c.cyan('  Default limit per user (Enter = 50): ')) || '50'
  const groupOnly = await ask(c.cyan('  Grup only? y/N (Enter = y): ')) || 'y'

  const env = `# S-PAWN BOT CONFIG
# Generated by setup.js

WA_NUMBER=${number.trim()}
AI_API=${aiApi.trim()}
AI_MODEL=${aiModel.trim()}
DEFAULT_LIMIT=${defLimit.trim()}
GROUP_ONLY=${groupOnly.toLowerCase() === 'n' ? 'false' : 'true'}
`
  fs.writeFileSync('./.env', env)
  console.log(c.green('\n  ✓ .env tersimpan!'))
}

// ─── INSTALL NPM DEPS ────────────────────────────────────────────────────────
async function installDeps() {
  console.log(c.cyan('\n  📦 Install dependencies...\n'))

  if (!fs.existsSync('./node_modules')) {
    const ok = run('npm install --prefer-offline 2>&1', 'npm install')
    if (!ok) {
      console.log(c.yellow('  Mencoba ulang dengan --legacy-peer-deps...'))
      run('npm install --legacy-peer-deps', 'npm install (legacy)')
    }
  } else {
    console.log(c.green('  ✓ node_modules sudah ada'))
  }
}

// ─── INSTALL PM2 ─────────────────────────────────────────────────────────────
async function setupPm2() {
  const want = await ask(c.cyan('\n  Install PM2 biar bot tetap nyala? (Y/n): '))
  if (want.toLowerCase() === 'n') return

  if (checkCmd('pm2')) {
    console.log(c.green('  ✓ PM2 sudah terinstall'))
  } else {
    run('npm install -g pm2', 'Install PM2 global')
  }

  const wantStart = await ask(c.cyan('  Jalankan bot dengan PM2 sekarang? (Y/n): '))
  if (wantStart.toLowerCase() !== 'n') {
    execSync('pm2 start Index.js --name spawnbot', { stdio: 'inherit' })
    execSync('pm2 save', { stdio: 'pipe' })
    console.log(c.green('\n  ✓ Bot berjalan dengan PM2!'))
    console.log(c.dim('  pm2 logs spawnbot  → lihat log'))
    console.log(c.dim('  pm2 stop spawnbot  → stop bot'))
  }
}

// ─── SHOW SUMMARY ────────────────────────────────────────────────────────────
function showSummary() {
  console.log(c.red(`
╔═══════════════════════════════════════╗
║        SETUP SELESAI! 🔥              ║
╠═══════════════════════════════════════╣
║                                       ║
║  Jalankan bot:                        ║
║    node Index.js                      ║
║                                       ║
║  Atau dengan PM2:                     ║
║    pm2 start Index.js --name spawn    ║
║    pm2 logs spawnbot                  ║
║                                       ║
║  Command di WA:                       ║
║    .daftar NamaLo, 20                 ║
║    .ai siapa presiden Indonesia?      ║
║    .menu                              ║
║                                       ║
║  S-PAWN 666 - AI Edition v2.0  🦇    ║
╚═══════════════════════════════════════╝
`))
}

// ─── MAIN ────────────────────────────────────────────────────────────────────
async function main() {
  const platform = isTermux ? 'Termux' : isMac ? 'macOS' : isWin ? 'Windows' : 'Linux'
  console.log(c.cyan(`  Platform: ${c.bold(platform)}\n`))

  console.log(c.bold('  [1/5] Cek Node.js'))
  checkNode()

  console.log(c.bold('\n  [2/5] Cek & Install ffmpeg'))
  await installFfmpeg()

  console.log(c.bold('\n  [3/5] Buat folder & file database'))
  setupFolders()

  console.log(c.bold('\n  [4/5] Konfigurasi bot'))
  await setupConfig()

  console.log(c.bold('\n  [5/5] Install npm packages'))
  await installDeps()

  await setupPm2()

  rl.close()
  showSummary()
}

main().catch(err => {
  console.error(c.red('\n❌ Setup error:'), err.message)
  process.exit(1)
})
