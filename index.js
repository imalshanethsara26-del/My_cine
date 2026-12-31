console.log("🚀 Initializing FRAMEPLUSE WA MOVIE BOT (Develop by IMALSHA NETHSARA)...");

const fs = require('fs');
const path = require('path');
const { spawn, exec, execSync } = require('child_process');
const cryptoModule = require('crypto');
const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = Number(process.env.PORT || 3000);

// ================= HEALTH / ROOT ROUTE =================
app.get('/', (req, res) => {
    res.send('FRAMEPLUSE Bot is Alive and Running!');
});

// ================= NGROK CONFIGURATION =================
const NGROK_AUTHTOKEN = process.env.NGROK_AUTHTOKEN || "3NwxVgQW4xWwXVKarbzvV2YvZ4m_71coQjZm1o3FNW1o5uY5S";
const NGROK_DOMAIN = (process.env.NGROK_DOMAIN || "thicket-headboard-wind.ngrok-free.dev").replace(/^https?:\/\//, '');
const BOT_API_KEY = process.env.BOT_API_KEY || "";
const REQUEST_PORTAL_URL = process.env.REQUEST_PORTAL_URL || "https://framepluse.netlify.app";

// Auto-install aria2 & p7zip-full if missing
try {
    execSync('which aria2c || (apt-get update && apt-get install -y aria2)', { stdio: 'ignore' });
    console.log("⚡ Aria2 Fast Downloader is Ready!");
} catch (e) {
    console.log("⚠️ Aria2 check skipped.");
}

let has7z = false;
try {
    execSync('which 7z || (apt-get update && apt-get install -y p7zip-full)', { stdio: 'ignore' });
    has7z = true;
    console.log("📦 7z Archive Tool is Ready!");
} catch (e) {
    console.log("⚠️ 7z not available, falling back to raw parts.");
}

if (!global.crypto) {
    global.crypto = cryptoModule.webcrypto || cryptoModule;
}

const {
    default: makeWASocket,
    useMultiFileAuthState,
    fetchLatestBaileysVersion,
    DisconnectReason,
    delay
} = require('@whiskeysockets/baileys');
const pino = require('pino');
const axios = require('axios');

let sharp = null;
try {
    sharp = require('sharp');
} catch (_) {
    sharp = null;
}

// Configurations
const PHONE_NUMBER = process.env.PHONE_NUMBER || "94740196225";
const API_BASE_URL = (process.env.API_BASE_URL || "https://cinesubz-api-gjty.onrender.com").replace(/\/+$/, '');
const TARGET_GROUP_JID = process.env.TARGET_GROUP_JID || "120363415702929363@g.us";

// Anti-Spam Queue Config
const QUEUE_COOLDOWN_MS = Number(process.env.QUEUE_COOLDOWN_MS || 15 * 60 * 1000);
const USER_WINDOW_MS = Number(process.env.USER_WINDOW_MS || 10 * 60 * 1000);
const USER_MAX_REQUESTS = Number(process.env.USER_MAX_REQUESTS || 5);
const MAX_QUEUE_SIZE = Number(process.env.MAX_QUEUE_SIZE || 30);
const JOB_DELAY_MS = Number(process.env.JOB_DELAY_MS || 10000);
const DEFAULT_SPLIT_PART_MB = Number(process.env.SPLIT_PART_SIZE_MB || 200);
const SPLIT_PART_MIN_DELAY_MS = Math.max(1000, Number(process.env.SPLIT_PART_MIN_DELAY_MS || 1000));
const SPLIT_PART_MAX_DELAY_MS = Math.max(SPLIT_PART_MIN_DELAY_MS, Number(process.env.SPLIT_PART_MAX_DELAY_MS || 15000));
const TASK_TIMEOUT_MS = Number(process.env.TASK_TIMEOUT_MS || 25 * 60 * 1000);

// .movie search session TTL (3 minutes)
const MOVIE_SEARCH_TTL_MS = 3 * 60 * 1000;

const USER_AGENTS = [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2.1 Safari/605.1.15',
    'Mozilla/5.0 (X11; Linux x86_64; rv:125.0) Gecko/20100101 Firefox/125.0',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:124.0) Gecko/20100101 Firefox/124.0'
];

let sock = null;
let isSocketOpen = false;
let reconnecting = false;

const downloadQueue = [];
let isProcessingQueue = false;
let currentActiveTask = null;
let lastErrorMessage = null;
const recentRequestMap = new Map();
const requesterWindowMap = new Map();
const groupCacheMap = new Map();
const movieSearchSessions = new Map();

process.on('uncaughtException', e => console.error('❌ EXCEPTION:', e?.message || e));
process.on('unhandledRejection', e => {
    const msg = e?.message || String(e || '');
    console.error('❌ REJECTION:', msg);
});

const getRandomPartDelayMs = () => {
    return Math.floor(
        SPLIT_PART_MIN_DELAY_MS +
        Math.random() * (SPLIT_PART_MAX_DELAY_MS - SPLIT_PART_MIN_DELAY_MS + 1)
    );
};

const normalizePhoneDigits = (raw) => {
    if (!raw) return null;
    const digits = String(raw).replace(/[^0-9]/g, '');
    if (!digits) return null;
    if (digits.startsWith('94') && digits.length >= 11) return digits;
    if (digits.startsWith('0') && digits.length === 10) return `94${digits.slice(1)}`;
    if (digits.length === 9) return `94${digits}`;
    return digits;
};

const parseSizeGB = (sz) => {
    if (!sz) return 0;
    const m = String(sz).toLowerCase().match(/([\d.]+)/);
    if (!m) return 0;
    const val = parseFloat(m[1]);
    if (String(sz).toLowerCase().includes('mb')) return val / 1024;
    return val;
};

const getGroupParticipantsSet = async (groupJid) => {
    if (!sock || !groupJid || !groupJid.endsWith('@g.us')) return new Set();
    const cached = groupCacheMap.get(groupJid);
    const now = Date.now();
    if (cached && now - cached.fetchedAt < 5 * 60 * 1000) return cached.participantsSet;

    try {
        const meta = await sock.groupMetadata(groupJid);
        const set = new Set();
        for (const p of meta?.participants || []) {
            if (p?.id) set.add(p.id);
            if (p?.jid) set.add(p.jid);
        }
        groupCacheMap.set(groupJid, { participantsSet: set, fetchedAt: now });
        return set;
    } catch (_) {
        return cached?.participantsSet || new Set();
    }
};

const resolveSafeMention = async (groupJid, rawTagNumber) => {
    const digits = normalizePhoneDigits(rawTagNumber);
    if (!digits) return { digits: null, mentions: [], textLine: '' };
    const jid = `${digits}@s.whatsapp.net`;
    const members = await getGroupParticipantsSet(groupJid).catch(() => new Set());
    if (members.has(jid)) {
        return { digits, mentions: [jid], textLine: `\n👤 *Requested by:* @${digits}` };
    }
    return { digits, mentions: [], textLine: `\n👤 *Number:* ${digits}` };
};

const waitForSocketOpen = async (maxWaitMs = 45000) => {
    const start = Date.now();
    while ((!sock || !isSocketOpen) && Date.now() - start < maxWaitMs) {
        await delay(1000);
    }
    if (!sock || !isSocketOpen) throw new Error("WhatsApp socket is not connected");
};

const safeSendMessage = async (jid, content, retries = 3) => {
    let lastErr = null;
    for (let attempt = 1; attempt <= retries; attempt++) {
        try {
            await waitForSocketOpen(45000);
            return await sock.sendMessage(jid, content);
        } catch (err) {
            lastErr = err;
            if (attempt < retries && (content?.mentions?.length || content?.jpegThumbnail)) {
                const fallback = { ...content };
                if (attempt === 2) delete fallback.mentions;
                content = fallback;
            }
            if (attempt < retries) {
                console.log(`⚠️ Send retry ${attempt}/${retries} for ${jid}: ${err?.message || err}`);
                await delay(3000 * attempt);
            }
        }
    }
    throw lastErr;
};

const buildPosterThumbnail = async (posterUrl) => {
    if (!posterUrl) return null;
    try {
        const res = await axios.get(posterUrl, {
            responseType: 'arraybuffer',
            timeout: 15000,
            headers: { 'User-Agent': USER_AGENTS[0] }
        });
        const buf = Buffer.from(res.data);
        if (!buf.length) return null;

        if (sharp) {
            return await sharp(buf)
                .resize(300, 300, { fit: 'cover' })
                .jpeg({ quality: 75 })
                .toBuffer();
        }
        return buf.slice(0, 60000);
    } catch (_) {
        return null;
    }
};

const cleanStorage = () => {
    try {
        fs.readdirSync('./').forEach(f => {
            if (/\.(mp4|mkv|avi|zip|tmp|part|download)$/i.test(f) || f.startsWith('temp_')) {
                try { fs.rmSync(path.join('./', f), { recursive: true, force: true }); } catch (e) {}
            }
        });
        fs.readdirSync(__dirname).forEach(file => {
            if (file.startsWith('temp_')) {
                try { fs.rmSync(path.join(__dirname, file), { recursive: true, force: true }); } catch (e) {}
            }
        });
    } catch (e) {}
};

const pickDownloadItem = (downloads = [], preferredQuality = '') => {
    const filtered = downloads.filter(item => {
        const link = String(item.link || item.url || item.href || '').toLowerCase();
        const qual = String(item.quality || item.name || item.size || '').toLowerCase();
        return !link.includes('telegram.org') && !qual.includes('2160') && !qual.includes('4k');
    });
    if (!filtered.length) return null;

    if (preferredQuality) {
        const pref = preferredQuality.toLowerCase().trim();
        const exact = filtered.find(i => String(i.quality || i.name || '').toLowerCase().includes(pref));
        if (exact && parseSizeGB(exact.size || exact.quality) <= 2.0) return exact;
    }

    for (const q of ['720', '480', '360']) {
        const hit = filtered.find(i => String(i.quality || i.name || '').toLowerCase().includes(q));
        if (hit && parseSizeGB(hit.size || hit.quality) <= 2.0) return hit;
    }
    return filtered[0];
};

// ================= ZIP STORE SPLIT HELPER (.zip PARTS) =================
const wrapPartInZipStore = async (sourcePath, zipPath) => {
    if (!has7z) return null;
    await new Promise((resolve, reject) => {
        const child = spawn('7z', ['a', '-tzip', '-mx=0', zipPath, sourcePath]);
        child.on('error', reject);
        child.on('close', code => code === 0 ? resolve() : reject(new Error(`7z exit ${code}`)));
    });
    return fs.existsSync(zipPath) ? zipPath : null;
};

const splitFileIntoParts = async (filePath, outDir, baseNameWithoutExt, partSizeMb = DEFAULT_SPLIT_PART_MB) => {
    const partBytes = Math.max(50, Number(partSizeMb) || DEFAULT_SPLIT_PART_MB) * 1024 * 1024;
    const totalSize = fs.statSync(filePath).size;
    const totalParts = Math.ceil(totalSize / partBytes);
    const parts = [];

    const fd = fs.openSync(filePath, 'r');
    try {
        let partNum = 1;
        let offset = 0;
        const bufSize = 4 * 1024 * 1024;
        const buf = Buffer.alloc(bufSize);

        while (offset < totalSize) {
            const padNum = String(partNum).padStart(3, '0');
            const rawPartName = `${baseNameWithoutExt}.mp4.${padNum}`;
            const rawPartPath = path.join(outDir, rawPartName);
            const outFd = fs.openSync(rawPartPath, 'w');

            let remaining = Math.min(partBytes, totalSize - offset);
            let written = 0;

            while (remaining > 0) {
                const toRead = Math.min(bufSize, remaining);
                const bytesRead = fs.readSync(fd, buf, 0, toRead, offset);
                if (bytesRead <= 0) break;
                fs.writeSync(outFd, buf, 0, bytesRead);
                offset += bytesRead;
                remaining -= bytesRead;
                written += bytesRead;
            }
            fs.closeSync(outFd);

            const zipFileName = `${baseNameWithoutExt}_Part_${padNum}_of_${String(totalParts).padStart(3, '0')}.zip`;
            const zipPath = path.join(outDir, zipFileName);
            const zipped = await wrapPartInZipStore(rawPartPath, zipPath).catch(() => null);

            const finalPath = zipped || rawPartPath;
            const finalName = zipped ? zipFileName : rawPartName;
            const finalMime = zipped ? 'application/zip' : 'application/octet-stream';

            try { if (zipped) fs.unlinkSync(rawPartPath); } catch (_) {}

            parts.push({
                partNumber: partNum,
                totalParts,
                padNum,
                fileName: finalName,
                filePath: finalPath,
                mimetype: finalMime,
                isZip: Boolean(zipped),
                sizeMB: fs.statSync(finalPath).size / (1024 * 1024)
            });
            partNum++;
        }
    } finally {
        fs.closeSync(fd);
    }
    return parts;
};

// ================= .MOVIE SEARCH & DETAILS HELPERS =================
const searchMoviesFromApi = async (query) => {
    const q = encodeURIComponent(query.trim());
    const endpoints = [
        `${API_BASE_URL}/search?q=${q}`,
        `${API_BASE_URL}/movie/search?q=${q}`,
        `${API_BASE_URL}/movies?search=${q}`
    ];

    for (const endpoint of endpoints) {
        try {
            const res = await axios.get(endpoint, { timeout: 30000 });
            const raw = res.data?.data || res.data?.results || res.data?.movies || res.data || [];
            const list = Array.isArray(raw) ? raw : (Array.isArray(raw.items) ? raw.items : []);
            if (list.length) {
                return list.slice(0, 10).map(item => ({
                    title: item.title || item.name || item.movieTitle || 'Untitled',
                    year: item.year || item.release_year || '',
                    rating: item.rating || item.imdb || '',
                    quality: item.quality || '',
                    url: item.url || item.link || item.sourceUrl || '',
                    type: String(item.type || '').toLowerCase().includes('tv') ? 'tv' : 'movie'
                }));
            }
        } catch (_) {}
    }
    return [];
};

const fetchMovieDetailsFromApi = async (movieItem) => {
    if (!movieItem?.url) return movieItem;
    const encoded = encodeURIComponent(movieItem.url);
    const endpoints = [
        `${API_BASE_URL}/movie?url=${encoded}`,
        `${API_BASE_URL}/details?url=${encoded}`,
        `${API_BASE_URL}/info?url=${encoded}`
    ];

    for (const endpoint of endpoints) {
        try {
            const res = await axios.get(endpoint, { timeout: 30000 });
            const info = res.data?.data || res.data?.result || res.data || {};
            if (info && (info.title || info.plot || info.description || info.downloads)) {
                return {
                    ...movieItem,
                    title: info.title || movieItem.title,
                    year: info.year || movieItem.year,
                    rating: info.rating || info.imdb || movieItem.rating,
                    genres: Array.isArray(info.genres) ? info.genres.join(', ') : (info.genres || ''),
                    runtime: info.runtime || info.duration || '',
                    plot: info.plot || info.description || info.synopsis || '',
                    downloads: info.downloads || info.download_links || info.links || []
                };
            }
        } catch (_) {}
    }
    return movieItem;
};

const resolveDownloadLinkIfNeeded = async (task) => {
    if (task.downloadLink) return task.downloadLink;

    const targetUrl = task.episodeUrl || task.sourceUrl;
    if (!targetUrl) throw new Error("Download link, episodeUrl, or sourceUrl missing");

    const endpoints = task.type === 'tv'
        ? [
            `${API_BASE_URL}/tv/dl?url=${encodeURIComponent(targetUrl)}${task.season ? `&season=${task.season}` : ''}${task.episode ? `&episode=${task.episode}` : ''}`,
            `${API_BASE_URL}/dl?url=${encodeURIComponent(targetUrl)}`
          ]
        : [`${API_BASE_URL}/dl?url=${encodeURIComponent(targetUrl)}`];

    let lastErr = null;
    for (const endpoint of endpoints) {
        try {
            const res = await axios.get(endpoint, { timeout: 90000 });
            const payload = res.data?.data || res.data?.result || res.data || {};
            const list = payload.downloads || payload.download_links || payload.links || [];
            const chosen = pickDownloadItem(list, task.quality);
            const url = chosen?.url || chosen?.link || chosen?.href;
            if (url) return url;
        } catch (err) {
            lastErr = err;
            const status = err?.response?.status;
            if (status !== 422 && status !== 404) throw err;
        }
    }
    throw lastErr || new Error("No valid download URL resolved");
};

const downloadFileFast = async (u, d) => {
    console.log("\n🚀 [ANTI-LIMIT DOWNLOAD STARTED] Target URL:", u);

    return new Promise((res, rej) => {
        const dir = path.dirname(d);
        const file = path.basename(d);
        const randomUA = USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];

        const args = [
            '-x', '16', '-s', '16', '-j', '16',
            '--max-connection-per-server=16',
            '--split=16',
            '--min-split-size=1M',
            `--user-agent=${randomUA}`,
            '--header=Referer: https://pixeldrain.com/',
            '--check-certificate=false',
            '--summary-interval=5',
            '-d', dir, '-o', file, u
        ];

        const child = spawn('aria2c', args);
        child.on('error', err => rej(err));
        child.on('close', (code) => {
            if (code === 0 && fs.existsSync(d) && fs.statSync(d).size > 1000000) {
                const szMB = (fs.statSync(d).size / (1024 * 1024)).toFixed(2);
                console.log(`\n✅ [DOWNLOAD COMPLETE] File Size: ${szMB} MB\n`);
                res(true);
            } else {
                rej(new Error(`aria2c failed with code ${code}`));
            }
        });
    });
};

const pruneOldEntries = (now = Date.now()) => {
    for (const [k, ts] of recentRequestMap.entries()) {
        if (now - ts > QUEUE_COOLDOWN_MS) recentRequestMap.delete(k);
    }
    for (const [k, list] of requesterWindowMap.entries()) {
        const fresh = list.filter(t => now - t < USER_WINDOW_MS);
        if (fresh.length) requesterWindowMap.set(k, fresh);
        else requesterWindowMap.delete(k);
    }
    for (const [k, session] of movieSearchSessions.entries()) {
        if (now > session.expiresAt) movieSearchSessions.delete(k);
    }
};

// ================= LIVE BOT STATUS ENDPOINT =================
app.get('/api/bot/status', (req, res) => {
    const activeJob = isProcessingQueue ? 1 : 0;
    const queuedCount = downloadQueue.length;
    res.json({
        status: true,
        whatsapp_online: Boolean(sock && isSocketOpen),
        is_processing: isProcessingQueue,
        queued_count: queuedCount,
        total_active_movies: activeJob + queuedCount,
        current_movie: currentActiveTask ? {
            title: currentActiveTask.movieTitle,
            quality: currentActiveTask.quality || null,
            type: currentActiveTask.type,
            splitParts: Boolean(currentActiveTask.splitParts),
            activePart: currentActiveTask.activePart || null
        } : null,
        last_error: lastErrorMessage,
        target_group_jid: TARGET_GROUP_JID,
        updated_at: Date.now()
    });
});

// ================= WEBHOOK ENDPOINT FOR FRAMEPLUSE FRONTEND =================
app.post('/api/bot/send-movie', (req, res) => {
    if (BOT_API_KEY && req.headers['x-bot-key'] !== BOT_API_KEY) {
        return res.status(401).json({ status: false, error: "Unauthorized" });
    }

    const body = req.body || {};
    const movieTitle = body.movieTitle || body.title || "Selected Media";
    const sourceUrl = body.sourceUrl || body.series || "";
    const episodeUrl = body.episodeUrl || body.episode_url || "";
    const downloadLink = body.downloadLink || "";
    const downloadsArray = Array.isArray(body.downloads) ? body.downloads : [];
    const targetJid = body.whatsappJid || body.groupJid || TARGET_GROUP_JID;
    const tagNumber = body.tagNumber || body.userPhone || "";
    const quality = body.quality || "";
    const type = body.type === 'tv' ? 'tv' : 'movie';
    const season = body.season || null;
    const episode = body.episode || null;
    const posterUrl = body.posterUrl || body.poster || null;

    const splitParts = Boolean(
        body.splitParts === true ||
        String(body.splitMode || '').toLowerCase() === '200mb'
    );
    const partSizeMb = Number(body.partSizeMb) > 0 ? Number(body.partSizeMb) : DEFAULT_SPLIT_PART_MB;

    const pickedFromBody = !downloadLink && downloadsArray.length
        ? (pickDownloadItem(downloadsArray, quality)?.url || pickDownloadItem(downloadsArray, quality)?.link || "")
        : "";
    const resolvedInitialLink = downloadLink || pickedFromBody;

    if (!resolvedInitialLink && !episodeUrl && !sourceUrl) {
        return res.status(400).json({ status: false, error: "Download link, episodeUrl, or sourceUrl missing" });
    }

    const now = Date.now();
    pruneOldEntries(now);

    if (downloadQueue.length >= MAX_QUEUE_SIZE) {
        return res.status(429).json({
            status: false,
            code: 'QUEUE_FULL',
            message_si: 'Queue එක full වෙලා. ටික වෙලාවකින් ආයෙත් try කරන්න.'
        });
    }

    const clientIp = (req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
    const requesterKey = normalizePhoneDigits(tagNumber) || clientIp || targetJid;
    const hits = requesterWindowMap.get(requesterKey) || [];
    if (hits.length >= USER_MAX_REQUESTS) {
        const retryAfterSec = Math.max(10, Math.ceil((USER_WINDOW_MS - (now - hits[0])) / 1000));
        return res.status(429).json({
            status: false,
            code: 'RATE_LIMIT_REACHED',
            retry_after_sec: retryAfterSec,
            message_si: `Request limit reach වෙලා. තත්පර ${retryAfterSec}කින් try කරන්න.`
        });
    }

    const dedupeKey = `${targetJid}|${type}|${episodeUrl || sourceUrl || resolvedInitialLink}|${season || ''}|${episode || ''}|${quality.toLowerCase()}|${splitParts ? partSizeMb : 'single'}`;
    const lastSeen = recentRequestMap.get(dedupeKey);
    if (lastSeen && now - lastSeen < QUEUE_COOLDOWN_MS) {
        const retryAfterSec = Math.ceil((QUEUE_COOLDOWN_MS - (now - lastSeen)) / 1000);
        return res.status(409).json({
            status: false,
            code: 'DUPLICATE_COOLDOWN',
            retry_after_sec: retryAfterSec,
            message_si: `මේක දැනටම queue/cooldown එකේ තියෙනවා (${retryAfterSec}s).`
        });
    }

    recentRequestMap.set(dedupeKey, now);
    requesterWindowMap.set(requesterKey, [...hits, now]);

    downloadQueue.push({
        _dedupeKey: dedupeKey,
        targetJid,
        tagNumber,
        movieTitle,
        quality,
        type,
        season,
        episode,
        posterUrl,
        skipThumbnail: false,
        fileSize: body.fileSize || "N/A",
        sourceUrl,
        episodeUrl,
        downloadLink: resolvedInitialLink,
        splitParts,
        partSizeMb
    });

    res.status(202).json({
        status: true,
        queued: true,
        queue_position: downloadQueue.length + (isProcessingQueue ? 1 : 0),
        whatsapp_connected: isSocketOpen,
        splitParts,
        partSizeMb,
        message: "Added to FRAMEPLUSE bot queue successfully!"
    });

    processQueue();
});

// ================= PER-PART QUEUE SENDER (1-15s RANDOM REST) =================
async function sendPartsSequentially(task, tagInfo, parts, actualSizeMB, thumb, epTag) {
    const partQueue = [...parts];
    while (partQueue.length > 0) {
        const part = partQueue.shift();
        const partLabel = `Part ${part.partNumber}/${part.totalParts}`;
        task.activePart = partLabel;

        const caption =
            `🎬 *MOVIE PART READY!* 🍿\n\n` +
            `📌 *Title:* *${task.movieTitle}${epTag}*\n` +
            `🧩 *Part:* *${partLabel}* (${part.padNum})\n` +
            (task.quality ? `🎞️ *Quality:* ${task.quality}\n` : '') +
            `📦 *Part Size:* ${part.sizeMB.toFixed(2)} MB (Total: ${actualSizeMB.toFixed(2)} MB)${tagInfo.textLine}\n` +
            `🌐 *Request Portal:* ${REQUEST_PORTAL_URL}\n\n` +
            `━━━━━━━━━━━━━━━━━━\n` +
            `🤖 *FRAMEPLUSE WA BOT*\n` +
            `👤 *Develop by IMALSHA NETHSARA*`;

        const docPayload = {
            document: { url: part.filePath },
            fileName: part.fileName,
            mimetype: part.mimetype || 'application/zip',
            caption,
            mentions: tagInfo.mentions
        };
        if (thumb) docPayload.jpegThumbnail = thumb;

        console.log(`📤 [PART QUEUE] Sending ${part.fileName} (${part.sizeMB.toFixed(2)} MB)...`);
        await safeSendMessage(task.targetJid, docPayload, 3);
        console.log(`✅ [PART QUEUE] ${part.fileName} sent!`);

        if (partQueue.length > 0) {
            const restMs = getRandomPartDelayMs();
            console.log(`🛌 [PART QUEUE] Resting ${(restMs / 1000).toFixed(1)}s before next part...`);
            await delay(restMs);
        }
    }
    task.activePart = null;
}

// ================= QUEUE PROCESSOR =================
async function runTaskWithTimeout(task, tagInfo) {
    const splitNote = task.splitParts
        ? `\n(ඔබ ඉල්ලූ පරිදි ZIP parts වශයෙන් upload කරනු ලැබේ)`
        : '';

    await safeSendMessage(task.targetJid, {
        text: `⏳ *"${task.movieTitle}"* request එක ලැබුණා! පෝලිමට එකතු විය.${tagInfo.textLine}\n\nසර්වර් එකෙන් ඩවුන්ලෝඩ් වීම ඉක්මනින් ආරම්භ වේ...${splitNote}`,
        mentions: tagInfo.mentions
    });

    let finalUrl = await resolveDownloadLinkIfNeeded(task);

    cleanStorage();
    const tFolder = path.join(__dirname, "temp_" + Date.now());
    fs.mkdirSync(tFolder, { recursive: true });
    const baseName = task.movieTitle.replace(/[^a-zA-Z0-9 ]/g, '').trim().replace(/\s+/g, '_') || 'movie';
    const cleanFileName = `${baseName}.mp4`;
    const tPath = path.join(tFolder, cleanFileName);

    try {
        await downloadFileFast(finalUrl, tPath);
    } catch (dlErr) {
        if (task.episodeUrl || task.sourceUrl) {
            console.log("⚠️ Cached/initial link failed, re-resolving fresh link...");
            const retryTask = { ...task, downloadLink: "" };
            finalUrl = await resolveDownloadLinkIfNeeded(retryTask);
            await downloadFileFast(finalUrl, tPath);
        } else {
            throw dlErr;
        }
    }

    const actualSizeMB = fs.statSync(tPath).size / (1024 * 1024);
    if (!task.splitParts && actualSizeMB > 2000) {
        await safeSendMessage(task.targetJid, {
            text: `❌ *"${task.movieTitle}"* size (${actualSizeMB.toFixed(2)} MB) 2GB ඉක්මවන නිසා WhatsApp එකට යැවිය නොහැක.`,
            mentions: tagInfo.mentions
        });
        throw new Error("File too large");
    }

    const thumb = !task.skipThumbnail ? await buildPosterThumbnail(task.posterUrl) : null;
    const epTag = task.type === 'tv' && (task.season || task.episode)
        ? ` (S${task.season || '?'}E${task.episode || '?'})`
        : '';

    if (task.splitParts) {
        const parts = await splitFileIntoParts(tPath, tFolder, baseName, task.partSizeMb);
        await sendPartsSequentially(task, tagInfo, parts, actualSizeMB, thumb, epTag);
    } else {
        const docMsg =
            `🎬 *MOVIE READY!* 🍿\n\n` +
            `📌 *Title:* *${task.movieTitle}${epTag}*\n` +
            (task.quality ? `🎞️ *Quality:* ${task.quality}\n` : '') +
            `📦 *Size:* ${actualSizeMB.toFixed(2)} MB${tagInfo.textLine}\n` +
            `🌐 *Request Portal:* ${REQUEST_PORTAL_URL}\n\n` +
            `━━━━━━━━━━━━━━━━━━\n` +
            `🤖 *FRAMEPLUSE WA BOT*\n` +
            `👤 *Develop by IMALSHA NETHSARA*`;

        const docPayload = {
            document: { url: tPath },
            fileName: cleanFileName,
            mimetype: 'video/mp4',
            caption: docMsg,
            mentions: tagInfo.mentions
        };
        if (thumb) docPayload.jpegThumbnail = thumb;
        await safeSendMessage(task.targetJid, docPayload, 3);
    }
}

async function processQueue() {
    if (isProcessingQueue || downloadQueue.length === 0 || !sock || !isSocketOpen) return;
    isProcessingQueue = true;

    const task = downloadQueue.shift();
    currentActiveTask = task;
    const tagInfo = await resolveSafeMention(task.targetJid, task.tagNumber);

    let timer = null;
    try {
        await Promise.race([
            runTaskWithTimeout(task, tagInfo),
            new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error("Task timeout exceeded")), TASK_TIMEOUT_MS);
            })
        ]);
        lastErrorMessage = null;
        console.log("✅ [SUCCESS] Document Upload Complete!");
    } catch (err) {
        lastErrorMessage = err?.message || String(err);
        console.error("❌ Queue Task Error:", lastErrorMessage);
        if (task?._dedupeKey) {
            recentRequestMap.delete(task._dedupeKey);
        }
        await safeSendMessage(task.targetJid, {
            text: `❌ *"${task.movieTitle}"* ඩවුන්ලෝඩ්/අප්ලෝඩ් දෝෂයක් නිසා queue එක cancel විය. නැවත try කරන්න.${tagInfo.textLine}`,
            mentions: tagInfo.mentions
        }, 1).catch(() => {});
    } finally {
        if (timer) clearTimeout(timer);
        currentActiveTask = null;
        cleanStorage();
        if (downloadQueue.length > 0) {
            console.log(`⏱️ Waiting ${JOB_DELAY_MS / 1000}s before next item...`);
            setTimeout(() => {
                isProcessingQueue = false;
                processQueue();
            }, JOB_DELAY_MS);
        } else {
            isProcessingQueue = false;
        }
    }
}

// ================= WHATSAPP BOT START =================
async function startBot() {
    cleanStorage();

    try {
        const sessionFolder = './session';
        if (!fs.existsSync(sessionFolder)) fs.mkdirSync(sessionFolder, { recursive: true });

        const rootCreds = path.join(__dirname, 'creds.json');
        const sessionCreds = path.join(sessionFolder, 'creds.json');
        if (fs.existsSync(rootCreds) && !fs.existsSync(sessionCreds)) {
            fs.copyFileSync(rootCreds, sessionCreds);
            console.log("📁 Copied root creds.json to ./session/");
        }

        const { state, saveCreds } = await useMultiFileAuthState(sessionFolder);
        const { version, isLatest } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined, isLatest: false }));
        console.log(`ℹ️ WA Version: ${version ? version.join('.') : 'default'} (latest: ${isLatest})`);

        let pairingRequested = false;

        sock = makeWASocket({
            version,
            logger: pino({ level: 'silent' }),
            printQRInTerminal: false,
            auth: state,
            browser: ['Mac OS', 'Chrome', '124.0.0.0'],
            markOnlineOnConnect: false,
            mediaUploadTimeoutMs: 1200000,
            connectTimeoutMs: 1200000,
            keepAliveIntervalMs: 30000
        });

        sock.ev.on('creds.update', saveCreds);

        sock.ev.on('connection.update', async u => {
            const { connection: c, lastDisconnect: l } = u;
            if (c) console.log('🔄 [BOT STATUS]:', c);

            if (c === 'connecting' && !sock.authState.creds.registered && !pairingRequested) {
                pairingRequested = true;
                await delay(2500);
                try {
                    const cleanPhone = String(PHONE_NUMBER || '').replace(/[^0-9]/g, '');
                    const code = await sock.requestPairingCode(cleanPhone);
                    console.log(`\n🔑 PAIRING CODE: ${code?.match(/.{1,4}/g)?.join('-') || code}\n`);
                } catch (err) {
                    console.error("❌ Failed to generate pairing code:", err?.message || err);
                    pairingRequested = false;
                }
            }

            if (c === 'open') {
                isSocketOpen = true;
                reconnecting = false;
                console.log('\n✅ FRAMEPLUSE WA BOT IS ONLINE (Develop by IMALSHA NETHSARA)!\n');
                processQueue();
            }

            if (c === 'close') {
                isSocketOpen = false;
                const st = l?.error?.output?.statusCode;
                const payloadErr = l?.error?.output?.payload;
                console.log(`⚠️ Connection closed with status: ${st}`);
                if (payloadErr) console.log('ℹ️ Disconnect payload:', payloadErr);

                if (st === DisconnectReason.loggedOut) {
                    console.log("🛑 Logged out. Clearing ./session...");
                    try { fs.rmSync(sessionFolder, { recursive: true, force: true }); } catch (_) {}
                }

                if (!reconnecting) {
                    reconnecting = true;
                    setTimeout(() => {
                        reconnecting = false;
                        startBot();
                    }, st === 405 ? 10000 : 5000);
                }
            }
        });

        sock.ev.on('messages.upsert', async d => {
            try {
                const msg = d.messages?.[0];
                if (!msg || !msg.message || msg.key.fromMe) return;
                const from = msg.key.remoteJid;
                const sender = msg.key.participant || from;
                const text = (msg.message.conversation || msg.message.extendedTextMessage?.text || '').trim();
                const lower = text.toLowerCase();

                if (lower === '.jid') {
                    await safeSendMessage(from, {
                        text: `📌 *JID:*\n\`${from}\`\n\n🤖 *FRAMEPLUSE WA BOT*\n👤 *Develop by IMALSHA NETHSARA*`
                    });
                    return;
                }

                if (lower.startsWith('.movie')) {
                    const query = text.slice(6).trim();
                    if (!query) {
                        await safeSendMessage(from, {
                            text: `🎬 *Usage:* \`.movie <movie name>\`\nExample: \`.movie Avatar\``
                        });
                        return;
                    }

                    const results = await searchMoviesFromApi(query);
                    if (!results.length) {
                        await safeSendMessage(from, {
                            text: `❌ *"${query}"* සඳහා results හමු නොවීය.`
                        });
                        return;
                    }

                    const sessionKey = `${from}:${sender}`;
                    movieSearchSessions.set(sessionKey, {
                        results,
                        expiresAt: Date.now() + MOVIE_SEARCH_TTL_MS
                    });

                    const listText = results
                        .map((m, idx) => `${idx + 1}. *${m.title}*${m.year ? ` (${m.year})` : ''}${m.rating ? ` ⭐ ${m.rating}` : ''}`)
                        .join('\n');

                    await safeSendMessage(from, {
                        text: `🔎 *Search Results for:* *${query}*\n\n${listText}\n\n🔢 අදාළ Movie එකේ *number* එක reply කරන්න (විනාඩි 3ක් ඇතුළත).`
                    });
                    return;
                }

                if (/^[0-9]{1,2}$/.test(text)) {
                    const sessionKey = `${from}:${sender}`;
                    const session = movieSearchSessions.get(sessionKey);
                    if (session && Date.now() <= session.expiresAt) {
                        const index = parseInt(text, 10) - 1;
                        const picked = session.results[index];
                        if (picked) {
                            movieSearchSessions.delete(sessionKey);
                            const details = await fetchMovieDetailsFromApi(picked);
                            const chosenDl = pickDownloadItem(details.downloads || [], '');
                            const dlUrl = chosenDl?.url || chosenDl?.link || chosenDl?.href || '';

                            const infoMsg =
                                `🎬 *${details.title}*\n` +
                                (details.year ? `📅 *Year:* ${details.year}\n` : '') +
                                (details.rating ? `⭐ *Rating:* ${details.rating}\n` : '') +
                                (details.genres ? `🎭 *Genres:* ${details.genres}\n` : '') +
                                (details.runtime ? `⏱️ *Runtime:* ${details.runtime}\n` : '') +
                                (details.plot ? `\n📝 *Story:* ${details.plot}\n` : '') +
                                (dlUrl ? `\n⬇️ *Download:* ${dlUrl}` : (details.url ? `\n🔗 *Link:* ${details.url}` : ''));

                            await safeSendMessage(from, { text: infoMsg });

                            const initialLink = dlUrl || '';
                            if (initialLink || details.url) {
                                const dedupeKey = `${TARGET_GROUP_JID}|movie|${details.url || initialLink}|||single`;
                                downloadQueue.push({
                                    _dedupeKey: dedupeKey,
                                    targetJid: TARGET_GROUP_JID,
                                    tagNumber: '',
                                    movieTitle: details.title,
                                    quality: chosenDl?.quality || '',
                                    type: 'movie',
                                    season: null,
                                    episode: null,
                                    posterUrl: null,
                                    skipThumbnail: true,
                                    fileSize: chosenDl?.size || 'N/A',
                                    sourceUrl: details.url || '',
                                    episodeUrl: '',
                                    downloadLink: initialLink,
                                    splitParts: false,
                                    partSizeMb: DEFAULT_SPLIT_PART_MB
                                });
                                await safeSendMessage(from, {
                                    text: `⏳ *"${details.title}"* queue එකට එකතු වුණා. Poster නැතුව document එක group එකට එයි.`
                                });
                                processQueue();
                            }
                        }
                    }
                }
            } catch (e) {
                console.error("❌ Message Processing Error:", e?.message || e);
            }
        });
    } catch (e) {
        console.error("❌ Bot Fatal Error:", e?.message || e);
    }
}

// Start Express Server & Auto-Install Ngrok Static Tunnel
const ensureNgrokAndStart = () => {
    const installAndRun = `
        if ! command -v ngrok >/dev/null 2>&1; then
            echo "📦 Installing ngrok binary..."
            curl -fsSL https://ngrok-agent.s3.amazonaws.com/ngrok.asc | tee /etc/apt/trusted.gpg.d/ngrok.asc >/dev/null &&
            echo "deb https://ngrok-agent.s3.amazonaws.com buster main" | tee /etc/apt/sources.list.d/ngrok.list >/dev/null &&
            apt-get -qq update && apt-get -qq install -y ngrok
        fi &&
        ngrok config add-authtoken ${NGROK_AUTHTOKEN} &&
        ngrok http ${PORT} --url=https://${NGROK_DOMAIN}
    `;
    const ngrokProcess = exec(installAndRun, { shell: '/bin/bash' });
    ngrokProcess.stdout?.on('data', d => process.stdout.write(d));
    ngrokProcess.stderr?.on('data', d => process.stderr.write(d));
    console.log(`🌐 WEBHOOK: https://${NGROK_DOMAIN}/api/bot/send-movie`);
};

app.listen(PORT, () => {
    console.log(`🚀 Bot Webhook Server running on port ${PORT}`);
    ensureNgrokAndStart();
});

setInterval(() => {}, 3600000);
startBot();
