const {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  VoiceConnectionStatus,
  EndBehaviorType,
  StreamType,
  entersState
} = require("@discordjs/voice");
const prism = require("prism-media");
const { Readable, Transform } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const ffmpegPath = require("ffmpeg-static");

const sessions = new Map();
const MAX_UTTERANCE_MS = 12000;
const MIN_AUDIO_BYTES = 60000;

function makeWav(pcm, sampleRate = 48000, channels = 2, bitDepth = 16) {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * channels * bitDepth / 8;
  const blockAlign = channels * bitDepth / 8;
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitDepth, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

async function transcribeAudio(wavBuffer, signal) {
  if (!process.env.GROQ_API_KEY) throw new Error("GROQ_API_KEY is not configured.");
  const form = new FormData();
  form.append("file", new Blob([wavBuffer], { type: "audio/wav" }), "voice.wav");
  form.append("model", process.env.GROQ_STT_MODEL || "whisper-large-v3-turbo");
  form.append("response_format", "json");
  form.append("language", "en");

  const response = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: "Bearer " + process.env.GROQ_API_KEY },
    body: form,
    signal: signal || AbortSignal.timeout(25000)
  });
  if (!response.ok) throw new Error("Groq transcription returned HTTP " + response.status);
  const data = await response.json();
  return String(data.text || "").trim();
}

async function slowAudio(wavBuffer) {
  const configuredSpeed = Number(process.env.GROQ_TTS_SPEED || 0.75);
  const speed = Number.isFinite(configuredSpeed) ? Math.min(1, Math.max(0.5, configuredSpeed)) : 0.75;
  const configuredPitch = Number(process.env.GROQ_TTS_PITCH || 0.92);
  const pitch = Number.isFinite(configuredPitch) ? Math.min(1.1, Math.max(0.8, configuredPitch)) : 0.92;
  if (speed >= 0.999 && pitch >= 0.999) return wavBuffer;
  if (!ffmpegPath) throw new Error("FFmpeg is unavailable; install the ffmpeg-static package.");

  return new Promise((resolve, reject) => {
    const ffmpeg = spawn(ffmpegPath, [
      "-hide_banner",
      "-loglevel", "error",
      "-i", "pipe:0",
      "-filter:a", "asetrate=48000*" + pitch + ",aresample=48000,atempo=" + speed,
      "-c:a", "pcm_s16le",
      "-f", "wav",
      "pipe:1"
    ], { stdio: ["pipe", "pipe", "pipe"] });

    const output = [];
    const errors = [];
    ffmpeg.stdout.on("data", chunk => output.push(chunk));
    ffmpeg.stderr.on("data", chunk => errors.push(chunk));
    ffmpeg.once("error", reject);
    ffmpeg.once("close", code => {
      if (code === 0) resolve(Buffer.concat(output));
      else reject(new Error("FFmpeg audio slowdown failed: " + Buffer.concat(errors).toString("utf8").slice(0, 400)));
    });
    ffmpeg.stdin.on("error", () => {});
    ffmpeg.stdin.end(wavBuffer);
  });
}

async function createSpeech(text, session) {
  if (!process.env.GROQ_API_KEY) throw new Error("GROQ_API_KEY is not configured.");
  const response = await fetch("https://api.groq.com/openai/v1/audio/speech", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + process.env.GROQ_API_KEY,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: process.env.GROQ_TTS_MODEL || "canopylabs/orpheus-v1-english",
      voice: session.voice || process.env.GROQ_TTS_VOICE || "troy",
      input: "[calm, measured, low-pitched] " + String(text).slice(0, 155),
      response_format: "wav",
      sample_rate: 48000,
    }),
    signal: AbortSignal.timeout(30000)
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 500);
    throw new Error("Groq speech generation returned HTTP " + response.status + (detail ? ": " + detail : ""));
  }
  return slowAudio(Buffer.from(await response.arrayBuffer()));
}

function splitSpeech(text) {
  const clean = String(text || "").replace(/\\s+/g, " ").trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [clean];
  const chunks = [];
  let current = "";
  for (const sentence of sentences) {
    const part = sentence.trim();
    if (!part) continue;
    if ((current + " " + part).trim().length <= 190) {
      current = (current + " " + part).trim();
      continue;
    }
    if (current) chunks.push(current);
    current = "";
    let remaining = part;
    while (remaining.length > 190) {
      const splitAt = remaining.lastIndexOf(" ", 190);
      const cut = splitAt > 40 ? splitAt : 190;
      chunks.push(remaining.slice(0, cut).trim());
      remaining = remaining.slice(cut).trim();
    }
    current = remaining;
  }
  if (current) chunks.push(current);
  return chunks;
}



const OPENVIBE_API_BASE = "https://openvibe.tools/api/v1";
const OPENVIBE_CONVERSION_TIMEOUT_MS = 120000;

let openVibeToken = null;
let openVibeTokenExpiresAt = 0;
let openVibeTokenRequest = null;

async function getOpenVibeAccessToken(signal) {
  const appId = process.env.OPENVIBE_APP_ID;
  const appSecret = process.env.OPENVIBE_APP_SECRET;
  if (!appId || !appSecret) throw new Error("OPENVIBE_APP_ID and OPENVIBE_APP_SECRET must both be configured.");
  if (openVibeToken && Date.now() < openVibeTokenExpiresAt - 60000) return openVibeToken;
  if (openVibeTokenRequest) return openVibeTokenRequest;
  openVibeTokenRequest = (async () => {
    const body = new URLSearchParams({
      grant_type: "client_credentials",
      client_id: appId,
      client_secret: appSecret,
      audience: "openvibe.tools",
      scope: "tools.tool.run"
    });
    const response = await fetch("https://openvibe.network/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body,
      signal: signal || AbortSignal.timeout(15000)
    });
    const raw = await response.text();
    let data = {};
    try { data = raw ? JSON.parse(raw) : {}; } catch {}
    if (!response.ok || !data.access_token) {
      const detail = String(data.detail || data.error_description || data.error || raw || "No access token returned.").slice(0, 400);
      throw new Error("OpenVibe token exchange returned HTTP " + response.status + ": " + detail);
    }
    const expiresIn = Math.max(60, Number(data.expires_in) || 300);
    openVibeToken = data.access_token;
    openVibeTokenExpiresAt = Date.now() + expiresIn * 1000;
    return openVibeToken;
  })();
  try { return await openVibeTokenRequest; }
  finally { openVibeTokenRequest = null; }
}

async function getOpenVibeAuthHeaders(extra = {}, signal) {
  const token = await getOpenVibeAccessToken(signal);
  return { Authorization: "Bearer " + token, ...extra };
}

async function readResponseBuffer(response, maxBytes, label) {
  if (!response.body) throw new Error(label + " returned an empty response.");
  const chunks = [];
  let total = 0;
  for await (const chunk of response.body) {
    total += chunk.length;
    if (total > maxBytes) throw new Error(label + " exceeded the " + Math.round(maxBytes / 1024 / 1024) + " MB limit.");
    chunks.push(Buffer.from(chunk));
  }
  if (!total) throw new Error(label + " returned an empty file.");
  return Buffer.concat(chunks, total);
}

function getJobState(value, depth = 0) {
  if (!value || typeof value !== "object" || depth > 5) return null;
  const state = String(value.state || value.status || "").toLowerCase();
  if (["succeeded", "success", "completed", "failed", "error", "cancelled", "canceled"].includes(state)) return state;
  for (const key of ["job", "data", "result", "event"]) {
    const found = getJobState(value[key], depth + 1);
    if (found) return found;
  }
  return null;
}

async function waitForOpenVibeJob(jobId, signal) {
  const response = await fetch(OPENVIBE_API_BASE + "/jobs/" + encodeURIComponent(jobId) + "/events", {
    headers: await getOpenVibeAuthHeaders({ Accept: "text/event-stream" }, signal),
    signal
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 400);
    throw new Error("OpenVibe job stream returned HTTP " + response.status + (detail ? ": " + detail : ""));
  }
  if (!response.body) throw new Error("OpenVibe returned no job event stream.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let eventName = "";
  let dataLines = [];

  const processEvent = () => {
    if (!dataLines.length) { eventName = ""; return null; }
    const raw = dataLines.join("\n");
    dataLines = [];
    const name = eventName;
    eventName = "";
    let payload;
    try { payload = JSON.parse(raw); } catch { return null; }
    let state = getJobState(payload);
    if (!state && /^(done|complete|completed|succeeded)$/i.test(name)) state = "succeeded";
    if (!state && /^(failed|error|cancelled|canceled)$/i.test(name)) state = name.toLowerCase();
    return { state, payload };
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      pending += decoder.decode(value || new Uint8Array(), { stream: !done });
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() || "";
      for (const line of lines) {
        if (!line) {
          const event = processEvent();
          if (event?.state === "succeeded" || event?.state === "success" || event?.state === "completed") return event.payload;
          if (event && ["failed", "error", "cancelled", "canceled"].includes(event.state)) {
            throw new Error("OpenVibe conversion job ended with state " + event.state + ".");
          }
        } else if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
      if (done) break;
    }
    const finalEvent = processEvent();
    if (finalEvent?.state === "succeeded" || finalEvent?.state === "success" || finalEvent?.state === "completed") return finalEvent.payload;
    if (finalEvent && ["failed", "error", "cancelled", "canceled"].includes(finalEvent.state)) {
      throw new Error("OpenVibe conversion job ended with state " + finalEvent.state + ".");
    }
    throw new Error("OpenVibe job event stream closed before reporting completion.");
  } finally {
    reader.releaseLock();
  }
}

async function convertWithOpenVibe(inputBuffer, filename, signal) {
  if (!(process.env.OPENVIBE_APP_ID && process.env.OPENVIBE_APP_SECRET)) return null;

  const form = new FormData();
  const extension = path.extname(filename).toLowerCase();
  const mimeByExtension = {
    ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg",
    ".oga": "audio/ogg", ".opus": "audio/opus", ".webm": "audio/webm",
    ".m4a": "audio/mp4", ".aac": "audio/aac", ".flac": "audio/flac"
  };
  form.append("file", new Blob([inputBuffer], { type: mimeByExtension[extension] || "application/octet-stream" }), filename);
  form.append("input", JSON.stringify({ bitrate: 128, channels: 2 }));

  const response = await fetch(OPENVIBE_API_BASE + "/tools/opus/run", {
    method: "POST",
    headers: await getOpenVibeAuthHeaders({
      Accept: "application/json",
      "Idempotency-Key": randomUUID()
    }, signal),
    body: form,
    signal
  });

  if (!response.ok && response.status !== 202) {
    const retryAfter = response.headers.get("retry-after");
    const detail = (await response.text().catch(() => "")).slice(0, 500);
    const rateInfo = response.status === 429 ? " Retry-After: " + (retryAfter || "not supplied") + "." : "";
    throw new Error("OpenVibe conversion returned HTTP " + response.status + "." + rateInfo + (detail ? " " + detail : ""));
  }

  let payload = {};
  if (response.status !== 204) {
    const raw = await response.text();
    try { payload = raw ? JSON.parse(raw) : {}; }
    catch { throw new Error("OpenVibe returned an unreadable conversion response."); }
  }

  const jobId = payload.job?.id || payload.job_id || payload.jobId || payload.id;
  let result = payload.result || null;
  if (response.status === 202 || payload.state === "running" || payload.state === "queued") {
    if (!jobId) throw new Error("OpenVibe accepted the conversion but did not return a job ID.");
    const completed = await waitForOpenVibeJob(jobId, signal);
    result = completed.result || completed.job?.result || completed.data?.result || result;
  }

  // File jobs expose their output through the owner's job-files endpoint.
  if (jobId) {
    const fileResponse = await fetch(OPENVIBE_API_BASE + "/jobs/" + encodeURIComponent(jobId) + "/files/0", {
      headers: await getOpenVibeAuthHeaders({ Accept: "application/octet-stream" }, signal),
      signal
    });
    if (!fileResponse.ok) {
      const detail = (await fileResponse.text().catch(() => "")).slice(0, 300);
      throw new Error("Could not download OpenVibe's converted file (HTTP " + fileResponse.status + ")." + (detail ? " " + detail : ""));
    }
    return readResponseBuffer(fileResponse, MAX_UPLOAD_BYTES, "OpenVibe converted audio");
  }

  // A short conversion may finish inline and expose its file through Link.
  const linkHeader = response.headers.get("link") || "";
  const linkMatch = linkHeader.match(/<([^>]+)>;\s*rel="?[^";]*?(?:download|result)[^";]*"?/i) || linkHeader.match(/<([^>]+)>/);
  const inlineFile = result?.files?.[0];
  const fileUrl = inlineFile?.url || inlineFile?.href || inlineFile?.uri || (linkMatch && linkMatch[1]);
  if (fileUrl) {
    const absoluteUrl = new URL(fileUrl, "https://openvibe.tools").toString();
    const fileResponse = await fetch(absoluteUrl, {
      headers: await getOpenVibeAuthHeaders({ Accept: "application/octet-stream" }, signal),
      signal
    });
    if (!fileResponse.ok) throw new Error("Could not download OpenVibe's inline converted file (HTTP " + fileResponse.status + ").");
    return readResponseBuffer(fileResponse, MAX_UPLOAD_BYTES, "OpenVibe converted audio");
  }

  throw new Error("OpenVibe completed without a downloadable output file.");
}


const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const MAX_UPLOAD_SECONDS = 300;
const ALLOWED_AUDIO_EXTENSIONS = new Set([".mp3", ".wav", ".ogg", ".oga", ".opus", ".webm", ".m4a", ".aac", ".flac"]);

 // Prevent the same uploaded track being queued repeatedly in one server.
 // Filename + byte size is a lightweight fingerprint; entries expire so a
 // later intentional re-queue remains possible.
const musicDuplicateCache = new Map();
const MUSIC_DUPLICATE_TTL_MS = 30 * 60 * 1000;
const MUSIC_DUPLICATE_CACHE_MAX = 200;

function getMusicDuplicateKey(guildId, attachment) {
  const normalizedName = String(attachment.name || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\\s+/g, " ")
    .trim();
  return String(guildId) + ":" + normalizedName + ":" + String(attachment.size);
}

function reserveMusicDuplicateKey(key) {
  const now = Date.now();
  for (const [cachedKey, addedAt] of musicDuplicateCache) {
    if (now - addedAt >= MUSIC_DUPLICATE_TTL_MS) musicDuplicateCache.delete(cachedKey);
  }
  if (musicDuplicateCache.has(key)) return false;
  if (musicDuplicateCache.size >= MUSIC_DUPLICATE_CACHE_MAX) {
    const oldestKey = musicDuplicateCache.keys().next().value;
    if (oldestKey) musicDuplicateCache.delete(oldestKey);
  }
  musicDuplicateCache.set(key, now);
  return true;
}

function validateMusicAttachment(attachment) {
  if (!attachment?.url || !attachment.name) throw new Error("Attach an audio file to the command.");
  const extension = path.extname(attachment.name).toLowerCase();
  if (!ALLOWED_AUDIO_EXTENSIONS.has(extension)) throw new Error("Supported formats: MP3, WAV, OGG/Opus, WebM, M4A, AAC, and FLAC.");
  if (!Number.isFinite(attachment.size) || attachment.size <= 0 || attachment.size > MAX_UPLOAD_BYTES) {
    throw new Error("Upload must be between 1 byte and 20 MB.");
  }
}

function stopMusicProcess(track) {
  if (!track) return;
  if (track.durationTimer) clearTimeout(track.durationTimer);
  track.durationTimer = null;
  if (track.abortController) track.abortController.abort();
  for (const stream of [track.inputStream, track.limitedStream, track.downloadStream]) {
    if (stream && !stream.destroyed) stream.destroy();
  }
  if (track.ffmpeg && !track.ffmpeg.killed) track.ffmpeg.kill("SIGKILL");
}

async function startMusicTrack(session, track) {
  const music = session.music;
  const controller = new AbortController();
  track.abortController = controller;

  try {
    const response = await fetch(track.url, { signal: controller.signal });
    if (!response.ok) throw new Error("Discord attachment download failed (HTTP " + response.status + ").");
    if (session.closed || music.current !== track || controller.signal.aborted) return;

    const originalBuffer = await readResponseBuffer(response, MAX_UPLOAD_BYTES, "Discord upload");
    if (session.closed || music.current !== track || controller.signal.aborted) return;

    let playbackBuffer = originalBuffer;
    if ((process.env.OPENVIBE_APP_ID && process.env.OPENVIBE_APP_SECRET)) {
      try {
        console.log("[Wolfie Music] Sending " + track.title + " to OpenVibe for Opus conversion.");
        const converted = await convertWithOpenVibe(originalBuffer, track.title, AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(OPENVIBE_CONVERSION_TIMEOUT_MS)
        ]));
        if (converted?.length) {
          playbackBuffer = converted;
          track.convertedBy = "openvibe";
          console.log("[Wolfie Music] OpenVibe conversion completed for " + track.title + " (" + converted.length + " bytes).");
        }
      } catch (conversionError) {
        if (controller.signal.aborted || session.closed || music.current !== track) return;
        console.warn("[Wolfie Music] OpenVibe conversion unavailable; using local FFmpeg fallback:", conversionError.message);
      }
    }

    if (session.closed || music.current !== track || controller.signal.aborted) return;

    // Probe the actual container/codec from memory. This also keeps the
    // original upload available if the remote conversion service is unavailable.
    // Avoid the stream probe here; some discord.js voice versions reject
    // in-memory upload streams as object-mode. OpenVibe returns Ogg/Opus,
    // while local fallback feeds the original bytes directly into FFmpeg.
    const playbackStream = Readable.from([playbackBuffer], { objectMode: false });
    if (session.closed || music.current !== track || controller.signal.aborted) {
      playbackStream.destroy();
      return;
    }
    track.inputStream = playbackStream;

    const failTrack = error => {
      if (controller.signal.aborted || session.closed || music.current !== track) return;
      console.warn("[Wolfie Music] Track stream failed:", error?.message || String(error));
      if (music.idleHandler) session.player.removeListener(AudioPlayerStatus.Idle, music.idleHandler);
      music.idleHandler = null;
      music.current = null;
      music.resource = null;
      session.player.stop(true);
      stopMusicProcess(track);
      playNextMusic(session);
    };
    playbackStream.once("error", failTrack);

    const originalExtension = path.extname(track.title).toLowerCase();
    const canPassthrough = track.convertedBy === "openvibe" || [".opus", ".ogg", ".oga"].includes(originalExtension);
    let resource;

    if (canPassthrough) {
      console.log("[Wolfie Music] Opus passthrough for " + track.title + " (" + probed.type + "); FFmpeg encoding skipped.");
      resource = createAudioResource(playbackStream, { inputType: StreamType.OggOpus });
      track.durationTimer = setTimeout(() => {
        if (music.current === track && !session.closed) {
          console.warn("[Wolfie Music] Maximum track duration reached; advancing queue.");
          session.player.stop(true);
        }
      }, MAX_UPLOAD_SECONDS * 1000);
    } else {
      console.log("[Wolfie Music] " + track.title + ": using local FFmpeg fallback encoding.");
      if (!ffmpegPath) throw new Error("FFmpeg is unavailable.");

      const ffmpeg = spawn(ffmpegPath, [
        "-hide_banner", "-loglevel", "error", "-re", "-i", "pipe:0",
        "-t", String(MAX_UPLOAD_SECONDS), "-map", "0:a:0", "-vn", "-sn", "-dn",
        "-ac", "2", "-ar", "48000",
        "-c:a", "libopus", "-compression_level", "2", "-b:a", "96k",
        "-vbr", "on", "-application", "audio", "-f", "ogg", "pipe:1"
      ], { stdio: ["pipe", "pipe", "pipe"] });
      track.ffmpeg = ffmpeg;

      let stderr = "";
      ffmpeg.stderr.on("data", chunk => {
        if (stderr.length < 1500) stderr += chunk.toString("utf8").slice(0, 1500 - stderr.length);
      });
      ffmpeg.once("error", error => {
        console.warn("[Wolfie Music] FFmpeg process error:", error.message);
      });
      ffmpeg.once("close", (code, signal) => {
        if (code !== 0 && !controller.signal.aborted && music.current === track) {
          const detail = stderr.trim();
          console.warn("[Wolfie Music] FFmpeg exited unexpectedly (code " + code + (signal ? ", signal " + signal : "") + ")." + (detail ? " Details: " + detail : " No FFmpeg diagnostic was returned."));
          failTrack(new Error("FFmpeg exited with code " + code + (detail ? ": " + detail : "")));
        }
      });

      resource = createAudioResource(ffmpeg.stdout, { inputType: StreamType.OggOpus });
      pipeline(playbackStream, ffmpeg.stdin).catch(error => {
        if (error?.code === "EPIPE") return;
        failTrack(error);
      });
    }

    music.resource = resource;
    const onIdle = () => {
      session.player.removeListener(AudioPlayerStatus.Idle, onIdle);
      if (music.current === track) music.current = null;
      music.resource = null;
      music.idleHandler = null;
      stopMusicProcess(track);
      playNextMusic(session);
    };
    music.idleHandler = onIdle;
    session.player.once(AudioPlayerStatus.Idle, onIdle);
    session.player.play(resource);
  } catch (error) {
    if (controller.signal.aborted || session.closed || music.current !== track) return;
    console.warn("[Wolfie Music] Could not start track:", error.message);
    if (music.idleHandler) session.player.removeListener(AudioPlayerStatus.Idle, music.idleHandler);
    music.idleHandler = null;
    music.current = null;
    music.resource = null;
    stopMusicProcess(track);
    playNextMusic(session);
  }
}

function playNextMusic(session) {
  const music = session.music;
  if (!music || music.pausedForSpeech || music.paused || session.closed || music.current) return;
  const track = music.queue.shift();
  if (!track) { music.resource = null; return; }
  music.current = track;
  void startMusicTrack(session, track);
}

async function musicPlay(guildId, attachment, requester) {
  const session = sessions.get(guildId);
  if (!session || session.closed) throw new Error("Wolfie must join voice first. Use /voice join.");
  validateMusicAttachment(attachment);
  const duplicateKey = getMusicDuplicateKey(guildId, attachment);
  if (musicDuplicateCache.has(duplicateKey) && Date.now() - musicDuplicateCache.get(duplicateKey) < MUSIC_DUPLICATE_TTL_MS) {
    throw new Error("That upload looks like it is already playing or queued. Duplicate tracks are blocked for 30 minutes.");
  }
  if (!session.music) session.music = { queue: [], current: null, resource: null, idleHandler: null, pausedForSpeech: false, paused: false };
  const music = session.music;
  if (music.queue.length + (music.current ? 1 : 0) >= 20) throw new Error("Queue limit reached (20 tracks).");
  if (!reserveMusicDuplicateKey(duplicateKey)) {
    throw new Error("That upload looks like it is already playing or queued. Duplicate tracks are blocked for 30 minutes.");
  }
  const track = {
    duplicateKey,
    title: attachment.name.slice(0, 100),
    requester: String(requester || "Unknown"),
    url: attachment.url,
    size: attachment.size,
    ffmpeg: null,
    abortController: null
  };
  music.queue.push(track);
  const position = music.queue.length + (music.current ? 1 : 0);
  if (!music.current && !music.pausedForSpeech && !music.paused && !session.speakingUserId) playNextMusic(session);
  return { title: track.title, position };
}
function musicPause(guildId) {
  const s = sessions.get(guildId); if (!s?.music?.current) return false;
  s.music.paused = true; s.player.pause(); return true;
}
function musicResume(guildId) {
  const s = sessions.get(guildId); if (!s?.music?.current) return false;
  s.music.paused = false; if (!s.music.pausedForSpeech) s.player.unpause(); return true;
}
function musicSkip(guildId) {
  const s = sessions.get(guildId); if (!s?.music) return false;
  const m = s.music;
  const current = m.current;
  if (m.idleHandler) s.player.removeListener(AudioPlayerStatus.Idle, m.idleHandler);
  m.idleHandler = null; m.current = null; m.resource = null;
  stopMusicProcess(current);
  s.player.stop(true);
  playNextMusic(s);
  return true;
}
function musicStop(guildId) {
  const s = sessions.get(guildId); if (!s?.music) return false;
  const m = s.music;
  if (m.idleHandler) s.player.removeListener(AudioPlayerStatus.Idle, m.idleHandler);
  m.queue = [];
  stopMusicProcess(m.current);
  m.current = null; m.resource = null; m.pausedForSpeech = false; m.paused = false; m.idleHandler = null;
  s.player.stop(true);
  return true;
}
function musicQueue(guildId) {
  const m = sessions.get(guildId)?.music;
  return m ? { current: m.current?.title || null, queue: m.queue.map(track => track.title) } : { current: null, queue: [] };
}

async function speak(session, text, userId) {
  if (!text || session.closed) return false;
  const chunks = splitSpeech(text);
  if (!chunks.length) return false;
  if (session.music?.current) return false;
  session.speechQueue = session.speechQueue.then(async () => {
    for (const chunk of chunks) {
      if (session.closed || !session.consented.has(userId)) return;
      const audio = await createSpeech(chunk, session);
      if (session.closed || !session.consented.has(userId)) return;
      const resource = createAudioResource(Readable.from([audio]), { inputType: StreamType.Arbitrary });
      await new Promise(resolve => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          session.player.removeListener(AudioPlayerStatus.Idle, finish);
          session.player.removeListener("error", onError);
          if (session.speakingUserId === userId) session.speakingUserId = null;
          resolve();
        };
        const onError = error => {
          console.warn("[Wolfie Voice] Audio player error:", error.message);
          finish();
        };
        const timer = setTimeout(finish, 60000);
        session.player.once(AudioPlayerStatus.Idle, finish);
        session.player.once("error", onError);
        session.speakingUserId = userId;
        session.player.play(resource);
      });
    }
    if (session.music && !session.music.current) playNextMusic(session);
  }).catch(error => console.warn("[Wolfie Voice] Speech playback failed:", error.message));
  await session.speechQueue;
  return !session.closed;
}

function attachReceiver(session) {
  session.connection.receiver.speaking.on("start", userId => {
    if (session.closed || !session.consented.has(userId) || userId === session.client.user.id || !session.canProcess(userId)) return;
    const captureVersion = session.consentVersions.get(userId) || 0;
    const pauseVersion = session.pauseVersion;
    if (session.activeStreams.has(userId) || session.processing.has(userId)) return;

    const opusStream = session.connection.receiver.subscribe(userId, {
      end: { behavior: EndBehaviorType.AfterSilence, duration: 850 }
    });
    let decoder;
    try {
      decoder = new prism.opus.Decoder({ rate: 48000, channels: 2, frameSize: 960 });
    } catch (error) {
      console.error("[Wolfie Voice] Could not initialize Opus decoder:", error.message);
      opusStream.destroy();
      return;
    }
    console.log("[Wolfie Voice] Receiving audio from consenting member " + userId + ".");
    const chunks = [];
    let totalBytes = 0;
    session.activeStreams.set(userId, opusStream);

    const timeout = setTimeout(() => opusStream.destroy(), MAX_UTTERANCE_MS);
    opusStream.on("error", () => {});
    opusStream.once("close", () => {
      clearTimeout(timeout);
      if (!opusStream.readableEnded && !decoder.destroyed) decoder.destroy();
      session.activeStreams.delete(userId);
    });
    decoder.on("data", chunk => {
      if (totalBytes + chunk.length <= 2 * 1024 * 1024) { chunks.push(chunk); totalBytes += chunk.length; }
    });
    decoder.on("error", error => {
      console.warn("[Wolfie Voice] Audio decode failed:", error.message);
    });
    decoder.on("end", async () => {
      clearTimeout(timeout);
      session.activeStreams.delete(userId);
      const pcm = Buffer.concat(chunks);
      if (session.closed || !session.consented.has(userId) || !session.canProcess(userId) || captureVersion !== (session.consentVersions.get(userId) || 0) || pauseVersion !== session.pauseVersion || pcm.length < MIN_AUDIO_BYTES) return;

      session.processing.add(userId);
      try {
        const wav = makeWav(pcm);
        const controller = new AbortController();
        session.transcriptionControllers.set(userId, controller);
        let transcript;
        try {
          transcript = await transcribeAudio(wav, controller.signal);
        } finally {
          session.transcriptionControllers.delete(userId);
        }
        if (!transcript || session.closed || !session.consented.has(userId) || !session.canProcess(userId)) return;
        const member = await session.guild.members.fetch(userId).catch(() => null);
        const displayName = member?.displayName || "A voice participant";
        const answer = await session.onTranscript({
          guild: session.guild,
          userId,
          displayName,
          transcript,
          voiceChannel: session.voiceChannel
        });
        if (answer && session.consented.has(userId) && !session.closed) {
          await speak(session, answer, userId);
        }
      } catch (error) {
        console.warn("[Wolfie Voice] Voice turn failed:", error.message);
      } finally {
        session.processing.delete(userId);
      }
    });

    opusStream.pipe(decoder);
  });
}

async function join({ guild, voiceChannel, textChannel, client, onTranscript, canProcess = () => true, enableListening = true }) {
  if (sessions.has(guild.id)) throw new Error("Wolfie is already connected to a voice channel in this server.");
  if (enableListening && !process.env.GROQ_API_KEY) throw new Error("Voice chat needs GROQ_API_KEY for speech recognition and speech output.");

  const connection = joinVoiceChannel({
    channelId: voiceChannel.id,
    guildId: guild.id,
    adapterCreator: guild.voiceAdapterCreator,
    selfDeaf: false,
    selfMute: false
  });
  const player = createAudioPlayer();
  connection.subscribe(player);

  const session = {
    guild,
    voiceChannel,
    musicOnly: !enableListening,
    textChannel,
    client,
    connection,
    player,
    onTranscript,
    canProcess,
    consented: new Set(),
    consentVersions: new Map(),
    pauseVersion: 0,
    speakingUserId: null,
    activeStreams: new Map(),
    processing: new Set(),
    transcriptionControllers: new Map(),
    speechQueue: Promise.resolve(),
    voice: process.env.GROQ_TTS_VOICE || "troy",
    closed: false
  };
  sessions.set(guild.id, session);
  connection.on("error", error => console.warn("[Wolfie Voice] Connection error:", error.message));
  connection.on(VoiceConnectionStatus.Disconnected, () => {
    if (!session.closed) stop(guild.id);
  });
  if (enableListening) attachReceiver(session);

  try {
    await entersState(connection, VoiceConnectionStatus.Ready, 20000);
    let confirmedChannelId = null;
    for (let attempt = 0; attempt < 10; attempt++) {
      const me = await guild.members.fetchMe().catch(() => null);
      confirmedChannelId = me?.voice?.channelId || null;
      if (confirmedChannelId === voiceChannel.id) break;
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    if (confirmedChannelId !== voiceChannel.id) {
      throw new Error("Discord did not confirm that Wolfie joined the voice channel. Check Connect permission and the server's voice connection.");
    }
  } catch (error) {
    stop(guild.id);
    if (error.message.includes("Discord did not confirm")) throw error;
    throw new Error("Wolfie could not establish a stable voice connection. Check Connect permission and try again.");
  }
  if (enableListening) {
    console.log("[Wolfie Voice] Connected to " + voiceChannel.name + " (" + voiceChannel.id + "); voice receiver ready.");
  } else {
    console.log("[Wolfie Music] Connected to " + voiceChannel.name + " (" + voiceChannel.id + "); music-only mode, voice receiver disabled.");
  }
  return session;
}

function stop(guildId) {
  const session = sessions.get(guildId);
  if (!session) return false;
  session.closed = true;
  for (const stream of session.activeStreams.values()) stream.destroy();
  session.activeStreams.clear();
  session.consented.clear();
  session.consentVersions.clear();
  for (const controller of session.transcriptionControllers.values()) controller.abort();
  session.transcriptionControllers.clear();
  musicStop(guildId);
  session.player.stop(true);
  session.connection.destroy();
  sessions.delete(guildId);
  return true;
}

function setConsent(guildId, userId, enabled) {
  const session = sessions.get(guildId);
  if (!session || session.closed) throw new Error("Wolfie is not connected to voice in this server.");
  if (enabled) {
    session.consented.add(userId);
    return;
  }
  session.consented.delete(userId);
  session.consentVersions.set(userId, (session.consentVersions.get(userId) || 0) + 1);
  if (session.speakingUserId === userId) { session.player.stop(true); session.speakingUserId = null; }
  const controller = session.transcriptionControllers.get(userId);
  if (controller) controller.abort();
  const stream = session.activeStreams.get(userId);
  if (stream) stream.destroy();
  session.activeStreams.delete(userId);
}

function pause(guildId) {
  const session = sessions.get(guildId);
  if (!session) return;
  session.pauseVersion += 1;
  for (const stream of session.activeStreams.values()) stream.destroy();
  session.activeStreams.clear();
  for (const controller of session.transcriptionControllers.values()) controller.abort();
  session.transcriptionControllers.clear();
  session.player.stop(true);
  session.speakingUserId = null;
}

function getSession(guildId) {
  return sessions.get(guildId) || null;
}

function setVoice(guildId, voice) {
  const allowed = ["austin", "daniel", "troy", "autumn", "diana", "hannah"];
  if (!allowed.includes(voice)) throw new Error("That voice is not supported.");
  const session = sessions.get(guildId);
  if (!session || session.closed) throw new Error("Wolfie is not connected to voice in this server.");
  session.voice = voice;
  return voice;
}

function handleVoiceStateUpdate(oldState, newState) {
  const session = sessions.get(oldState.guild.id);
  if (!session || oldState.id === session.client.user.id) return;
  if (oldState.channelId === session.voiceChannel.id && newState.channelId !== session.voiceChannel.id) {
    setConsent(oldState.guild.id, oldState.id, false);
  }
}

module.exports = { join, stop, pause, setConsent, getSession, setVoice, handleVoiceStateUpdate, musicPlay, musicPause, musicResume, musicSkip, musicStop, musicQueue };
