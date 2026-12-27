// SPDX-License-Identifier: GPL-3.0-only
const repository = 'https://github.com/ViYKiN/ExO-PITWALL'
const revision = import.meta.env.VITE_SOURCE_REVISION
const pinned = typeof revision === 'string' && /^[0-9a-f]{40}$/i.test(revision)
const sourceRef = pinned ? revision : 'v5-development'

export default function OpenSourceNotice({ garage = false }) {
  if (garage) {
    return (
      <aside className="open-source-notice garage-source-notice" aria-label="Setup Garage credits">
        <strong>Free &amp; open source</strong>
        <span>ACC converter adapted from <a href="https://github.com/RiddleTime/Race-Element" target="_blank" rel="noopener noreferrer">Race Element</a> (GPL-3.0). <a href={repository + '/tree/' + sourceRef + '/src/setupEngine'} target="_blank" rel="noopener noreferrer">Converter source &amp; credits</a>.</span>
      </aside>
    )
  }
  return (
    <footer className="open-source-notice" aria-label="Open-source licence">
      <span>ExOPITWALL · GNU GPL v3</span>
      <a href={repository + '/tree/' + sourceRef} target="_blank" rel="noopener noreferrer">{pinned ? 'Source code for this build' : 'Development source code'}</a>
      <a href={repository + '/blob/' + sourceRef + '/LICENSE'} target="_blank" rel="noopener noreferrer">Licence</a>
      <span>Software provided without warranty, subject to applicable law. You may redistribute it under the GPL.</span>
    </footer>
  )
}
