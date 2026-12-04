import { useCallback, useEffect, useRef, useState } from 'react'
import { useMotionValue } from 'framer-motion'
import { downsample, encodeWav, mergeChunks } from '../lib/audio'
import { allLanguages, getLang, SCRIPT_FONT_MAP } from '../lib/languages'
import { PREVIEW_TEXT } from '../lib/voices'

const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch { return d } }
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { 
} }
const sid = (() => {
  let s = load('alexa-session', null)
  if (!s) { s = Math.random().toString(36).slice(2) + Date.now().toString(36); save('alexa-session', s) }
  return s
})()
const DEFAULTS = {

  voice: 'coral', language: 'en-IN', speak: true, autoStop: true,
  learn: false, input_lang: 'en-IN', target_lang: 'kn',
  level: 'beginner', mode: 'tutor', slow: false,
  show_translation: true, show_romanization: true,

  custom_langs: [],
}

export default function useVoiceAgent() {
  const [state, setStateRaw] = useState('idle')
  const [messages, setMessages] = useState(() => load('alexa-messages', []))
  const [error, setError] = useState(null)
  const [connected, setConnected] = useState(false)
  const [health, setHealth] = useState(null)
  const [settings, setSettings] = useState(() => ({ ...DEFAULTS, ...load('alexa-settings', {}) }))
  const [vocab, setVocab] = useState(() => load('alexa-vocab', []))
  const [definition, setDefinition] = useState(null) 

  const level = useMotionValue(0)            
  const freq = useRef(new Uint8Array(64))   
  const ws = useRef(null), ctx = useRef(null), micAn = useRef(null), outAn = useRef(null), active = useRef(null)
  const rec = useRef(null), playing = useRef(null), finishRef = useRef(() => {})
  const stateRef = useRef('idle'), settingsRef = useRef(settings), idRef = useRef(Date.now())

  const setState = (s) => { stateRef.current = s; setStateRaw(s) }
  const fail = (msg) => { setError(msg); setState('error') }
  const addMsg = (m) => setMessages((p) => [...p, { id: idRef.current++, ...m }].slice(-100))

  useEffect(() => { save('alexa-messages', messages) }, [messages])
  useEffect(() => { save('alexa-vocab', vocab) }, [vocab])

  // If another app (e.g. a different dev server) is bound to the port, report it clearly.
  useEffect(() => { fetch('/api/health').then((r) => r.json()).then((h) => setHealth(h && h.app === 'alexa-ai' ? h : { foreign: true })).catch(() => setHealth(null)) }, [])
  useEffect(() => {
    if (state !== 'error') return
    const t = setTimeout(() => stateRef.current === 'error' && setState('idle'), 6000)
    return () => clearTimeout(t)
  }, [state])

  const send = (obj) => ws.current?.readyState === 1 && ws.current.send(JSON.stringify(obj))

  const getCtx = () => {
    if (!ctx.current) {
      const c = new (window.AudioContext || window.webkitAudioContext)()
      micAn.current = c.createAnalyser(); outAn.current = c.createAnalyser()
      micAn.current.fftSize = outAn.current.fftSize = 128
      micAn.current.smoothingTimeConstant = outAn.current.smoothingTimeConstant = 0.7
      outAn.current.connect(c.destination)   // only the AI voice is routed to speakers
      ctx.current = c
    }
    if (ctx.current.state === 'suspended') ctx.current.resume()
    return ctx.current
  }

  const stopSpeaking = () => {
    const s = playing.current
    if (!s) return
    playing.current = null
    s.onended = null
    try { s.stop() } catch { /* already stopped */ }
    active.current = null
  }

  const playAudio = async (buf) => {
    try {
      const c = getCtx()
      const audio = await c.decodeAudioData(buf)
      const src = c.createBufferSource()
      src.buffer = audio
      src.connect(outAn.current)
      src.onended = () => { if (playing.current === src) { playing.current = null; active.current = null; setState('idle') } }
      stopSpeaking()
      playing.current = src; active.current = outAn.current
      setState('speaking')
      src.start()
    } catch { fail('Could not play the voice reply. Check your browser audio settings.') }
  }

  useEffect(() => {
    let closed = false, timer
    const open = () => {
      const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?session=${sid}`)
      sock.binaryType = 'arraybuffer'
      ws.current = sock
      sock.onopen = () => { setConnected(true); sock.send(JSON.stringify({ type: 'config', ...settingsRef.current })) }
      sock.onclose = () => { setConnected(false); if (!closed) timer = setTimeout(open, 2000) }
      sock.onmessage = (e) => {
        if (e.data instanceof ArrayBuffer) return playAudio(e.data)
        const m = JSON.parse(e.data)
        if (m.type === 'state') setState(m.state)
        else if (m.type === 'user') addMsg({ role: 'user', text: m.text })
        else if (m.type === 'assistant') addMsg({ role: 'assistant', text: m.text, lang: m.lang, translation: m.translation, romanization: m.romanization, tip: m.tip, correction: m.correction })
        else if (m.type === 'tool') addMsg({ role: 'tool', name: m.name, text: m.result })
        else if (m.type === 'definition') setDefinition((prev) => {
          // Ignore a late answer for a word the user is no longer looking at.
          if (prev?.word && m.word && prev.word !== m.word) return prev
          return { ...prev, ...m, loading: false, error: false }
        })
        else if (m.type === 'cleared') { setMessages([]); setState('idle') }
        else if (m.type === 'error') {
          // Stop a word lookup that will never answer so the popover is not stuck.
          setDefinition((prev) => (prev?.loading ? { ...prev, loading: false, error: true } : prev))
          fail(m.message)
        }
      }
    }
    open()
    return () => { closed = true; clearTimeout(timer); ws.current?.close() }
  }, [])

  const startListening = async () => {
    if (!connected) return fail('Not connected to the Alexa backend. Is the server running on port 8000?')
    stopSpeaking()
    const c = getCtx()
    let stream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } })
    } catch (e) {
      return fail(e.name === 'NotAllowedError' ? 'Microphone permission was denied. Allow it in your browser settings.' : 'No microphone available.')
    }
    const source = c.createMediaStreamSource(stream)
    const node = c.createScriptProcessor(4096, 1, 1)
    const chunks = []
    node.onaudioprocess = (e) => chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)))
    source.connect(micAn.current); source.connect(node); node.connect(c.destination)
    active.current = micAn.current
    rec.current = { stream, source, node, chunks, start: performance.now(), heard: false, last: 0 }
    setError(null); setState('listening')
  }

  finishRef.current = () => {
    const r = rec.current
    if (!r) return
    rec.current = null; active.current = null
    r.node.disconnect(); r.source.disconnect(); r.stream.getTracks().forEach((t) => t.stop())
    if (!r.heard) return fail('No speech detected. Try again.')
    if (ws.current?.readyState !== 1) return fail('Connection lost. Reconnecting — please try again.')
    const pcm = downsample(mergeChunks(r.chunks), ctx.current.sampleRate)
    ws.current.send(encodeWav(pcm))
    setState('thinking')
  }
// Drives the orb + waveform from real analyser data; also ends recording on silence
  useEffect(() => {
    if (state !== 'listening' && state !== 'speaking') { freq.current.fill(0); level.set(0); return }
    let raf
    const tick = () => {
      const an = active.current
      if (an) {
        an.getByteFrequencyData(freq.current)
        let sum = 0
        for (let i = 0; i < freq.current.length; i++) sum += freq.current[i]
        const lv = Math.min(1, (sum / freq.current.length / 255) * 2.4)
        level.set(lv)
        const r = rec.current
        if (r) {
          const now = performance.now()
          if (lv > 0.12) { r.heard = true; r.last = now }
          if ((settingsRef.current.autoStop && r.heard && now - r.last > 1400) || (!r.heard && now - r.start > 8000) || now - r.start > 20000) finishRef.current()
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [state, level])

  const toggleMic = useCallback(() => {
    if (stateRef.current === 'listening') finishRef.current()
    else if (stateRef.current !== 'thinking') startListening()
  }, [connected]) 

  const sendText = (text) => {
    const value = text.trim()
    if (!value || stateRef.current === 'thinking') return
    if (!connected) return fail('Not connected to the Alexa backend. Is the server running on port 8000?')
    stopSpeaking(); getCtx(); setError(null)
    send({ type: 'text', text: value })
    setState('thinking')
  }

  const updateSettings = (patch) => {
    const next = { ...settings, ...patch }
    settingsRef.current = next; setSettings(next); save('alexa-settings', next)
    send({ type: 'config', ...next })
  }

  const clear = () => { send({ type: 'clear' }); setMessages([]) }
  const dismissError = () => { setError(null); if (stateRef.current === 'error') setState('idle') }
  // Replay a recorded reply as speech (optionally slow) via the speak message.
  // The "speech recognition language" setting stores a Google STT code
  // (e.g. cmn-Hans-CN); the server's speak endpoint expects a language code
  // (e.g. zh), so map it back before asking for audio.


  const langForSpeech = () => {
    const s = settingsRef.current
    if (s.learn) return s.target_lang
    const stt = s.language
    return allLanguages(s.custom_langs).find((l) => l.stt === stt)?.code || 'en-IN'
  }

  const replay = useCallback((messageId, { slow } = {}) => {
    if (!connected) return fail('Not connected to the Alexa backend.')
    const m = messages.find((x) => x.id === messageId)
    if (!m?.text) return
    getCtx()
    send({ type: 'speak', text: m.text, lang: m.lang || langForSpeech(), slow: !!slow })
  }, [messages, connected])

  // Ask the server to translate/explain one word (result arrives as 'definition').
  const define = useCallback((word, lang) => {
    if (!connected) return fail('Not connected to the Alexa backend.')
    setDefinition({ word, loading: true, error: false })
    send({ type: 'define', word, lang: lang || settingsRef.current.target_lang })
  }, [connected])

  const saveVocab = useCallback((entry) => {
    setVocab((p) => p.some((w) => w.phrase === entry.phrase && w.lang === entry.lang)
      ? p
      : [...p, {
          ...entry,
          // Give every saved phrase a stable id so it can be deleted/replayed.
          id: globalThis.crypto?.randomUUID?.() || `v-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          savedAt: entry.savedAt || Date.now(),
        }])
  }, [])

  const removeVocab = useCallback((id) => setVocab((p) => p.filter((w) => w.id !== id)), [])

  // Register a user-defined language ({name, native, stt, script, rtl}).
  // Generates a unique "x-" code, persists it in settings and pushes the whole
  // custom list to the server on the next config message.
  const addCustomLang = useCallback((entry) => {
    const base = 'x-' + String(entry.name || 'custom').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 10)
    const current = settingsRef.current.custom_langs || []
    const taken = new Set(current.map((c) => c.code))
    let code = base || 'x-custom'
    for (let i = 1; taken.has(code); i++) code = `${base}-${i}` || `${base}-${i}`
    const lang = {
      code,
      name: String(entry.name).slice(0, 60),
      native: String(entry.native || entry.name).slice(0, 60),
      stt: String(entry.stt).slice(0, 16),
      script: entry.script || 'Latin',
      rtl: !!entry.rtl,
      font: SCRIPT_FONT_MAP[entry.script] ?? null,
    }
    updateSettings({ custom_langs: [...current, lang] })
    return code
  }, [])

  const removeCustomLang = useCallback((code) => {
    const next = {
      ...settingsRef.current,
      custom_langs: (settingsRef.current.custom_langs || []).filter((c) => c.code !== code),
    }
    if (settingsRef.current.target_lang === code) next.target_lang = 'kn'
    if (settingsRef.current.input_lang === code) next.input_lang = 'en-IN'
    updateSettings(next)
  }, [])


  const previewVoice = useCallback((voice) => {
    if (ws.current?.readyState !== 1) return fail('Not connected to the Alexa backend.')
    getCtx()
    send({ type: 'speak', text: PREVIEW_TEXT, lang: langForSpeech(), voice })
  }, [])


  const practiceVocab = useCallback(() => {
    const s = settingsRef.current
    if (!vocab.length) return
    const target = getLang(s.target_lang, s.custom_langs)?.name || s.target_lang
    const list = vocab.slice(-10).map((w) => `${w.phrase} (${w.translation || w.romanization || 'no translation'})`).join('; ')
    sendText(`Quiz me on my saved ${target} words, one at a time. Ask a question, wait for my answer, tell me if I was right, then move to the next. Saved words: ${list}`)
  }, [vocab, sendText])

  return { state, messages, error, connected, health, settings, level, freq, vocab, definition, toggleMic, sendText, updateSettings, clear, dismissError, replay, define, saveVocab, removeVocab, practiceVocab, addCustomLang, removeCustomLang, previewVoice }
}
