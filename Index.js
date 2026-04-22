import chalk from 'chalk'
import axios from 'axios'
import pino from 'pino'
import fs from 'fs'
import {
  default as makeWASocket,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  Browsers,
  downloadContentFromMessage,
  DisconnectReason
} from 'baileys'
import readline from 'readline'
import { exec, execSync } from 'child_process'
import os from 'os'
import path from 'path'
import { fileURLToPath } from 'url'
import { createRequire } from 'module'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const require = createRequire(import.meta.url)

// Coba import boxen kalau ada, kalau tidak ya skip (opsional)
let boxen
try {
  boxen = (await import('boxen')).default
} catch {
  boxen = (str) => str
}

// Buat folder
if (!fs.existsSync('./database')) fs.mkdirSync('./database')
if (!fs.existsSync('./database/user.json')) {
  fs.writeFileSync('./database/user.json', JSON.stringify({}, null, 2))
}

console.clear()
console.log(chalk.magentaBright(boxen(`
  ███████╗██████╗  █████╗ ██╗    ██╗███╗   ██╗
  ██╔════╝██╔══██╗██╔══██╗██║    ██║████╗  ██║
  ███████╗██████╔╝███████║██║ █╗ ██║██╔██╗ ██║
  ╚════██║██╔═══╝ ██╔══██║██║███╗██║██║╚██╗██║
  ███████║██║     ██║  ██║╚███╔███╔╝██║ ╚████║
  ╚══════╝╚═╝     ╚═╝  ╚═╝ ╚══╝╚══╝ ╚═╝  ╚═══╝
  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
         S-PAWN BOT - MODERN EDITION
         WhatsApp Bot by S-pawn Team
`, { padding: 1, borderColor: 'magenta', borderStyle: 'round' })))

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
})

function askNumber() {
  return new Promise(resolve => {
    console.log(chalk.cyan(`
╭──❏ 「 PAIRING MODE 」
┃
┃ Masukkan nomor WhatsApp dengan format:
┃ Contoh : 628123456789
┃
╰──────────────❏
`))
    rl.question(chalk.yellow('📱 Nomor : '), number => {
      resolve(number)
    })
  })
}

// Helper database
const getDB = () => JSON.parse(fs.readFileSync('./database/user.json'))
const saveDB = (data) => fs.writeFileSync('./database/user.json', JSON.stringify(data, null, 2))

// Fungsi utama start bot
async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState('./sessions')
  const { version } = await fetchLatestBaileysVersion()

  const sock = makeWASocket({
    auth: state,
    version,
    logger: pino({ level: 'silent' }),
    browser: Browsers.ubuntu('Edge'),
    markOnlineOnConnect: true,
    syncFullHistory: false,
    generateHighQualityLinkPreview: true
  })

  // Pairing jika belum terdaftar
  if (!sock.authState.creds.registered) {
    setTimeout(async () => {
      try {
        const number = await askNumber()
        let code = await sock.requestPairingCode(number)
        code = code?.match(/.{1,4}/g)?.join('-')
        console.log(chalk.black(chalk.bgGreen(' PAIRING CODE ')), chalk.white(code))
      } catch (err) {
        console.log(chalk.red('❌ Gagal pairing'))
        process.exit(1)
      }
    }, 3000)
  }

  // Event pesan masuk
  sock.ev.on('messages.upsert', async (m) => {
    const msg = m.messages[0]
    if (!msg.message) return
    const jid = msg.key.remoteJid
    // Hanya grup (hapus baris berikut jika ingin private juga)
    if (!jid.endsWith('@g.us')) return

    await sock.sendPresenceUpdate('composing', jid)
    await new Promise(r => setTimeout(r, 600))

    let text = msg.message.conversation || msg.message.extendedTextMessage?.text
    if (!text) return

    const user = msg.key.participant || msg.key.remoteJid
    const db = getDB()

    // ---------- REGISTER ----------
    if (/^(\.register|\.daftar)/i.test(text)) {
      if (db[user]) {
        return sock.sendMessage(jid, { text: '✅ Kamu sudah terdaftar.' }, { quoted: msg })
      }
      const input = text.replace(/^(\.register|\.daftar)/i, '').trim()
      let nama, umur
      if (input.includes(',')) [nama, umur] = input.split(',')
      else if (input.includes('.')) [nama, umur] = input.split('.')
      else if (input.includes('|')) [nama, umur] = input.split('|')
      if (!nama || !umur) {
        return sock.sendMessage(jid, { text: '❌ Format salah\nContoh: .daftar S-pawn, 20' }, { quoted: msg })
      }
      nama = nama.trim()
      umur = umur.trim()
      const tanggal = new Date().toLocaleDateString('id-ID')
      db[user] = {
        nama, umur, id: user,
        money: 50000, saldo: 0, limit: 50, tiket: 0, score: 0,
        stamina: 100, hp: 100, level: 0, xp: 0, tanggal
      }
      saveDB(db)
      const success = `╭──❏ REGISTRASI BERHASIL\n┃\n┣ Nama : ${nama}\n┣ Umur : ${umur}\n┣ Bonus: 50.000 Money, 50 Limit\n╰──────────────❏`
      const qrisPath = path.join(__dirname, '1000693386.jpg')
      let img = fs.existsSync(qrisPath) ? fs.readFileSync(qrisPath) : { url: "https://image2url.com/r2/default/images/1773566617514-a9496ea4-0022-4d50-8410-ea3a79a4e262.jpg" }
      return sock.sendMessage(jid, { image: img, caption: success }, { quoted: msg })
    }

    // Cek terdaftar untuk command lain (kecuali daftar)
    if (!db[user] && !text.startsWith('.daftar') && !text.startsWith('.register')) {
      return sock.sendMessage(jid, { text: '❌ Kamu belum daftar! Ketik .daftar Nama, Umur' }, { quoted: msg })
    }

    if (text === '.tes') {
      return sock.sendMessage(jid, { text: '✅ S-pawn Bot aktif!' }, { quoted: msg })
    }

    if (!text.startsWith('.')) return

    // ---------- STICKER ----------
    if (/^\.(stiker|sticker|s)$/i.test(text)) {
      await sock.sendMessage(jid, { react: { text: "🕑", key: msg.key } })
      let quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage
      let mime = quoted?.imageMessage?.mimetype || msg.message?.imageMessage?.mimetype
      if (!mime) return sock.sendMessage(jid, { text: "Reply foto dengan .s" }, { quoted: msg })
      if (db[user].limit < 1) return sock.sendMessage(jid, { text: "Limit habis" }, { quoted: msg })
      db[user].limit -= 1
      saveDB(db)
      try {
        let media = quoted ? await downloadContentFromMessage(quoted.imageMessage, 'image') : await downloadContentFromMessage(msg.message.imageMessage, 'image')
        let buffer = Buffer.from([])
        for await (const chunk of media) buffer = Buffer.concat([buffer, chunk])
        const inputPath = `./tmp_${Date.now()}.jpg`
        const outputPath = `./tmp_${Date.now()}.webp`
        fs.writeFileSync(inputPath, buffer)
        await new Promise((resolve, reject) => {
          exec(`ffmpeg -i ${inputPath} -vf "scale=512:512:force_original_aspect_ratio=increase" ${outputPath}`, (err) => err ? reject(err) : resolve())
        })
        await sock.sendMessage(jid, { sticker: fs.readFileSync(outputPath) }, { quoted: msg })
        fs.unlinkSync(inputPath); fs.unlinkSync(outputPath)
        await sock.sendMessage(jid, { react: { text: "✅", key: msg.key } })
      } catch { sock.sendMessage(jid, { text: "Gagal buat stiker" }, { quoted: msg }) }
    }

    // ---------- TO IMG ----------
    if (text === '.toimg') {
      await sock.sendMessage(jid, { react: { text: "🕑", key: msg.key } })
      let quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage
      if (!quoted?.stickerMessage) return sock.sendMessage(jid, { text: "Reply stiker" }, { quoted: msg })
      try {
        const stream = await downloadContentFromMessage(quoted.stickerMessage, 'sticker')
        let buffer = Buffer.from([])
        for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk])
        const webpPath = `./tmp_${Date.now()}.webp`
        const pngPath = `./tmp_${Date.now()}.png`
        fs.writeFileSync(webpPath, buffer)
        await new Promise((resolve, reject) => exec(`ffmpeg -i ${webpPath} ${pngPath}`, (err) => err ? reject(err) : resolve()))
        await sock.sendMessage(jid, { image: fs.readFileSync(pngPath), caption: "Converted" }, { quoted: msg })
        fs.unlinkSync(webpPath); fs.unlinkSync(pngPath)
        await sock.sendMessage(jid, { react: { text: "✅", key: msg.key } })
      } catch { sock.sendMessage(jid, { text: "Gagal convert" }, { quoted: msg }) }
    }

    // ---------- TO MP3 ----------
    if (text === '.tomp3') {
      await sock.sendMessage(jid, { react: { text: "🕑", key: msg.key } })
      let quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage
      let mime = quoted?.videoMessage?.mimetype || quoted?.audioMessage?.mimetype
      if (!mime) return sock.sendMessage(jid, { text: "Reply video/audio" }, { quoted: msg })
      try {
        let stream = quoted.videoMessage ? await downloadContentFromMessage(quoted.videoMessage, 'video') : await downloadContentFromMessage(quoted.audioMessage, 'audio')
        let buffer = Buffer.from([])
        for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk])
        const inputPath = `./tmp_${Date.now()}`
        const outputPath = `./tmp_${Date.now()}.mp3`
        fs.writeFileSync(inputPath, buffer)
        await new Promise((resolve, reject) => exec(`ffmpeg -i ${inputPath} -vn -ab 128k -ar 44100 ${outputPath}`, (err) => err ? reject(err) : resolve()))
        await sock.sendMessage(jid, { audio: fs.readFileSync(outputPath), mimetype: 'audio/mpeg' }, { quoted: msg })
        fs.unlinkSync(inputPath); fs.unlinkSync(outputPath)
        await sock.sendMessage(jid, { react: { text: "✅", key: msg.key } })
      } catch { sock.sendMessage(jid, { text: "Gagal convert" }, { quoted: msg }) }
    }

    // ---------- BRAT ----------
    if (text.startsWith('.brat ') && !text.startsWith('.bratvid')) {
      let query = text.slice(6).trim()
      if (!query) return sock.sendMessage(jid, { text: "Contoh: .brat S-pawn" }, { quoted: msg })
      if (db[user].limit < 1) return sock.sendMessage(jid, { text: "Limit habis" }, { quoted: msg })
      db[user].limit -= 1; saveDB(db)
      await sock.sendMessage(jid, { react: { text: "🕑", key: msg.key } })
      try {
        const imgUrl = `https://api.siputzx.my.id/api/m/brat?text=${encodeURIComponent(query)}&delay=500`
        const pngPath = `./tmp_${Date.now()}.png`
        const webpPath = `./tmp_${Date.now()}.webp`
        const response = await axios({ method: 'GET', url: imgUrl, responseType: 'stream' })
        const writer = fs.createWriteStream(pngPath)
        response.data.pipe(writer)
        await new Promise((res, rej) => writer.on('finish', res).on('error', rej))
        await new Promise((res, rej) => exec(`ffmpeg -i ${pngPath} -vf "scale=512:512:force_original_aspect_ratio=increase" ${webpPath}`, (err) => err ? rej(err) : res()))
        await sock.sendMessage(jid, { sticker: fs.readFileSync(webpPath) }, { quoted: msg })
        fs.unlinkSync(pngPath); fs.unlinkSync(webpPath)
        await sock.sendMessage(jid, { react: { text: "✅", key: msg.key } })
      } catch { sock.sendMessage(jid, { text: "Gagal buat brat sticker" }, { quoted: msg }) }
    }

    // ---------- BRATVID ----------
    if (text.startsWith('.bratvid')) {
      let query = text.slice(9).trim()
      if (!query) return sock.sendMessage(jid, { text: "Contoh: .bratvid S-pawn" }, { quoted: msg })
      if (db[user].limit < 1) return sock.sendMessage(jid, { text: "Limit habis" }, { quoted: msg })
      db[user].limit -= 1; saveDB(db)
      await sock.sendMessage(jid, { react: { text: "🕑", key: msg.key } })
      try {
        const gifUrl = `https://api.siputzx.my.id/api/m/brat?text=${encodeURIComponent(query)}&isAnimated=true&delay=500`
        const gifPath = `./tmp_${Date.now()}.gif`
        const webpPath = `./tmp_${Date.now()}.webp`
        const response = await axios({ method: 'GET', url: gifUrl, responseType: 'stream' })
        const writer = fs.createWriteStream(gifPath)
        response.data.pipe(writer)
        await new Promise((res, rej) => writer.on('finish', res).on('error', rej))
        await new Promise((res, rej) => exec(`ffmpeg -i ${gifPath} -vf "scale=512:512:force_original_aspect_ratio=increase,fps=15" -loop 0 -preset default -an -vsync 0 ${webpPath}`, (err) => err ? rej(err) : res()))
        await sock.sendMessage(jid, { sticker: fs.readFileSync(webpPath) }, { quoted: msg })
        fs.unlinkSync(gifPath); fs.unlinkSync(webpPath)
        await sock.sendMessage(jid, { react: { text: "✅", key: msg.key } })
      } catch { sock.sendMessage(jid, { text: "Gagal buat brat gif" }, { quoted: msg }) }
    }

    // ---------- INSTAGRAM ----------
    if (text.startsWith('.ig ') || text.startsWith('.instagram ')) {
      let url = text.split(' ')[1]
      if (!url) return sock.sendMessage(jid, { text: "Contoh: .ig https://instagram.com/..." }, { quoted: msg })
      if (db[user].limit < 1) return sock.sendMessage(jid, { text: "Limit habis" }, { quoted: msg })
      db[user].limit -= 1; saveDB(db)
      await sock.sendMessage(jid, { react: { text: "🕑", key: msg.key } })
      try {
        const res = await fetch(`https://zyzzkylin1.vercel.app/api/downloader/all?url=${encodeURIComponent(url)}`)
        const json = await res.json()
        if (!json.success) throw new Error()
        const data = json.data.result
        let video = data.links.find(v => v.type === "mp4")
        let image = data.links.find(v => v.type === "jpg")
        const caption = `Instagram Downloader\nJudul: ${data.title}\nVideo: ${data.videoCount} | Image: ${data.imageCount}`
        if (video) {
          const filePath = `./tmp_${Date.now()}.mp4`
          const resp = await axios({ method: 'GET', url: video.url, responseType: 'stream', headers: { 'User-Agent': 'Mozilla/5.0' } })
          const writer = fs.createWriteStream(filePath)
          resp.data.pipe(writer)
          await new Promise((res, rej) => writer.on('finish', res).on('error', rej))
          await sock.sendMessage(jid, { video: fs.readFileSync(filePath), caption }, { quoted: msg })
          fs.unlinkSync(filePath)
        } else if (image) {
          await sock.sendMessage(jid, { image: { url: image.url }, caption }, { quoted: msg })
        }
        await sock.sendMessage(jid, { react: { text: "✅", key: msg.key } })
      } catch { sock.sendMessage(jid, { text: "Gagal download IG" }, { quoted: msg }) }
    }

    // ---------- FACEBOOK ----------
    if (text.startsWith('.fb ') || text.startsWith('.facebook ')) {
      let url = text.split(' ')[1]
      if (!url) return sock.sendMessage(jid, { text: "Contoh: .fb https://facebook.com/..." }, { quoted: msg })
      if (db[user].limit < 1) return sock.sendMessage(jid, { text: "Limit habis" }, { quoted: msg })
      db[user].limit -= 1; saveDB(db)
      await sock.sendMessage(jid, { react: { text: "🕑", key: msg.key } })
      try {
        const res = await fetch(`https://api.siputzx.my.id/api/d/facebook?url=${encodeURIComponent(url)}`)
        const json = await res.json()
        if (!json.status) throw new Error()
        let video = json.data.downloads.find(v => v.quality.includes("360")) || json.data.downloads[0]
        const filePath = `./tmp_${Date.now()}.mp4`
        const resp = await axios({ method: 'GET', url: video.url, responseType: 'stream', headers: { 'User-Agent': 'Mozilla/5.0' } })
        const writer = fs.createWriteStream(filePath)
        resp.data.pipe(writer)
        await new Promise((res, rej) => writer.on('finish', res).on('error', rej))
        await sock.sendMessage(jid, { video: fs.readFileSync(filePath), caption: `Facebook Downloader\nQuality: ${video.quality}` }, { quoted: msg })
        fs.unlinkSync(filePath)
        await sock.sendMessage(jid, { react: { text: "✅", key: msg.key } })
      } catch { sock.sendMessage(jid, { text: "Gagal download FB" }, { quoted: msg }) }
    }

    // ---------- TIKTOK ----------
    if (text.startsWith('.tt ') || text.startsWith('.tiktok ')) {
      let url = text.split(' ')[1]
      if (!url) return sock.sendMessage(jid, { text: "Contoh: .tt https://tiktok.com/..." }, { quoted: msg })
      if (db[user].limit < 1) return sock.sendMessage(jid, { text: "Limit habis" }, { quoted: msg })
      db[user].limit -= 1; saveDB(db)
      await sock.sendMessage(jid, { react: { text: "🕑", key: msg.key } })
      try {
        const res = await fetch(`https://api.siputzx.my.id/api/d/tiktok?url=${encodeURIComponent(url)}`)
        const json = await res.json()
        if (!json.status) throw new Error()
        let video = json.data.media.find(v => v.quality === "SD") || json.data.media[0]
        const filePath = `./tmp_${Date.now()}.mp4`
        const resp = await axios({ method: 'GET', url: video.url, responseType: 'stream' })
        const writer = fs.createWriteStream(filePath)
        resp.data.pipe(writer)
        await new Promise((res, rej) => writer.on('finish', res).on('error', rej))
        await sock.sendMessage(jid, { video: fs.readFileSync(filePath), caption: `TikTok Downloader\nAuthor: ${json.data.author}` }, { quoted: msg })
        fs.unlinkSync(filePath)
        await sock.sendMessage(jid, { react: { text: "✅", key: msg.key } })
      } catch { sock.sendMessage(jid, { text: "Gagal download TikTok" }, { quoted: msg }) }
    }

    // ---------- STALK TT ----------
    if (text.startsWith('.stalktt ')) {
      let username = text.split(' ')[1]
      if (!username) return sock.sendMessage(jid, { text: "Contoh: .stalktt s_pawn" }, { quoted: msg })
      if (db[user].limit < 1) return sock.sendMessage(jid, { text: "Limit habis" }, { quoted: msg })
      db[user].limit -= 1; saveDB(db)
      try {
        const res = await fetch(`https://api.siputzx.my.id/api/stalk/tiktok?username=${username}`)
        const json = await res.json()
        if (!json.status) throw new Error()
        const { user: u, stats } = json.data
        const caption = `╔══ TIKTOK STALK\n║ Username: ${u.uniqueId}\n║ Nickname: ${u.nickname}\n║ Followers: ${stats.followerCount}\n║ Following: ${stats.followingCount}\n║ Likes: ${stats.heartCount}\n╚══════════════`
        await sock.sendMessage(jid, { image: { url: u.avatarLarger }, caption }, { quoted: msg })
      } catch { sock.sendMessage(jid, { text: "Gagal stalk" }, { quoted: msg }) }
    }

    // ---------- READ VIEW ONCE ----------
    if (text === '.rvo' || text === '.readviewonce') {
      try {
        const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage
        if (!quoted) return sock.sendMessage(jid, { text: "Reply viewOnce" }, { quoted: msg })
        const viewOnceMsg = quoted.viewOnceMessage?.message || quoted.viewOnceMessageV2?.message || quoted
        const mediaMsg = viewOnceMsg?.imageMessage || viewOnceMsg?.videoMessage || viewOnceMsg?.audioMessage
        if (!mediaMsg?.viewOnce) return sock.sendMessage(jid, { text: "Bukan viewOnce" }, { quoted: msg })
        const type = mediaMsg.mimetype?.includes('image') ? 'image' : mediaMsg.mimetype?.includes('video') ? 'video' : 'audio'
        const stream = await downloadContentFromMessage(mediaMsg, type)
        let buffer = Buffer.from([])
        for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk])
        if (type === 'image') await sock.sendMessage(jid, { image: buffer, caption: mediaMsg.caption || '' }, { quoted: msg })
        else if (type === 'video') await sock.sendMessage(jid, { video: buffer, caption: mediaMsg.caption || '' }, { quoted: msg })
        else if (type === 'audio') await sock.sendMessage(jid, { audio: buffer, mimetype: 'audio/mpeg' }, { quoted: msg })
      } catch { sock.sendMessage(jid, { text: "Gagal baca viewOnce" }, { quoted: msg }) }
    }

    // ---------- IQC ----------
    if (text.startsWith('.iqc ')) {
      let query = text.slice(5).trim()
      if (!query) return sock.sendMessage(jid, { text: "Contoh: .iqc S-pawn" }, { quoted: msg })
      if (db[user].limit < 1) return sock.sendMessage(jid, { text: "Limit habis" }, { quoted: msg })
      db[user].limit -= 1; saveDB(db)
      await sock.sendMessage(jid, { react: { text: "🕑", key: msg.key } })
      try {
        const url = `https://zyzzkylin1.vercel.app/api/image/iqc?text=${encodeURIComponent(query)}`
        await sock.sendMessage(jid, { image: { url }, caption: `IQC: ${query}\nSisa limit: ${db[user].limit}` }, { quoted: msg })
        await sock.sendMessage(jid, { react: { text: "✅", key: msg.key } })
      } catch { sock.sendMessage(jid, { text: "Gagal buat IQC" }, { quoted: msg }) }
    }

    // ---------- MENU ----------
    if (text === '.menu') {
      const userData = db[user]
      const uptime = (process.uptime() / 60).toFixed(1)
      const menuText = `
╭──❏ 「 S-PAWN BOT 」
┃
┃ 👤 Nama    : ${userData.nama}
┃ 💰 Money   : ${userData.money}
┃ 🎫 Limit   : ${userData.limit}
┃ ⏱ Uptime   : ${uptime} menit
┃
┃ 📜 COMMANDS :
┃ .stiker / .s
┃ .toimg
┃ .tomp3
┃ .brat / .bratvid
┃ .ig / .fb / .tt
┃ .stalktt
┃ .rvo
┃ .iqc
┃
╰──────────────❏
      `
      const qrisPath = path.join(__dirname, '1000693386.jpg')
      let img = fs.existsSync(qrisPath) ? fs.readFileSync(qrisPath) : { url: "https://image2url.com/r2/default/images/1773566617514-a9496ea4-0022-4d50-8410-ea3a79a4e262.jpg" }
      await sock.sendMessage(jid, { image: img, caption: menuText, mentions: [user] }, { quoted: msg })
    }
  })

  // Koneksi update + auto reconnect
  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect } = update
    if (connection === 'open') {
      console.clear()
      console.log(chalk.green.bold('✅ BOT TERHUBUNG'))
      console.log(chalk.cyan(`📱 Nomor : ${sock.user.id.split(':')[0]}`))
      console.log(chalk.magenta(`💾 RAM : ${(process.memoryUsage().heapUsed / 1024 / 1024).toFixed(2)} MB`))
      console.log(chalk.blue(`⏱ Uptime : ${(process.uptime() / 60).toFixed(1)} menit`))
      console.log(chalk.yellow('\n✨ S-pawn Bot siap digunakan!'))
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode
      if (code === DisconnectReason.loggedOut) {
        console.log(chalk.red('❌ Session logout, hapus folder sessions dan restart.'))
      } else {
        console.log(chalk.red('⚠️ Koneksi terputus, mencoba reconnect...'))
        startBot()
      }
    }
  })

  sock.ev.on('creds.update', saveCreds)
}

// Jalankan bot
startBot().catch(err => {
  console.error(chalk.red('Fatal error:'), err)
  setTimeout(() => startBot(), 5000)
})
