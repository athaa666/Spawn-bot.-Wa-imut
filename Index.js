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
import { exec } from 'child_process'
import path from 'path'
import { fileURLToPath } from 'url'
import { createRequire } from 'module'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const require = createRequire(import.meta.url)

let boxen
try {
  boxen = (await import('boxen')).default
} catch {
  boxen = (str) => str
}

// ─── FOLDER SETUP ────────────────────────────────────────────────────────────
const dirs = ['./database', './tmp', './sessions']
dirs.forEach(d => { if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }) })

const initDB = (file, def) => {
  if (!fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify(def, null, 2))
}
initDB('./database/user.json', {})
initDB('./database/aimode.json', {})      // grup yg aktifkan AI auto
initDB('./database/history.json', {})     // history chat AI per user

// ─── HELPERS ─────────────────────────────────────────────────────────────────
const getDB = (file = './database/user.json') => JSON.parse(fs.readFileSync(file))
const saveDB = (data, file = './database/user.json') => fs.writeFileSync(file, JSON.stringify(data, null, 2))

const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const AI_API = 'https://sati-chatbot.vercel.app/api/groq'
const AI_MODEL = 'openai/gpt-oss-120b'

/**
 * Panggil AI API dengan history support
 * @param {string} systemPrompt
 * @param {Array}  messages  - format [{role, content}]
 * @returns {string}
 */
async function callAI(systemPrompt, messages) {
  const fullPrompt = `${systemPrompt}\n\n${messages.map(m => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`).join('\n')}\nAssistant:`
  const res = await axios.post(AI_API, {
    prompt: fullPrompt,
    model: AI_MODEL
  }, { timeout: 30000 })
  // API mengembalikan { response: "..." } atau { result: "..." } atau string langsung
  return res.data?.response || res.data?.result || res.data?.message || res.data || 'Tidak ada jawaban.'
}

// ─── BANNER ───────────────────────────────────────────────────────────────────
console.clear()
console.log(chalk.magentaBright(boxen(`
  ███████╗██████╗  █████╗ ██╗    ██╗███╗   ██╗
  ██╔════╝██╔══██╗██╔══██╗██║    ██║████╗  ██║
  ███████╗██████╔╝███████║██║ █╗ ██║██╔██╗ ██║
  ╚════██║██╔═══╝ ██╔══██║██║███╗██║██║╚██╗██║
  ███████║██║     ██║  ██║╚███╔███╔╝██║ ╚████║
  ╚══════╝╚═╝     ╚═╝  ╚═╝ ╚══╝╚══╝ ╚═╝  ╚═══╝
  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
         S-PAWN BOT - AI EDITION v2.0
         WhatsApp Bot by S-pawn Team
`, { padding: 1, borderColor: 'magenta', borderStyle: 'round' })))

// ─── PAIRING ─────────────────────────────────────────────────────────────────
const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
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
    rl.question(chalk.yellow('📱 Nomor : '), resolve)
  })
}

// ─── MAIN BOT ────────────────────────────────────────────────────────────────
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

  if (!sock.authState.creds.registered) {
    setTimeout(async () => {
      try {
        const number = await askNumber()
        let code = await sock.requestPairingCode(number)
        code = code?.match(/.{1,4}/g)?.join('-')
        console.log(chalk.black(chalk.bgGreen(' PAIRING CODE ')), chalk.white(code))
      } catch {
        console.log(chalk.red('❌ Gagal pairing'))
        process.exit(1)
      }
    }, 3000)
  }

  // ── EVENT PESAN ────────────────────────────────────────────────────────────
  sock.ev.on('messages.upsert', async (m) => {
    const msg = m.messages[0]
    if (!msg.message || msg.key.fromMe) return

    const jid = msg.key.remoteJid
    const isGroup = jid.endsWith('@g.us')
    // Hanya grup (hapus kondisi ini jika ingin private juga)
    if (!isGroup) return

    const text = msg.message.conversation || msg.message.extendedTextMessage?.text || ''
    const user = msg.key.participant || msg.key.remoteJid
    const pushName = msg.pushName || 'User'

    const db = getDB()
    const aiModeDB = getDB('./database/aimode.json')
    const historyDB = getDB('./database/history.json')

    const reply = (content) => sock.sendMessage(jid, content, { quoted: msg })
    const react = (emoji) => sock.sendMessage(jid, { react: { text: emoji, key: msg.key } })

    // ── REGISTER ─────────────────────────────────────────────────────────────
    if (/^(\.register|\.daftar)/i.test(text)) {
      if (db[user]) return reply({ text: '✅ Kamu sudah terdaftar.' })
      const input = text.replace(/^(\.register|\.daftar)/i, '').trim()
      let nama, umur
      if (input.includes(',')) [nama, umur] = input.split(',')
      else if (input.includes('.')) [nama, umur] = input.split('.')
      else if (input.includes('|')) [nama, umur] = input.split('|')
      if (!nama || !umur) return reply({ text: '❌ Format salah\nContoh: .daftar S-pawn, 20' })
      nama = nama.trim(); umur = umur.trim()
      const tanggal = new Date().toLocaleDateString('id-ID')
      db[user] = {
        nama, umur, id: user,
        money: 50000, saldo: 0, limit: 50, tiket: 0, score: 0,
        stamina: 100, hp: 100, level: 0, xp: 0, tanggal
      }
      saveDB(db)
      const success = `╭──❏ REGISTRASI BERHASIL\n┃\n┣ Nama : ${nama}\n┣ Umur : ${umur}\n┣ Bonus: 50.000 Money, 50 Limit\n╰──────────────❏`
      const qrisPath = path.join(__dirname, '1000693386.jpg')
      const img = fs.existsSync(qrisPath) ? fs.readFileSync(qrisPath) : { url: 'https://image2url.com/r2/default/images/1773566617514-a9496ea4-0022-4d50-8410-ea3a79a4e262.jpg' }
      return reply({ image: img, caption: success })
    }

    // Cek terdaftar
    if (!db[user] && !text.startsWith('.daftar') && !text.startsWith('.register')) {
      if (text.startsWith('.')) return reply({ text: '❌ Kamu belum daftar! Ketik .daftar Nama, Umur' })
    }

    // ── TES ──────────────────────────────────────────────────────────────────
    if (text === '.tes') return reply({ text: '✅ S-pawn Bot AI Edition aktif!' })

    // ════════════════════════════════════════════════════════════════════════
    //  🤖 FITUR AI (BARU)
    // ════════════════════════════════════════════════════════════════════════

    // ── .ai — Chat dengan AI ─────────────────────────────────────────────────
    if (text.startsWith('.ai ') || text.startsWith('.ask ')) {
      const query = text.replace(/^\.(ai|ask)\s+/i, '').trim()
      if (!query) return reply({ text: '❌ Contoh: .ai siapa presiden Indonesia?' })
      if (db[user]?.limit < 1) return reply({ text: '⚠️ Limit habis! Hubungi admin.' })

      await react('🤔')
      await sock.sendPresenceUpdate('composing', jid)

      // Ambil history user (max 6 pesan terakhir biar kontekstual)
      if (!historyDB[user]) historyDB[user] = []
      historyDB[user].push({ role: 'user', content: query })
      if (historyDB[user].length > 12) historyDB[user] = historyDB[user].slice(-12)

      try {
        const systemPrompt = `Kamu adalah S-pawn Bot, asisten AI WhatsApp yang cerdas, ramah, dan sedikit gaul. Jawab dalam bahasa Indonesia yang natural. Nama user adalah ${db[user]?.nama || pushName}. Jangan terlalu formal, tapi tetap informatif dan akurat. Kalau pertanyaannya sensitif, tolak dengan sopan.`
        const answer = await callAI(systemPrompt, historyDB[user])

        historyDB[user].push({ role: 'assistant', content: answer })
        saveDB(historyDB, './database/history.json')

        if (db[user]) { db[user].limit -= 1; saveDB(db) }

        await reply({ text: `🤖 *S-pawn AI*\n\n${answer}\n\n_Sisa limit: ${db[user]?.limit ?? '∞'}_` })
        await react('✅')
      } catch (err) {
        console.error('AI Error:', err.message)
        await reply({ text: '❌ AI lagi error, coba lagi nanti ya!' })
        await react('❌')
      }
      return
    }

    // ── .aiclear — Reset history percakapan ──────────────────────────────────
    if (text === '.aiclear') {
      historyDB[user] = []
      saveDB(historyDB, './database/history.json')
      return reply({ text: '🗑️ History percakapan AI kamu sudah direset!' })
    }

    // ── .aion / .aioff — Mode AI otomatis di grup ────────────────────────────
    if (text === '.aion') {
      aiModeDB[jid] = true
      saveDB(aiModeDB, './database/aimode.json')
      return reply({ text: '🤖 Mode AI otomatis *AKTIF*!\nSetiap pesan di grup ini akan direspons AI.' })
    }
    if (text === '.aioff') {
      aiModeDB[jid] = false
      saveDB(aiModeDB, './database/aimode.json')
      return reply({ text: '😴 Mode AI otomatis *NONAKTIF*.' })
    }

    // ── .roast — Roast seseorang pake AI ─────────────────────────────────────
    if (text.startsWith('.roast')) {
      const mentioned = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0]
      const target = mentioned ? `@${mentioned.split('@')[0]}` : text.slice(6).trim() || pushName
      if (db[user]?.limit < 1) return reply({ text: '⚠️ Limit habis!' })

      await react('🔥')
      await sock.sendPresenceUpdate('composing', jid)
      try {
        const systemPrompt = `Kamu adalah roaster pro. Buat roasting yang lucu, kreatif, dan tidak menyinggung SARA. Gunakan bahasa gaul Indonesia. Maksimal 5 kalimat. Targetnya: ${target}`
        const roast = await callAI(systemPrompt, [{ role: 'user', content: `Roast ${target} dengan gaya komedi standup Indonesia yang lucu` }])
        if (db[user]) { db[user].limit -= 1; saveDB(db) }
        await reply({ text: `🔥 *ROASTED!*\n\n${roast}`, mentions: mentioned ? [mentioned] : [] })
        await react('💀')
      } catch {
        await reply({ text: '❌ Gagal roast, targetnya terlalu kuat 😅' })
      }
      return
    }

    // ── .quote — Quote motivasi dari AI ─────────────────────────────────────
    if (text === '.quote' || text.startsWith('.quote ')) {
      const tema = text.slice(6).trim() || 'kehidupan'
      await react('✨')
      await sock.sendPresenceUpdate('composing', jid)
      try {
        const systemPrompt = `Kamu adalah penulis quote inspiratif. Buat 1 quote original dalam bahasa Indonesia yang deep, bermakna, dan relevan. Format: Quote dalam tanda kutip, lalu baris baru nama karakter fiktif sebagai penulis.`
        const quote = await callAI(systemPrompt, [{ role: 'user', content: `Buat quote motivasi tentang: ${tema}` }])
        await reply({ text: `✨ *Quote of the Moment*\n\n${quote}` })
        await react('💫')
      } catch {
        await reply({ text: '❌ Gagal ambil quote' })
      }
      return
    }

    // ── .tl — Translate teks ─────────────────────────────────────────────────
    if (text.startsWith('.tl ')) {
      // Format: .tl <bahasa> <teks>
      // Contoh: .tl english Halo dunia
      const parts = text.slice(4).trim().split(' ')
      const targetLang = parts[0]
      const toTranslate = parts.slice(1).join(' ')
      if (!targetLang || !toTranslate) return reply({ text: '❌ Format: .tl <bahasa> <teks>\nContoh: .tl english Halo dunia' })
      if (db[user]?.limit < 1) return reply({ text: '⚠️ Limit habis!' })

      await react('🌐')
      await sock.sendPresenceUpdate('composing', jid)
      try {
        const systemPrompt = `Kamu adalah translator profesional. Terjemahkan teks yang diberikan ke bahasa ${targetLang}. Hanya balas dengan teks yang sudah diterjemahkan, tanpa penjelasan tambahan.`
        const translated = await callAI(systemPrompt, [{ role: 'user', content: toTranslate }])
        if (db[user]) { db[user].limit -= 1; saveDB(db) }
        await reply({ text: `🌐 *Translate → ${targetLang}*\n\n*Original:* ${toTranslate}\n\n*Hasil:* ${translated}` })
        await react('✅')
      } catch {
        await reply({ text: '❌ Gagal translate' })
      }
      return
    }

    // ── .summarize — Summarize teks panjang ──────────────────────────────────
    if (text.startsWith('.summarize ') || text.startsWith('.ringkas ')) {
      const content = text.replace(/^\.(summarize|ringkas)\s+/i, '').trim()
      if (!content) return reply({ text: '❌ Contoh: .ringkas [teks panjang]' })
      if (db[user]?.limit < 1) return reply({ text: '⚠️ Limit habis!' })

      await react('📝')
      await sock.sendPresenceUpdate('composing', jid)
      try {
        const systemPrompt = `Kamu adalah ahli meringkas. Buat ringkasan yang singkat, jelas, dan informatif dalam bahasa Indonesia. Maksimal 5 poin penting dengan format bullet.`
        const summary = await callAI(systemPrompt, [{ role: 'user', content: `Ringkas teks ini:\n${content}` }])
        if (db[user]) { db[user].limit -= 1; saveDB(db) }
        await reply({ text: `📝 *Ringkasan*\n\n${summary}` })
        await react('✅')
      } catch {
        await reply({ text: '❌ Gagal meringkas' })
      }
      return
    }

    // ── .explain — Jelaskan sesuatu dengan simple ─────────────────────────────
    if (text.startsWith('.explain ') || text.startsWith('.jelasin ')) {
      const topic = text.replace(/^\.(explain|jelasin)\s+/i, '').trim()
      if (!topic) return reply({ text: '❌ Contoh: .jelasin quantum computing' })
      if (db[user]?.limit < 1) return reply({ text: '⚠️ Limit habis!' })

      await react('🧠')
      await sock.sendPresenceUpdate('composing', jid)
      try {
        const systemPrompt = `Kamu adalah guru yang jago menjelaskan hal kompleks dengan bahasa yang simpel dan mudah dipahami. Gunakan analogi, contoh nyata, dan bahasa sehari-hari Indonesia. Strukturkan penjelasan dengan baik.`
        const explanation = await callAI(systemPrompt, [{ role: 'user', content: `Jelasin dengan simple: ${topic}` }])
        if (db[user]) { db[user].limit -= 1; saveDB(db) }
        await reply({ text: `🧠 *Penjelasan: ${topic}*\n\n${explanation}` })
        await react('✅')
      } catch {
        await reply({ text: '❌ Gagal menjelaskan' })
      }
      return
    }

    // ── .caption — Generate caption media sosial ──────────────────────────────
    if (text.startsWith('.caption ')) {
      const tema = text.slice(9).trim()
      if (!tema) return reply({ text: '❌ Contoh: .caption foto sunset di pantai' })
      if (db[user]?.limit < 1) return reply({ text: '⚠️ Limit habis!' })

      await react('✍️')
      await sock.sendPresenceUpdate('composing', jid)
      try {
        const systemPrompt = `Kamu adalah content creator handal. Buat 3 caption Instagram yang menarik, relevan, dan punya hook yang kuat. Sertakan emoji yang sesuai dan hashtag populer. Buat dalam bahasa Indonesia yang gaul dan relatable.`
        const captions = await callAI(systemPrompt, [{ role: 'user', content: `Buat caption untuk: ${tema}` }])
        if (db[user]) { db[user].limit -= 1; saveDB(db) }
        await reply({ text: `✍️ *Caption Ideas*\n\n${captions}` })
        await react('✅')
      } catch {
        await reply({ text: '❌ Gagal buat caption' })
      }
      return
    }

    // ── .code — Bantu coding ──────────────────────────────────────────────────
    if (text.startsWith('.code ')) {
      const request = text.slice(6).trim()
      if (!request) return reply({ text: '❌ Contoh: .code buat fungsi python untuk cek bilangan prima' })
      if (db[user]?.limit < 2) return reply({ text: '⚠️ Limit kurang (butuh 2 limit)' })

      await react('💻')
      await sock.sendPresenceUpdate('composing', jid)
      try {
        const systemPrompt = `Kamu adalah senior developer yang expert di berbagai bahasa pemrograman. Berikan kode yang bersih, efisien, dan well-commented. Sertakan penjelasan singkat tentang cara kerja kodenya.`
        const code = await callAI(systemPrompt, [{ role: 'user', content: request }])
        if (db[user]) { db[user].limit -= 2; saveDB(db) }
        await reply({ text: `💻 *Code Helper*\n\n${code}\n\n_Limit terpakai: 2 | Sisa: ${db[user]?.limit ?? '∞'}_` })
        await react('✅')
      } catch {
        await reply({ text: '❌ Gagal generate code' })
      }
      return
    }

    // ── MODE AI OTOMATIS (respons semua pesan di grup) ────────────────────────
    if (aiModeDB[jid] && text && !text.startsWith('.') && db[user]) {
      // Hanya jawab jika ada kata kunci atau mention bot
      const botKeywords = ['bot', 'spawn', 'spwan', 's-pawn']
      const shouldRespond = botKeywords.some(k => text.toLowerCase().includes(k))
      if (!shouldRespond) return // skip jika tidak mention bot

      await sock.sendPresenceUpdate('composing', jid)
      try {
        if (!historyDB[user]) historyDB[user] = []
        historyDB[user].push({ role: 'user', content: text })
        if (historyDB[user].length > 10) historyDB[user] = historyDB[user].slice(-10)

        const systemPrompt = `Kamu adalah S-pawn Bot, asisten AI WhatsApp. Namamu disebut dalam percakapan. Jawab dengan singkat, ramah, dan gaul dalam bahasa Indonesia. User: ${db[user]?.nama || pushName}`
        const answer = await callAI(systemPrompt, historyDB[user])
        historyDB[user].push({ role: 'assistant', content: answer })
        saveDB(historyDB, './database/history.json')

        await reply({ text: `🤖 ${answer}` })
      } catch { /* silent fail untuk auto-mode */ }
      return
    }

    // ════════════════════════════════════════════════════════════════════════
    //  FITUR ORIGINAL (tetap ada)
    // ════════════════════════════════════════════════════════════════════════

    if (!text.startsWith('.')) return

    // ── STICKER ───────────────────────────────────────────────────────────────
    if (/^\.(stiker|sticker|s)$/i.test(text)) {
      await react('🕑')
      const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage
      const mime = quoted?.imageMessage?.mimetype || msg.message?.imageMessage?.mimetype
      if (!mime) return reply({ text: 'Reply foto dengan .s' })
      if (db[user]?.limit < 1) return reply({ text: 'Limit habis' })
      db[user].limit -= 1; saveDB(db)
      try {
        const media = quoted ? await downloadContentFromMessage(quoted.imageMessage, 'image') : await downloadContentFromMessage(msg.message.imageMessage, 'image')
        let buffer = Buffer.from([])
        for await (const chunk of media) buffer = Buffer.concat([buffer, chunk])
        const inputPath = `./tmp/tmp_${Date.now()}.jpg`
        const outputPath = `./tmp/tmp_${Date.now()}.webp`
        fs.writeFileSync(inputPath, buffer)
        await new Promise((res, rej) => exec(`ffmpeg -i ${inputPath} -vf "scale=512:512:force_original_aspect_ratio=increase" ${outputPath}`, err => err ? rej(err) : res()))
        await reply({ sticker: fs.readFileSync(outputPath) })
        fs.unlinkSync(inputPath); fs.unlinkSync(outputPath)
        await react('✅')
      } catch { reply({ text: 'Gagal buat stiker' }) }
      return
    }

    // ── TO IMG ────────────────────────────────────────────────────────────────
    if (text === '.toimg') {
      await react('🕑')
      const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage
      if (!quoted?.stickerMessage) return reply({ text: 'Reply stiker' })
      try {
        const stream = await downloadContentFromMessage(quoted.stickerMessage, 'sticker')
        let buffer = Buffer.from([])
        for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk])
        const webpPath = `./tmp/tmp_${Date.now()}.webp`
        const pngPath = `./tmp/tmp_${Date.now()}.png`
        fs.writeFileSync(webpPath, buffer)
        await new Promise((res, rej) => exec(`ffmpeg -i ${webpPath} ${pngPath}`, err => err ? rej(err) : res()))
        await reply({ image: fs.readFileSync(pngPath), caption: 'Converted ✅' })
        fs.unlinkSync(webpPath); fs.unlinkSync(pngPath)
        await react('✅')
      } catch { reply({ text: 'Gagal convert' }) }
      return
    }

    // ── TO MP3 ────────────────────────────────────────────────────────────────
    if (text === '.tomp3') {
      await react('🕑')
      const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage
      const mime = quoted?.videoMessage?.mimetype || quoted?.audioMessage?.mimetype
      if (!mime) return reply({ text: 'Reply video/audio' })
      try {
        const stream = quoted.videoMessage ? await downloadContentFromMessage(quoted.videoMessage, 'video') : await downloadContentFromMessage(quoted.audioMessage, 'audio')
        let buffer = Buffer.from([])
        for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk])
        const inputPath = `./tmp/tmp_${Date.now()}`
        const outputPath = `./tmp/tmp_${Date.now()}.mp3`
        fs.writeFileSync(inputPath, buffer)
        await new Promise((res, rej) => exec(`ffmpeg -i ${inputPath} -vn -ab 128k -ar 44100 ${outputPath}`, err => err ? rej(err) : res()))
        await reply({ audio: fs.readFileSync(outputPath), mimetype: 'audio/mpeg' })
        fs.unlinkSync(inputPath); fs.unlinkSync(outputPath)
        await react('✅')
      } catch { reply({ text: 'Gagal convert' }) }
      return
    }

    // ── BRAT ──────────────────────────────────────────────────────────────────
    if (text.startsWith('.brat ') && !text.startsWith('.bratvid')) {
      const query = text.slice(6).trim()
      if (!query) return reply({ text: 'Contoh: .brat S-pawn' })
      if (db[user]?.limit < 1) return reply({ text: 'Limit habis' })
      db[user].limit -= 1; saveDB(db)
      await react('🕑')
      try {
        const imgUrl = `https://api.siputzx.my.id/api/m/brat?text=${encodeURIComponent(query)}&delay=500`
        const pngPath = `./tmp/tmp_${Date.now()}.png`
        const webpPath = `./tmp/tmp_${Date.now()}.webp`
        const response = await axios({ method: 'GET', url: imgUrl, responseType: 'stream' })
        const writer = fs.createWriteStream(pngPath)
        response.data.pipe(writer)
        await new Promise((res, rej) => writer.on('finish', res).on('error', rej))
        await new Promise((res, rej) => exec(`ffmpeg -i ${pngPath} -vf "scale=512:512:force_original_aspect_ratio=increase" ${webpPath}`, err => err ? rej(err) : res()))
        await reply({ sticker: fs.readFileSync(webpPath) })
        fs.unlinkSync(pngPath); fs.unlinkSync(webpPath)
        await react('✅')
      } catch { reply({ text: 'Gagal buat brat sticker' }) }
      return
    }

    // ── BRATVID ───────────────────────────────────────────────────────────────
    if (text.startsWith('.bratvid')) {
      const query = text.slice(9).trim()
      if (!query) return reply({ text: 'Contoh: .bratvid S-pawn' })
      if (db[user]?.limit < 1) return reply({ text: 'Limit habis' })
      db[user].limit -= 1; saveDB(db)
      await react('🕑')
      try {
        const gifUrl = `https://api.siputzx.my.id/api/m/brat?text=${encodeURIComponent(query)}&isAnimated=true&delay=500`
        const gifPath = `./tmp/tmp_${Date.now()}.gif`
        const webpPath = `./tmp/tmp_${Date.now()}.webp`
        const response = await axios({ method: 'GET', url: gifUrl, responseType: 'stream' })
        const writer = fs.createWriteStream(gifPath)
        response.data.pipe(writer)
        await new Promise((res, rej) => writer.on('finish', res).on('error', rej))
        await new Promise((res, rej) => exec(`ffmpeg -i ${gifPath} -vf "scale=512:512:force_original_aspect_ratio=increase,fps=15" -loop 0 -preset default -an -vsync 0 ${webpPath}`, err => err ? rej(err) : res()))
        await reply({ sticker: fs.readFileSync(webpPath) })
        fs.unlinkSync(gifPath); fs.unlinkSync(webpPath)
        await react('✅')
      } catch { reply({ text: 'Gagal buat brat gif' }) }
      return
    }

    // ── INSTAGRAM ─────────────────────────────────────────────────────────────
    if (text.startsWith('.ig ') || text.startsWith('.instagram ')) {
      const url = text.split(' ')[1]
      if (!url) return reply({ text: 'Contoh: .ig https://instagram.com/...' })
      if (db[user]?.limit < 1) return reply({ text: 'Limit habis' })
      db[user].limit -= 1; saveDB(db)
      await react('🕑')
      try {
        const res = await fetch(`https://zyzzkylin1.vercel.app/api/downloader/all?url=${encodeURIComponent(url)}`)
        const json = await res.json()
        if (!json.success) throw new Error()
        const data = json.data.result
        const video = data.links.find(v => v.type === 'mp4')
        const image = data.links.find(v => v.type === 'jpg')
        const caption = `📸 *Instagram Downloader*\n📝 ${data.title}\n🎬 Video: ${data.videoCount} | 🖼 Image: ${data.imageCount}`
        if (video) {
          const filePath = `./tmp/tmp_${Date.now()}.mp4`
          const resp = await axios({ method: 'GET', url: video.url, responseType: 'stream', headers: { 'User-Agent': 'Mozilla/5.0' } })
          const writer = fs.createWriteStream(filePath)
          resp.data.pipe(writer)
          await new Promise((res, rej) => writer.on('finish', res).on('error', rej))
          await reply({ video: fs.readFileSync(filePath), caption })
          fs.unlinkSync(filePath)
        } else if (image) {
          await reply({ image: { url: image.url }, caption })
        }
        await react('✅')
      } catch { reply({ text: 'Gagal download IG' }) }
      return
    }

    // ── FACEBOOK ──────────────────────────────────────────────────────────────
    if (text.startsWith('.fb ') || text.startsWith('.facebook ')) {
      const url = text.split(' ')[1]
      if (!url) return reply({ text: 'Contoh: .fb https://facebook.com/...' })
      if (db[user]?.limit < 1) return reply({ text: 'Limit habis' })
      db[user].limit -= 1; saveDB(db)
      await react('🕑')
      try {
        const res = await fetch(`https://api.siputzx.my.id/api/d/facebook?url=${encodeURIComponent(url)}`)
        const json = await res.json()
        if (!json.status) throw new Error()
        const video = json.data.downloads.find(v => v.quality.includes('360')) || json.data.downloads[0]
        const filePath = `./tmp/tmp_${Date.now()}.mp4`
        const resp = await axios({ method: 'GET', url: video.url, responseType: 'stream', headers: { 'User-Agent': 'Mozilla/5.0' } })
        const writer = fs.createWriteStream(filePath)
        resp.data.pipe(writer)
        await new Promise((res, rej) => writer.on('finish', res).on('error', rej))
        await reply({ video: fs.readFileSync(filePath), caption: `📘 *Facebook Downloader*\n📊 Quality: ${video.quality}` })
        fs.unlinkSync(filePath)
        await react('✅')
      } catch { reply({ text: 'Gagal download FB' }) }
      return
    }

    // ── TIKTOK ────────────────────────────────────────────────────────────────
    if (text.startsWith('.tt ') || text.startsWith('.tiktok ')) {
      const url = text.split(' ')[1]
      if (!url) return reply({ text: 'Contoh: .tt https://tiktok.com/...' })
      if (db[user]?.limit < 1) return reply({ text: 'Limit habis' })
      db[user].limit -= 1; saveDB(db)
      await react('🕑')
      try {
        const res = await fetch(`https://api.siputzx.my.id/api/d/tiktok?url=${encodeURIComponent(url)}`)
        const json = await res.json()
        if (!json.status) throw new Error()
        const video = json.data.media.find(v => v.quality === 'SD') || json.data.media[0]
        const filePath = `./tmp/tmp_${Date.now()}.mp4`
        const resp = await axios({ method: 'GET', url: video.url, responseType: 'stream' })
        const writer = fs.createWriteStream(filePath)
        resp.data.pipe(writer)
        await new Promise((res, rej) => writer.on('finish', res).on('error', rej))
        await reply({ video: fs.readFileSync(filePath), caption: `🎵 *TikTok Downloader*\n👤 Author: ${json.data.author}` })
        fs.unlinkSync(filePath)
        await react('✅')
      } catch { reply({ text: 'Gagal download TikTok' }) }
      return
    }

    // ── STALK TT ──────────────────────────────────────────────────────────────
    if (text.startsWith('.stalktt ')) {
      const username = text.split(' ')[1]
      if (!username) return reply({ text: 'Contoh: .stalktt s_pawn' })
      if (db[user]?.limit < 1) return reply({ text: 'Limit habis' })
      db[user].limit -= 1; saveDB(db)
      try {
        const res = await fetch(`https://api.siputzx.my.id/api/stalk/tiktok?username=${username}`)
        const json = await res.json()
        if (!json.status) throw new Error()
        const { user: u, stats } = json.data
        const caption = `╔══ 🎵 TIKTOK STALK\n║ Username: ${u.uniqueId}\n║ Nickname: ${u.nickname}\n║ Followers: ${stats.followerCount.toLocaleString()}\n║ Following: ${stats.followingCount.toLocaleString()}\n║ Likes: ${stats.heartCount.toLocaleString()}\n╚══════════════`
        await reply({ image: { url: u.avatarLarger }, caption })
      } catch { reply({ text: 'Gagal stalk' }) }
      return
    }

    // ── READ VIEW ONCE ────────────────────────────────────────────────────────
    if (text === '.rvo' || text === '.readviewonce') {
      try {
        const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage
        if (!quoted) return reply({ text: 'Reply viewOnce' })
        const viewOnceMsg = quoted.viewOnceMessage?.message || quoted.viewOnceMessageV2?.message || quoted
        const mediaMsg = viewOnceMsg?.imageMessage || viewOnceMsg?.videoMessage || viewOnceMsg?.audioMessage
        if (!mediaMsg?.viewOnce) return reply({ text: 'Bukan viewOnce' })
        const type = mediaMsg.mimetype?.includes('image') ? 'image' : mediaMsg.mimetype?.includes('video') ? 'video' : 'audio'
        const stream = await downloadContentFromMessage(mediaMsg, type)
        let buffer = Buffer.from([])
        for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk])
        if (type === 'image') await reply({ image: buffer, caption: mediaMsg.caption || '' })
        else if (type === 'video') await reply({ video: buffer, caption: mediaMsg.caption || '' })
        else await reply({ audio: buffer, mimetype: 'audio/mpeg' })
      } catch { reply({ text: 'Gagal baca viewOnce' }) }
      return
    }

    // ── IQC ───────────────────────────────────────────────────────────────────
    if (text.startsWith('.iqc ')) {
      const query = text.slice(5).trim()
      if (!query) return reply({ text: 'Contoh: .iqc S-pawn' })
      if (db[user]?.limit < 1) return reply({ text: 'Limit habis' })
      db[user].limit -= 1; saveDB(db)
      await react('🕑')
      try {
        const url = `https://zyzzkylin1.vercel.app/api/image/iqc?text=${encodeURIComponent(query)}`
        await reply({ image: { url }, caption: `IQC: ${query}\nSisa limit: ${db[user].limit}` })
        await react('✅')
      } catch { reply({ text: 'Gagal buat IQC' }) }
      return
    }

    // ── MENU ──────────────────────────────────────────────────────────────────
    if (text === '.menu' || text === '.help') {
      const userData = db[user]
      const uptime = (process.uptime() / 60).toFixed(1)
      const menuText = `
╭──❏ 「 S-PAWN BOT v2.0 」
┃
┃ 👤 Nama    : ${userData?.nama || '-'}
┃ 💰 Money   : ${userData?.money?.toLocaleString() || 0}
┃ 🎫 Limit   : ${userData?.limit || 0}
┃ ⏱ Uptime  : ${uptime} menit
┃
┣━━ 🤖 AI COMMANDS ━━━
┃ .ai <tanya>      - Chat AI pintar
┃ .ask <tanya>     - Alias .ai
┃ .aiclear         - Reset history AI
┃ .aion / .aioff   - Toggle auto AI
┃ .roast @user     - Roast seseorang
┃ .quote <tema>    - Quote motivasi
┃ .tl <lang> <txt> - Translate teks
┃ .ringkas <teks>  - Summarize teks
┃ .jelasin <topik> - Jelaskan topik
┃ .caption <tema>  - Caption medsos
┃ .code <request>  - Bantu coding
┃
┣━━ 🎨 MEDIA ━━━━━━━━
┃ .stiker / .s
┃ .toimg / .tomp3
┃ .brat / .bratvid
┃
┣━━ 📥 DOWNLOADER ━━━
┃ .ig / .fb / .tt
┃ .stalktt
┃ .rvo / .iqc
┃
╰──────────────❏
      `.trim()
      const qrisPath = path.join(__dirname, '1000693386.jpg')
      const img = fs.existsSync(qrisPath) ? fs.readFileSync(qrisPath) : { url: 'https://image2url.com/r2/default/images/1773566617514-a9496ea4-0022-4d50-8410-ea3a79a4e262.jpg' }
      await reply({ image: img, caption: menuText, mentions: [user] })
      return
    }
  })

  // ── CONNECTION UPDATE ─────────────────────────────────────────────────────
  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect } = update
    if (connection === 'open') {
      console.clear()
      console.log(chalk.green.bold('✅ BOT TERHUBUNG - AI EDITION v2.0'))
      console.log(chalk.cyan(`📱 Nomor  : ${sock.user.id.split(':')[0]}`))
      console.log(chalk.magenta(`💾 RAM    : ${(process.memoryUsage().heapUsed / 1024 / 1024).toFixed(2)} MB`))
      console.log(chalk.blue(`⏱ Uptime  : ${(process.uptime() / 60).toFixed(1)} menit`))
      console.log(chalk.yellow('\n✨ S-pawn Bot AI Edition siap digunakan!'))
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode
      if (code === DisconnectReason.loggedOut) {
        console.log(chalk.red('❌ Session logout, hapus folder sessions dan restart.'))
      } else {
        console.log(chalk.red('⚠️ Koneksi terputus, mencoba reconnect...'))
        setTimeout(() => startBot(), 3000)
      }
    }
  })

  sock.ev.on('creds.update', saveCreds)
}

// ── RUN ───────────────────────────────────────────────────────────────────────
startBot().catch(err => {
  console.error(chalk.red('Fatal error:'), err)
  setTimeout(() => startBot(), 5000)
})
