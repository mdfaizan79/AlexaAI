import { useEffect } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { allLanguages, langLabel, needsRomanization } from '../lib/languages'
import { VOICE_OPTIONS } from '../lib/voices'
import CustomLanguages from './CustomLanguages'

const Toggle = ({ label, hint, value, onChange }) => (
  <div className="flex items-center justify-between gap-4">
    <div className="min-w-0">
      <p className="text-sm font-medium">{label}</p>
      <p className="text-xs text-slate-400">{hint}</p>
    </div>
    <button type="button" role="switch" aria-checked={value} aria-label={label} onClick={() => onChange(!value)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition ${value ? 'bg-violet-500' : 'bg-white/15'}`}>
      <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${value ? 'left-[22px]' : 'left-0.5'}`} />
    </button>
  </div>
)

// Label + select. Children (e.g. a preview button) sit next to the select,
// deliberately outside the <label> so clicking them never opens the menu.
const Select = ({ label, value, onChange, options, children }) => (
  <div className="block text-sm font-medium">
    <span>{label}</span>
    <div className="mt-1.5 flex gap-2">
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}
        className="w-full min-w-0 rounded-xl border border-white/10 bg-[#0b0d1f] px-3 py-2.5 text-sm font-normal outline-none transition hover:border-white/20 focus:border-violet-400/60">
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      {children}
    </div>
  </div>
)

// Accessible segmented control built on native radio inputs (keyboard + SR free).
const Segmented = ({ label, name, value, onChange, options }) => (
  <fieldset className="block text-sm font-medium">
    <legend className="mb-1.5">{label}</legend>
    <div className="flex rounded-xl border border-white/10 bg-black/30 p-1">
      {options.map(([v, l]) => (
        <label key={v} className="flex-1">
          <input type="radio" name={name} value={v} checked={value === v} onChange={() => onChange(v)} className="sr-only peer" />
          <span className={`block cursor-pointer rounded-lg py-1.5 text-center text-xs transition
            ${value === v ? 'bg-violet-500 text-white shadow' : 'text-slate-300 hover:bg-white/5'}
            peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-violet-400`}>{l}</span>
        </label>
      ))}
    </div>
  </fieldset>
)

const SectionTitle = ({ children }) => (
  <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">{children}</h3>
)

const langOptions = (customs) => allLanguages(customs).map((l) => [l.code, langLabel(l.code, customs)])
const voiceOptions = VOICE_OPTIONS.map((v) => [v.id, `${v.id} — ${v.desc}`])

// Every distinct Google STT code available to the recognizer.
const sttOptions = () => {
  const seen = new Map()
  for (const l of allLanguages()) if (!seen.has(l.stt)) seen.set(l.stt, `${l.native} ${l.name}`)
  return [...seen.entries()]
}

export default function SettingsPanel({
  open, onClose, settings, update, onClear, health,
  addCustomLang, removeCustomLang, previewVoice,
}) {
  const customs = settings.custom_langs || []
  const options = langOptions(customs)
  const sameLang = settings.input_lang === settings.target_lang

  // Escape closes the drawer and the page behind it does not scroll.
  useEffect(() => {
    if (!open) return
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = previous
    }
  }, [open, onClose])

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.aside role="dialog" aria-modal="true" aria-label="Settings"
            className="glass fixed inset-y-0 right-0 z-40 w-full max-w-sm overflow-y-auto bg-[#080a1a]/95 p-5 sm:p-6"
            initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={{ type: 'spring', damping: 30, stiffness: 300 }}>
            <div className="mb-5 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold">Settings</h2>
                <p className="text-xs text-slate-400">Saved automatically on this device</p>
              </div>
              <button type="button" onClick={onClose} aria-label="Close settings" className="grid size-9 place-items-center rounded-full text-xl text-slate-300 transition hover:bg-white/10">×</button>
            </div>

            <div className="space-y-6">
              <section aria-label="Voice and speech" className="space-y-4">
                <SectionTitle>Voice &amp; speech</SectionTitle>
                <Select label="Voice" value={settings.voice} onChange={(voice) => update({ voice })} options={voiceOptions}>
                  <button type="button" onClick={() => previewVoice(settings.voice)}
                    aria-label={`Preview the ${settings.voice} voice`} title="Hear this voice"
                    className="grid size-11 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/5 text-slate-300 transition hover:border-violet-400/50 hover:bg-violet-500/15">▶</button>
                </Select>
                <Select label="Speech recognition language" value={settings.language} onChange={(language) => update({ language })} options={sttOptions()} />
                <Toggle label="Speak replies" hint="Play Alexa's voice after each answer" value={settings.speak} onChange={(speak) => update({ speak })} />
                <Toggle label="Stop when I pause" hint="Send automatically after silence" value={settings.autoStop} onChange={(autoStop) => update({ autoStop })} />
              </section>

              <hr className="border-white/10" />

              <section aria-label="Learn a language" className="space-y-4 rounded-2xl border border-violet-400/20 bg-violet-500/5 p-4">
                <div className="flex items-center justify-between gap-2">
                  <SectionTitle>Learn a language</SectionTitle>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${settings.learn ? 'bg-violet-500/25 text-violet-100' : 'bg-white/5 text-slate-400'}`}>
                    {settings.learn ? 'On' : 'Off'}
                  </span>
                </div>
                <Toggle label="Learning mode" hint="Alexa becomes your language tutor" value={settings.learn} onChange={(learn) => update({ learn })} />
                <div className="flex items-end gap-2">
                  <div className="min-w-0 flex-1"><Select label="I speak" value={settings.input_lang} onChange={(input_lang) => update({ input_lang })} options={options} /></div>
                  <button type="button" onClick={() => update({ input_lang: settings.target_lang, target_lang: settings.input_lang })}
                    aria-label="Swap the two languages" title="Swap languages"
                    className="mb-0.5 grid size-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/5 text-slate-300 transition hover:border-violet-400/50 hover:bg-violet-500/15">⇄</button>
                  <div className="min-w-0 flex-1"><Select label="Alexa replies in" value={settings.target_lang} onChange={(target_lang) => update({ target_lang })} options={options} /></div>
                </div>
                <Segmented label="Level" name="level" value={settings.level} onChange={(level) => update({ level })}
                  options={[['beginner', 'Beginner'], ['intermediate', 'Intermediate'], ['advanced', 'Advanced']]} />
                <Segmented label="Mode" name="mode" value={settings.mode} onChange={(mode) => update({ mode })}
                  options={[['reply', 'Reply only'], ['tutor', 'Tutor'], ['practice', 'Practice']]} />
                <Toggle label="Show translation" hint="English meaning under each reply" value={settings.show_translation} onChange={(show_translation) => update({ show_translation })} />
                {needsRomanization(settings.target_lang, customs)
                  ? <Toggle label="Show pronunciation" hint="Latin-letter reading of the reply" value={settings.show_romanization} onChange={(show_romanization) => update({ show_romanization })} />
                  : <p className="text-xs text-slate-500">Pronunciation is off — the reply script is already Latin.</p>}
                <Toggle label="Speak slowly" hint="Slower TTS with short pauses" value={settings.slow} onChange={(slow) => update({ slow })} />
                <p className="text-xs text-slate-400">
                  {sameLang
                    ? 'Same language picked — Practice mode is used automatically.'
                    : `Mixed settings work best when you pick the language you speak most. Code-mixed speech (e.g. Hindi + English) is recognised as ${langLabel(settings.input_lang, customs)}.`}
                </p>
                <CustomLanguages settings={settings} addCustomLang={addCustomLang} removeCustomLang={removeCustomLang} />
              </section>

              <hr className="border-white/10" />

              <section aria-label="Conversation" className="space-y-3">
                <SectionTitle>Conversation</SectionTitle>
                <button type="button" onClick={() => { onClear(); onClose() }}
                  className="w-full rounded-xl border border-red-400/30 bg-red-500/10 py-2.5 text-sm text-red-200 transition hover:bg-red-500/20">
                  Clear conversation
                </button>
                {health && <p className="text-xs text-slate-500">Model {health.model} · TTS {health.tts_model}</p>}
              </section>
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  )
}
