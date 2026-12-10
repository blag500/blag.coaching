import { useState, useEffect, useRef } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { useSettings } from '../../contexts/SettingsContext'
import { supabase } from '../../lib/supabase'
import styles from './Chat.module.css'
import { loc } from '../../utils/locale'
import Pictogram from '../Pictogram/Pictogram'
import { haptic } from '../../lib/haptics'

/* Слепването на новото със старото.
   Podsещането и живият канал могат да донесат един и същ ред; ключът маха
   повторенията, вместо да разчита, че двата пътя никога няма да се засекат. */
function mergeMessages(old, fresh) {
  if (!fresh?.length) return old
  const seen = new Set(old.map(m => m.id))
  const add  = fresh.filter(m => !seen.has(m.id))
  if (!add.length) return old
  return [...old, ...add].sort((a, b) => a.created_at.localeCompare(b.created_at))
}

export default function Chat({ clientId, clientName, onClose }) {
  const { user, profile, fetchMessages, fetchNewMessages, sendMessage, markMessagesAsRead } = useAuth()
  const { t } = useSettings()
  const [messages, setMessages] = useState([])
  /* Времето на последното съобщение, за подсещането: то пита „има ли нещо
     след това", а не „дай ми всичко". Реф, а не състояние — четe се вътре в
     интервал, вързан веднъж, и ново рисуване заради него няма смисъл. */
  const lastAtRef = useRef(null)
  /* Има ли какво да се прелисти нагоре. Дойде ли по-малко от една страница,
     значи сме на началото на разговора. */
  const [hasOlder, setHasOlder]         = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)

  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(true)
  const [sendError, setSendError] = useState(null)
  const [uploading, setUploading] = useState(false)
  const [lightboxUrl, setLightboxUrl] = useState(null)
  const messagesEndRef = useRef(null)
  const fileInputRef   = useRef(null)
  /* Този компонент се рендира само от CoachPanel, тоест отсрещният винаги е
     клиентът, подаден отгоре. Собствената страница на чата (ChatPage) е
     тази, която работи и за двете роли. */
  const isCoach = profile?.role === 'coach'

  const otherUserId = clientId

  async function markRead(userId) {
    if (!userId) return
    await markMessagesAsRead(userId)
    window.dispatchEvent(new CustomEvent('blag:messages-read', { detail: { userId } }))
  }

  useEffect(() => {
    if (!otherUserId) { setLoading(false); return }

    fetchMessages(otherUserId).then(({ data, done }) => {
      setMessages(data || [])
      setHasOlder(!done)
      setLoading(false)
      markRead(otherUserId)
    })

  }, [user?.id, otherUserId])

  /* Времето на последното съобщение стои в реф, не в състояние: чете се вътре
     в интервал, вързан веднъж, и ново рисуване заради него няма смисъл. */
  useEffect(() => {
    const last = messages[messages.length - 1]
    if (last?.created_at) lastAtRef.current = last.created_at
  }, [messages])

  /* По-старите. Прелиства се нагоре по време, от най-горното заредено
     съобщение назад. */
  async function loadOlder() {
    if (loadingOlder || !messages.length) return
    setLoadingOlder(true)
    const { data, done } = await fetchMessages(otherUserId, { before: messages[0].created_at })
    setLoadingOlder(false)
    if (done) setHasOlder(false)
    if (data?.length) setMessages(prev => mergeMessages(data, prev))
  }


  useEffect(() => {
    const id = setInterval(async () => {
      // Скрит екран не пита — връщането в приложението догонва само.
      if (document.visibilityState !== 'visible') return
      const since = lastAtRef.current
      if (!since) return
      const { data } = await fetchNewMessages(otherUserId, since)
      if (data?.length) setMessages(prev => mergeMessages(prev, data))
    }, 15_000)
    return () => clearInterval(id)
  }, [otherUserId])

  useEffect(() => {
    const onVisible = async () => {
      if (document.visibilityState !== 'visible') return
      const since = lastAtRef.current
      const { data } = since
        ? await fetchNewMessages(otherUserId, since)
        : await fetchMessages(otherUserId)
      if (data?.length) setMessages(prev => since ? mergeMessages(prev, data) : data)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [otherUserId])

  useEffect(() => {
    if (!user?.id) return
    const channel = supabase
      .channel(`chat_${user.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `to_user_id=eq.${user.id}` },
        payload => {
          const msg = payload.new
          if (msg.from_user_id !== clientId) return
          setMessages(prev => {
            if (prev.some(m => m.id === msg.id)) return prev
            return [...prev, msg]
          })
          markRead(msg.from_user_id)
        }
      )
      .subscribe()
    return () => supabase.removeChannel(channel)
  }, [user?.id, clientId])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  async function handleSend() {
    if (!input.trim()) return
    const toId = otherUserId
    if (!toId) { setSendError(t('chat.err.noCoach')); return }
    const text = input.trim()
    setInput('')
    setSendError(null)
    const { data, error } = await sendMessage(toId, text)
    if (error || !data) {
      setInput(text)
      setSendError(t('chat.err.send'))
      haptic('reject')
    } else {
      setMessages(prev => [...prev, data])
      haptic('success')
    }
  }

  async function handlePhoto(e) {
    const file = e.target.files?.[0]
    if (!file) return
    const toId = otherUserId
    if (!toId) { setSendError(t('chat.err.noCoach')); return }

    setUploading(true)
    setSendError(null)
    const ext  = file.name.split('.').pop()
    const path = `${user.id}/${Date.now()}.${ext}`
    const { error: upErr } = await supabase.storage.from('chat-photos').upload(path, file)
    if (upErr) { setSendError(t('chat.err.upload')); setUploading(false); return }

    const { data: { publicUrl } } = supabase.storage.from('chat-photos').getPublicUrl(path)
    const { data, error } = await sendMessage(toId, null, publicUrl)
    if (error || !data) {
      setSendError(t('chat.err.sendShort'))
      haptic('reject')
    } else {
      setMessages(prev => [...prev, data])
      haptic('success')
    }
    setUploading(false)
    e.target.value = ''
  }

  const displayName = isCoach ? clientName : t('chat.coachName')

  return (
    <div className={styles.chat}>
      {lightboxUrl && (
        <div className={styles.lightbox} onClick={() => setLightboxUrl(null)}>
          <img src={lightboxUrl} className={styles.lightboxImg} alt="" />
        </div>
      )}

      <div className={styles.header}>
        <span className={styles.title}>{displayName}</span>
        <button className={styles.closeBtn} onClick={onClose} type="button">×</button>
      </div>

      <div className={styles.messages}>
        {!loading && hasOlder && (
          <button type="button" className={styles.older} onClick={loadOlder} disabled={loadingOlder}>
            {loadingOlder ? t('chat.loading') : t('chat.older')}
          </button>
        )}
        {loading ? (
          <p className={styles.loading}>{t('chat.loading')}</p>
        ) : messages.length === 0 ? (
          <p className={styles.empty}>{t('chat.empty')}</p>
        ) : (
          messages.map(msg => (
            <div
              key={msg.id}
              className={`${styles.message} ${msg.from_user_id === user?.id ? styles.sent : styles.received}`}
            >
              {msg.photo_url ? (
                <img
                  src={msg.photo_url}
                  className={styles.photoBubble}
                  alt={t('chat.imgAlt')}
                  onClick={() => setLightboxUrl(msg.photo_url)}
                />
              ) : (
                <span className={styles.text}>{msg.content}</span>
              )}
              <span className={styles.time}>
                {new Date(msg.created_at).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>
          ))
        )}
        <div ref={messagesEndRef} />
      </div>

      {sendError && <p className={styles.sendError}>{sendError}</p>}
      <div className={styles.input}>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={handlePhoto}
        />
        <button
          className={styles.cameraBtn}
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading || !otherUserId}
          type="button"
          aria-label={t('chat.sendImg')}
        >
          {uploading ? '…' : <Pictogram name="camera" size={17} />}
        </button>
        <input
          className={styles.field}
          type="text"
          placeholder={t('chat.placeholder')}
          value={input}
          onChange={e => { setInput(e.target.value); if (sendError) setSendError(null) }}
          onKeyDown={e => e.key === 'Enter' && handleSend()}
        />
        <button
          className={styles.send}
          onClick={handleSend}
          disabled={!input.trim()}
          type="button"
        >
          ›
        </button>
      </div>
    </div>
  )
}
