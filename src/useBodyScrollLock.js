import {useEffect} from 'react'

let lockCount = 0
let saved = null

export function setBodyScrollRestorePosition(y) {
  if (saved) saved.scrollY = y
}

export function acquireBodyScrollLock(doc = document, view = window) {
  let released = false
  const body = doc.body
  if (lockCount++ === 0) {
    const scrollY = view.scrollY
    saved = {
      scrollY,
      position: body.style.position,
      top: body.style.top,
      width: body.style.width,
      overflow: body.style.overflow,
    }
    body.style.position = 'fixed'
    body.style.top = `-${scrollY}px`
    body.style.width = '100%'
    body.style.overflow = 'hidden'
  }
  return () => {
    if (released) return
    released = true
    if (--lockCount !== 0 || !saved) return
    body.style.position = saved.position
    body.style.top = saved.top
    body.style.width = saved.width
    body.style.overflow = saved.overflow
    view.scrollTo(0, saved.scrollY)
    saved = null
  }
}

export default function useBodyScrollLock(active) {
  useEffect(() => {
    if (!active) return
    return acquireBodyScrollLock()
  }, [active])
}
