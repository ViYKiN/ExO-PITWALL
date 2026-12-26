import {useEffect, useRef, useState} from 'react'
import {supabase} from './supabase'
import {notify} from './Notifications'
import {useCloud} from './Cloud'
import './DriverAvatar.css'

const bucket = 'driver-avatars'
const filename = 'avatar.jpg'
const maxInputSize = 10 * 1024 * 1024
const maxOutputSize = 2 * 1024 * 1024
const imageTypes = ['image/jpeg', 'image/png', 'image/webp']

async function prepareImage(file) {
  if (!imageTypes.includes(file.type)) throw new Error('Choose a JPG, PNG or WebP image.')
  if (!file.size || file.size > maxInputSize) throw new Error('Choose an image smaller than 10 MB.')
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode().catch(() => { throw new Error('This image could not be opened. Choose another image.') })
    const {naturalWidth: width, naturalHeight: height} = img
    if (!width || !height || width * height > 32000000) throw new Error('This image is too large. Choose a smaller image.')
    const size = Math.min(width, height)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 384
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Your browser could not resize the image.')
    ctx.fillStyle = '#1a1e25'
    ctx.fillRect(0, 0, 384, 384)
    ctx.drawImage(img, (width - size) / 2, (height - size) / 2, size, size, 0, 0, 384, 384)
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85))
    if (!blob || blob.type !== 'image/jpeg' || blob.size > maxOutputSize) throw new Error('This image could not be compressed. Choose another image.')
    return blob
  } finally {
    URL.revokeObjectURL(url)
  }
}

export default function DriverAvatar({userId, driverName, disabled, onBusy}) {
  const uploadRestricted=useCloud()?.restrictions?.some(r=>r.feature==='avatar'||r.feature==='full')
  const [picture, setPicture] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [operation, setOperation] = useState('')
  const [error, setError] = useState('')
  const input = useRef(null)
  const active = useRef(false)
  const locked = useRef(false)
  const path = userId + '/' + filename
  const storage = supabase.storage.from(bucket)

  useEffect(() => {
    active.current = true
    let cancelled = false
    async function load() {
      try {
        const files = await supabase.storage.from(bucket).list(userId, {search: filename, limit: 100})
        if (files.error) throw files.error
        if (cancelled) return
        if (files.data?.some(file => file.name === filename)) {
          const {data, error} = await supabase.storage.from(bucket).download(path)
          if (error || !data) throw error || new Error('Image missing')
          if (!cancelled) setPicture(data)
        }
      } catch {
        if (!cancelled) { setLoadFailed(true); setError('Could not load your profile picture. Reopen your profile to retry.') }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => { cancelled = true; active.current = false }
  }, [userId, path])

  const [preview, setPreview] = useState('')
  useEffect(() => {
    if (!picture) { setPreview(''); return }
    const url = URL.createObjectURL(picture)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [picture])

  async function perform(label, task) {
    if (locked.current || loading || loadFailed || disabled) return
    locked.current = true
    setOperation(label)
    setError('')
    onBusy(true)
    try {
      await task()
    } catch (err) {
      if (active.current) {
        const message = err instanceof Error ? err.message : 'Could not update your profile picture. Please try again.'
        setError(message)
        notify(message, 'error')
      }
    } finally {
      locked.current = false
      if (active.current) { setOperation(''); onBusy(false) }
    }
  }

  async function upload(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || uploadRestricted) return
    await perform('Saving picture…', async () => {
      const blob = await prepareImage(file)
      const {error} = await storage.upload(path, blob, {upsert: true, contentType: 'image/jpeg', cacheControl: '0'})
      if (error) throw new Error('Could not save your profile picture. Please try again.')
      if (active.current) {
        setPicture(blob)
        notify('Profile picture saved.')
      }
    })
  }

  async function remove() {
    if (!window.confirm('Remove your profile picture?')) return
    await perform('Removing picture…', async () => {
      const {error} = await storage.remove([path])
      if (error) throw new Error('Could not remove your profile picture. Please try again.')
      // Verify it is gone; a denied delete can return no rows without an error.
      const remaining = await storage.list(userId, {search: filename, limit: 100})
      if (remaining.error || remaining.data?.some(file => file.name === filename)) throw new Error('Could not confirm picture removal. Reopen your profile to check.')
      if (active.current) {
        setPicture(null)
        notify('Profile picture removed.')
      }
    })
  }

  const initials = driverName.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase()
  const unavailable = disabled || loading || loadFailed || Boolean(operation)
  return <section className="driver-avatar" aria-label="Profile picture" aria-busy={loading || Boolean(operation)}>
    <div className="driver-avatar-preview">
      {preview && picture ? <img src={preview} alt="Your profile picture"/> : <span aria-label="Default profile picture">{initials || 'EXO'}</span>}
    </div>
    <div className="driver-avatar-controls">
      <strong>Profile picture</strong>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden disabled={unavailable||uploadRestricted} onChange={upload}/>
      <div className="driver-avatar-buttons">
        <button type="button" className="driver-avatar-upload" disabled={unavailable||uploadRestricted} onClick={() => input.current?.click()}>{picture ? 'Change picture' : 'Upload picture'}</button>
        {picture && <button type="button" className="driver-avatar-remove" disabled={unavailable} onClick={remove}>Remove</button>}
      </div>
      {uploadRestricted&&<p className="account-error">Profile picture uploads are restricted on your account.</p>}
      <p className="account-note">{loading ? 'Loading picture…' : operation || 'JPG, PNG or WebP. Cropped and saved automatically.'}</p>
    </div>
    <div className="driver-avatar-rules">
      <strong>Profile picture rules</strong>
      <p>Only use images you have permission to share. Nudity, sexual content, racism, discrimination, harassment and graphic violence are not permitted.</p>
      <p><strong>Breaking these rules will result in suspension from ExOPITWALL.</strong></p>
    </div>
    {error && <p className="account-error driver-avatar-error" role="alert">{error}</p>}
  </section>
}
