import { CloudRoot, useCloudRecords, useCloud } from './Cloud'
import Account from './Account'
import useBodyScrollLock,{setBodyScrollRestorePosition} from './useBodyScrollLock'
import {WarningNotice} from './MemberWarnings'
import { useLapVerification, LapVerificationControls, DetachedVerificationRequests } from './LapVerification'
import { useThresholdStaff } from './ThresholdManagement'
import AdminPanel from './AdminPanel'
import Leaderboards from './Leaderboards'
import MemberDirectory,{MemberDirectoryInvite} from './MemberDirectory'
import DriverProMembership from './DriverProMembership.jsx'
import Membership,{SimulatorAvailability} from './Membership'
import {MEMBERSHIP_PAGE,MEMBERSHIP_EVENT} from './proNavigation.js'
import {simulatorOptions,validSimulatorEdit} from './simulatorAvailability.js'
import {platformChoices,singleRegisteredPlatform,useDriverPlatforms} from './recordPlatform.js'
import {accountRequiredPages,MemberAccessGate,useMemberAccess} from './MemberAccess'
import MemberTeamHub from './MemberTeamHub'
import {tabStorage,readChoice,saveChoice,captureTeamInvite,clearTeamInvite,inviteFromHash} from './teamNavigation'
import {Journal,Strategy,Performance,Hardware,Feedback,PBBackup} from './V5'
import { useState, useEffect, useRef } from 'react'
import JSZip from 'jszip'
import {
  convertTyres,
  convertCamber,
  convertToe,
  convertCaster,
  convertElectronics,
  convertFuelStrategy,
  convertMechanicalGrip,
  convertDampers,
  convertAero
} from './setupEngine/accConverter'
import { games, getCars, getTracks } from './simData'
import './App.css'
import OpenSourceNotice from './OpenSourceNotice'
import CommunityWelcome from './CommunityWelcome'
import SetupComparison from './SetupComparison'
import SetupValues from './SetupValues.jsx'
import RaceCoach from './RaceCoach'
import MembershipModal from './MembershipModal'
import {useDriverPro} from './ProAccess'

const sections = [
  { icon: '⏱', name: 'Personal Bests', label: 'Driver Records', description: 'Personal bests and driver journal' },
  { icon: '🏆', name: 'Leaderboards', description: 'Compare your pace with the Pitwall community' },
  { icon: '👤', name: 'Drivers', description: 'Explore member-only driver profiles' },
  { icon: '⛽', name: 'Race Strategy', description: 'Calculate fuel, tyres and pit stops' },
  { icon: '🔧', name: 'Setup Garage', description: 'Import, store and compare setups' },
  { icon: '🎯', name: 'Race Coach', description: 'Scripted ACC console coaching for PRO drivers' },
  { icon: '📊', name: 'Performance', description: 'Track your driving improvements' },
  { icon: '⚙️', name: 'Hardware', description: 'Manage your sim racing equipment' },
  { icon: '👥', name: 'Team Hub', description: 'Connect with your teammates' },
]


const shortcuts = [
  ['Dashboard', 'Dashboard', 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z'],
  ['Personal Bests', 'Records', 'M9 2h6 M12 2v4 M18 8l2-2 M12 14l3-4 M20 14a8 8 0 1 1-16 0 8 8 0 1 1 16 0'],
  ['Race Strategy', 'Strategy', 'M4 21V4q4-3 8 0t8 0v10q-4 3-8 0t-8 0'],
  ['Team Hub', 'Teams', 'M13 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M2 21v-2a7 5 0 0 1 14 0v2 M16 4a4 4 0 0 1 0 8 M18 15q4 1 4 6'],
]

const storageKey = 'exopitwall-lap-records-v1'

function loadRecords() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || '[]')
    return Array.isArray(saved) ? saved : []
  } catch {
    return []
  }
}

function emptyForm() {
  return {
    game: 'Assetto Corsa Competizione',
    carClass: 'GT3',
    car: '',
    track: '',
    lap: '',
    sector1: '',
    sector2: '',
    sector3: '',
    ambient: '',
    trackTemp: '',
    conditions: 'Dry',
    session: 'Practice',
    setupType: 'Race',
    date: new Date().toLocaleDateString('en-CA'),
    notes: '',
    platform: '',
  }
}

function parseTime(value) {
  const match = value.trim().match(/^(\d{1,3}):([0-5]\d)\.(\d{3})$/)
  if (!match) return null

  const milliseconds =
    Number(match[1]) * 60000 +
    Number(match[2]) * 1000 +
    Number(match[3])

  return milliseconds > 0 ? milliseconds : null
}

function recordKey(record) {
  return JSON.stringify([
    record.game,
    record.carClass.trim().toLowerCase(),
    record.track.trim().toLowerCase(),
    record.conditions,
  ])
}

const setupCornerLabels = {
  leftFront: 'LEFT FRONT', rightFront: 'RIGHT FRONT',
  leftRear: 'LEFT REAR', rightRear: 'RIGHT REAR',
}

function MechanicalGripTab({ setup }) {
  const m = convertMechanicalGrip(setup)
  return (
    <div className="record-list mechanical-layout">
      <SetupValues className="mechanical-centred" heading="FRONT" rows={[
        ['Front Anti-Roll Bar', m?.frontARB],
        ['Brake Power', m?.brakePower, '%'],
        ['Brake Bias', m?.brakeBias, '%'],
        ['Steer Ratio', m?.steerRatio],
      ]} />
      <div className="setup-tyre-grid">
        {m?.suspension.map(wheel => (
          <SetupValues key={wheel.corner} heading={setupCornerLabels[wheel.corner]} rows={[
            ['Wheel Rate', wheel.wheelRate, ' N/m'],
            ['Bumpstop Rate', wheel.bumpstopRate],
            ['Bumpstop Range', wheel.bumpstopRange],
          ]} />
        ))}
      </div>
      <SetupValues className="mechanical-centred" heading="REAR" rows={[
        ['Rear Anti-Roll Bar', m?.rearARB],
        ['Differential Preload', m?.differentialPreload, ' Nm'],
      ]} />
    </div>
  )
}

function DampersTab({ setup }) {
  return (
    <div className="setup-tyre-grid">
      {convertDampers(setup).map(wheel => (
        <SetupValues key={wheel.corner} heading={setupCornerLabels[wheel.corner]} rows={[
          ['Bump', wheel.bump], ['Fast Bump', wheel.fastBump],
          ['Rebound', wheel.rebound], ['Fast Rebound', wheel.fastRebound],
        ]} />
      ))}
    </div>
  )
}

function AeroTab({ setup }) {
  const a = convertAero(setup)
  return (
    <div className="setup-tyre-grid">
      <SetupValues heading="REAR" rows={[
        ['Ride Height', a?.rearRideHeight, ' mm'],
        ['Rear Wing', a?.rearWing], ['Brake Ducts', a?.rearBrakeDuct],
      ]} />
      <SetupValues heading="FRONT" rows={[
        ['Ride Height', a?.frontRideHeight, ' mm'],
        ['Brake Ducts', a?.frontBrakeDuct],
      ]} />
    </div>
  )
}

function App() {
  const [setupPacks, setSetupPacks] = useState([])
  const [selectedSetup, setSelectedSetup] = useState(null)
  const [activeSetupTab, setActiveSetupTab] = useState('Tyres')
  const [setupView,setSetupView]=useState('Setup Viewer')
  const [setupSearch, setSetupSearch] = useState('')
  const [setupUploading, setSetupUploading] = useState(false)
  const [filterClass, setFilterClass] = useState('All')
  const [classDropdownOpen, setClassDropdownOpen] = useState(false)
  const [driverSearch, setDriverSearch] = useState('')
  const [simDropdownOpen, setSimDropdownOpen] = useState(false)
  const [searchDropdownOpen, setSearchDropdownOpen] = useState(false)
  const [trackDropdownOpen, setTrackDropdownOpen] = useState(false)
  const [carDropdownOpen, setCarDropdownOpen] = useState(false)
  const [inviteToken,setInviteToken]=useState(()=>captureTeamInvite(window.location,window.history,tabStorage()))
  const [page, setPage] = useState(()=>inviteToken?'Team Hub':readChoice(tabStorage(),'exo-active-page-v1',['Dashboard','Driver Journal','Admin Panel','Feedback',MEMBERSHIP_PAGE,...sections.map(s=>s.name)],'Dashboard'))
  const [membershipReturn,setMembershipReturn]=useState(null)
  const [membershipOpen,setMembershipOpen]=useState(false)
  const membershipFocus=useRef(null)
  useEffect(()=>saveChoice(tabStorage(),'exo-active-page-v1',page),[page])
  useEffect(()=>{
    const open=()=>{membershipFocus.current=document.activeElement;setMembershipOpen(true)}
    window.addEventListener(MEMBERSHIP_EVENT,open)
    return()=>window.removeEventListener(MEMBERSHIP_EVENT,open)
  },[])
  useEffect(()=>{
    const onHash=()=>{if(inviteFromHash(window.location.hash)){setInviteToken(captureTeamInvite(window.location,window.history,tabStorage()));setPage('Team Hub')}}
    window.addEventListener('hashchange',onHash)
    return()=>window.removeEventListener('hashchange',onHash)
  },[])
  function dismissInvite(){clearTeamInvite(tabStorage(),window.location,window.history);setInviteToken(null)}
  const {id: cloudUser, restrictions} = useCloud()
  const driverPro=useDriverPro(cloudUser)
  const registeredPlatforms=useDriverPlatforms(cloudUser)
  const memberAccess = useMemberAccess(cloudUser)
  const verification = useLapVerification(page === 'Personal Bests' && memberAccess.allowed)
  const thresholdStaff = useThresholdStaff()
  const [adminTool, setAdminTool] = useState(null)
  const [records, setRecords] = useCloudRecords(storageKey)
  const [allJournalRecords] = useCloudRecords("exo-journal-v1")
  const journalRecords=allJournalRecords.filter(row=>row.kind!=='coach_note')
  const [form, setForm] = useState(emptyForm)
  const [platformTouched,setPlatformTouched]=useState(false)
  const [editingId, setEditingId] = useState(null)
  const [showForm, setShowForm] = useState(false)
  const [filterGame, setFilterGame] = useState('All')
  const [search, setSearch] = useState('')
  const onlyPBs = true
  const [sort] = useState('track')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  useEffect(()=>{
    if(!showForm||editingId||platformTouched)return
    const suggested=singleRegisteredPlatform(form.game,registeredPlatforms)
    if(suggested)setForm(previous=>previous.platform?previous:{...previous,platform:suggested})
  },[registeredPlatforms,showForm,editingId,platformTouched,form.game])

  const bests = new Map()

  records.forEach(record => {
    const key = recordKey(record)
    const current = bests.get(key)

    if (!current || record.milliseconds < current.milliseconds) {
      bests.set(key, record)
    }
  })
const previousBests = new Map()
const runningBests = new Map()

const chronologicalRecords = [...records].sort(
  (a, b) => a.date.localeCompare(b.date)
)

chronologicalRecords.forEach(record => {
  const key = recordKey(record)
  const previous = runningBests.get(key)

  if (!previous || record.milliseconds < previous.milliseconds) {
    if (previous) {
      previousBests.set(record.id, previous)
    }

    runningBests.set(key, record)
  }
})
  const pbIds = new Set(
    Array.from(bests.values()).map(record => record.id)
  )

  const circuitCount = new Set(
    records.map(record =>
      record.game + '|' + record.track.toLowerCase()
    )
  ).size

  const carCount = new Set(
    records.map(record =>
      record.game + '|' + record.car.toLowerCase()
    )
  ).size

  const filteredRecords = records
    .filter(record => filterGame === 'All' || record.game === filterGame)
    .filter(record => filterClass === 'All' || record.carClass === filterClass)
    .filter(record => !onlyPBs || pbIds.has(record.id))
    .filter(record =>
      `${record.car} ${record.track} ${record.game} ${record.carClass}`
        .toLowerCase()
        .includes(search.toLowerCase())
    )
    .sort((a, b) => {
      if (sort === 'fastest') return a.milliseconds - b.milliseconds
      if (sort === 'track') return a.track.localeCompare(b.track)
      return b.date.localeCompare(a.date) || b.createdAt - a.createdAt
    })

  function updateForm(field, value) {
    setForm(previous => ({ ...previous, [field]: value }))
  }

  function changeGame(game) {
    if(!validSimulatorEdit(game,records.find(record=>record.id===editingId)?.game))return
    setForm(previous => ({
      ...previous,
      game,
      carClass: games[game].classes[0],
      car: '',
      track: '',
    }))
  }

  function persistRecords(nextRecords) {
    try {
      if (!setRecords(nextRecords)) throw new Error("Save blocked")
      return true
    } catch {
      setError('Unable to save. Check your sync status and available browser storage.')
      return false
    }
  }

  const lapForm = useRef(null)
  function revealLapForm() {
    setShowForm(true)
    requestAnimationFrame(() => {
      lapForm.current?.focus({ preventScroll: true })
      lapForm.current?.scrollIntoView({ block: 'start' })
    })
  }

  function startNewRecord() {
    setPlatformTouched(false)
    setForm({...emptyForm(),platform:singleRegisteredPlatform(emptyForm().game,registeredPlatforms)})
    setEditingId(null)
    setError('')
    setMessage('')
    revealLapForm()
  }

useEffect(() => {
  if (!message && !error) return

  const timer = setTimeout(() => {
    setMessage('')
    setError('')
  }, 5000)

  return () => clearTimeout(timer)
}, [message, error])
async function viewSetup(pack, filename) {
  try {
    let jsonText

    if (pack.name.toLowerCase().endsWith('.zip')) {
      const zip = await JSZip.loadAsync(pack.originalFile)
      jsonText = await zip.file(filename).async('string')
    } else {
      jsonText = await pack.originalFile.text()
    }

    const setup = JSON.parse(jsonText)

    setActiveSetupTab('Tyres')
    setSelectedSetup({
      name: filename.split('/').pop(),
      car: setup.carName,
      data: setup,
    })

    setError('')
  } catch {
    setError('Unable to open setup file.')
  }
}
async function uploadSetupPack(event) {
  const file = event.target.files[0]
  if (!file) return

  setSetupUploading(true)
  setError('')
  setMessage('')

  try {
    let setupFiles = []

    if (file.name.toLowerCase().endsWith('.zip')) {
      const zip = await JSZip.loadAsync(file)

      setupFiles = Object.values(zip.files)
        .filter(entry =>
          !entry.dir &&
          entry.name.toLowerCase().endsWith('.json') &&
          !entry.name.includes('__MACOSX/')
        )
        .map(entry => entry.name)
    } else if (file.name.toLowerCase().endsWith('.json')) {
      JSON.parse(await file.text())
      setupFiles = [file.name]
    }

    if (setupFiles.length === 0) {
      throw new Error('No JSON setup files found.')
    }

    const newPack = {
      id: crypto.randomUUID(),
      name: file.name,
      size: file.size,
      files: setupFiles,
      originalFile: file,
      uploadedAt: Date.now(),
    }

    setSetupPacks(previous => [...previous, newPack])
    setMessage('Setup pack uploaded successfully.')
  } catch (error) {
    setError(error.message || 'Unable to upload setup pack.')
  } finally {
    setSetupUploading(false)
    event.target.value = ''
  }
}
  function saveRecord(event) {
    event.preventDefault()
    setError('')
    setMessage('')

    const milliseconds = parseTime(form.lap)

    if (!milliseconds) {
      setError('Enter a valid lap time, for example 1:58.420.')
      return
    }

    if (!form.car.trim() || !form.track.trim()) {
      setError('Please enter a car and circuit.')
      return
    }

    const sectors = [form.sector1, form.sector2, form.sector3]

    if (sectors.some(value => value.trim() && !parseTime(value))) {
      setError('Sector times must use M:SS.mmm, for example 0:35.420.')
      return
    }

    const original = records.find(record => record.id === editingId)
    if(!validSimulatorEdit(form.game,original?.game)){setError('This simulator is coming soon.');return}
    if(form.platform&&!platformChoices(form.game,original?.platform).includes(form.platform)){setError('Select a compatible platform or leave it unrecorded.');return}
    const newRecord = {
      ...form,
      car: form.car.trim(),
      track: form.track.trim(),
      lap: form.lap.trim(),
      milliseconds,
      id: editingId || crypto.randomUUID(),
      createdAt: original?.createdAt || Date.now(),
    }

    const previousBest = records
      .filter(record =>
        record.id !== editingId &&
        recordKey(record) === recordKey(newRecord)
      )
      .sort((a, b) => a.milliseconds - b.milliseconds)[0]

    const isNewPB =
      !previousBest || milliseconds < previousBest.milliseconds

 if (!isNewPB) {
  setError('This lap is not faster than your current personal best.')
  return
}

const nextRecords = [
  ...records.filter(record =>
    record.id !== editingId &&
    recordKey(record) !== recordKey(newRecord)
  ),
  newRecord,
]

    if (!persistRecords(nextRecords)) return

    setMessage(
      editingId
        ? 'Lap record updated successfully.'
        : isNewPB
          ? 'New personal best! Lap record saved.'
          : 'Lap record saved successfully.'
    )

    setForm(emptyForm())
    setEditingId(null)
    setShowForm(false)
    setFilterGame('All')
    setSearch('')
  }

  function editRecord(record) {
    setPlatformTouched(true)
    setForm({ ...emptyForm(), ...record })
    setEditingId(record.id)
    setError('')
    setMessage('')
    revealLapForm()
  }

  function deleteRecord(id) {
    if (!window.confirm('Are you sure you want to delete this lap record?')) {
      return
    }

    if (persistRecords(records.filter(record => record.id !== id))) {
      if (editingId === id) {
        setShowForm(false)
        setEditingId(null)
      }
      setMessage('Lap record deleted.')
    }
  }

  // Both saved page names share a single navigation destination.
  const category = page === 'Driver Journal' ? 'Personal Bests' : page
  const inRecords = category === 'Personal Bests'
  const moreMenu = useRef(null)
  const [moreOpen,setMoreOpen]=useState(false)
  useBodyScrollLock(moreOpen)
  useEffect(()=>{
    const menu=moreMenu.current
    const onToggle=()=>setMoreOpen(menu.matches(':popover-open'))
    menu?.addEventListener('toggle',onToggle)
    return()=>menu?.removeEventListener('toggle',onToggle)
  },[])
  const categories = [
    { name: 'Dashboard', icon: '▦' },
    ...sections,
    { name: MEMBERSHIP_PAGE, icon: '◇' },
  ]
  if (memberAccess.allowed && thresholdStaff.allowed) {
    categories.push({ name: 'Admin Panel', icon: '🛡' })
  }
  const hasShortcut = name => shortcuts.some(([destination]) => destination === name)
  const proLocked=name=>name==='Race Coach'&&!driverPro.allowed
  const locked = name => proLocked(name)||accountRequiredPages.has(name) && !memberAccess.allowed
  const labelFor = (name, label) => label + (proLocked(name)?' — PRO membership required':locked(name) ? ' — registered members only' : '')

  function categoryButton({ name, icon, label = name }) {
    return (
      <button key={name} type="button" aria-label={labelFor(name, label)}
        aria-current={category === name ? 'page' : undefined}
        className={category === name ? 'active' : ''}
        onClick={() => navigate(name)}>
        <span className="category-icon" aria-hidden="true">{icon}</span>
        {label}
        {locked(name) && <span className="ma-nav-lock" aria-hidden="true">🔒 {proLocked(name)?'PRO':''}</span>}
      </button>
    )
  }

  function navigate(destination) {
    if(moreMenu.current?.matches(':popover-open'))setBodyScrollRestorePosition(0)
    moreMenu.current?.hidePopover?.()
    if(destination===MEMBERSHIP_PAGE&&page!==MEMBERSHIP_PAGE)setMembershipReturn(page)
    else if(destination!==MEMBERSHIP_PAGE)setMembershipReturn(null)
    setPage(destination)
    setAdminTool(null)
    setMessage('')
    setError('')
    window.scrollTo(0, 0)
  }

  return (
    <div className="app">
      <CommunityWelcome/>
      <aside className="sidebar">
        <div className="logo">
          ExO<span>PITWALL</span>
          <small>SIM RACING MANAGEMENT</small>
        </div>

        <nav className="category-list" aria-label="Categories">
          {categories.map(categoryButton)}
        </nav>

        <div className="sidebar-bottom"><button type="button" className="feedback-button" aria-current={page === 'Feedback' ? 'page' : undefined} onClick={()=>navigate("Feedback")}><span aria-hidden="true">▤</span> Send Feedback</button><div className="sidebar-footer">
          V5 DEVELOPMENT BUILD
          <small>V5 preview</small>
        </div></div>
      </aside>

      <nav className="mobile-tabs" aria-label="Main">
        {shortcuts.map(([name, label, path]) => (
          <button type="button" key={name} aria-label={labelFor(name, label)}
            aria-current={category === name ? 'page' : undefined} onClick={() => navigate(name)}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round"><path d={path}/></svg>
            {label}
          </button>
        ))}
        <button type="button" popoverTarget="more-categories" aria-current={!hasShortcut(category) ? 'true' : undefined}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
            {[5, 12, 19].map(x => <circle key={x} cx={x} cy="12" r="2"/>)}
          </svg>
          More
        </button>
      </nav>
      <div id="more-categories" ref={moreMenu} popover="auto">
        <nav className="category-list" aria-label="More categories">
          {categories.filter(({ name }) => !hasShortcut(name)).map(categoryButton)}
          {categoryButton({ name: 'Feedback', icon: '▤', label: 'Send Feedback' })}
        </nav>
      </div>

      <main className="main">
        {import.meta.env.VITE_LOCAL_TEST === 'true' && <div className="local-test-banner" role="status">LOCAL V5 TEST ENVIRONMENT · Isolated Supabase data · External services disabled</div>}
        <header>
          <div>
            <div className="eyebrow">SIM RACING MANAGEMENT</div>
            <h1>{inRecords ? 'Driver Records' : page}</h1><p>{page === 'Admin Panel' ? 'Manage ExOPITWALL' : page===MEMBERSHIP_PAGE?'BASIC and PRO membership':page==='Race Strategy'?'ACC console: calculate fuel, tyres and pit stops':sections.find(s=>s.name===category)?.description||"Your racing workspace"}</p>
          </div>
          <Account />
        </header>

        {inRecords && (
          <div className="v5-tabs record-tabs" role="group" aria-label="Driver Records">
            {['Personal Bests', 'Driver Journal'].map(tab => (
              <button type="button" key={tab} aria-pressed={page === tab}
                className={page === tab ? 'active' : ''} onClick={() => navigate(tab)}>
                {tab}
              </button>
            ))}
          </div>
        )}

        {page === 'Setup Garage' && <div className="v5-tabs setup-main-tabs" role="group" aria-label="Setup Garage views">{['Setup Viewer','Setup Comparison'].map(tab=><button type="button" key={tab} className={setupView===tab?'active':''} aria-pressed={setupView===tab} onClick={()=>setSetupView(tab)}>{tab}{tab==='Setup Comparison'&&<span className="setup-pro-lock" aria-label={driverPro.allowed?'PRO':'PRO membership required'}>{driverPro.allowed?'PRO':'🔒 PRO'}</span>}</button>)}</div>}

        {page==='Dashboard'&&cloudUser&&<WarningNotice restrictions={restrictions}/>}
        {page==='Team Hub'&&inviteToken&&!memberAccess.allowed&&<section className="panel"><h2>Team invitation received</h2><p>Sign in to review your invitation. Friends beta accounts require a separate email invitation. If that opens another tab, reopen the team invitation link afterwards.</p><button type="button" className="secondary-button" onClick={dismissInvite}>Dismiss invitation</button></section>}
        {accountRequiredPages.has(page)&&page!=='Race Coach'&&!memberAccess.allowed ? <MemberAccessGate feature={page} access={memberAccess}/> : page === 'Race Coach' ? <RaceCoach userId={cloudUser} onBack={()=>navigate('Dashboard')}/> : page === 'Drivers' ? <MemberDirectory/> : page === 'Leaderboards' ? <Leaderboards/> : page === 'Admin Panel' ? (memberAccess.allowed&&thresholdStaff.allowed?<AdminPanel staff={thresholdStaff} selected={adminTool} onSelect={setAdminTool}/>:<section className="panel"><p>Staff access required.</p></section>) : page === 'Dashboard' ? (
          <>
            <section className="welcome">
              <div className="eyebrow">DRIVER OVERVIEW</div>
              <h2>Welcome to your garage.</h2>
              <p>Manage your racing performance in one place.</p>
            </section>
            {cloudUser&&<DriverProMembership userId={cloudUser}/>}
            {!cloudUser&&<MemberDirectoryInvite compact/>}
            <SimulatorAvailability compact/>

            <div className="stats">
              {[
                ['Personal Bests', bests.size],
                ['Uploaded Setups', setupPacks.reduce((n, pack) => n + pack.files.length, 0)],
                ['Sessions Logged', journalRecords.length],
                ['Championships', '—'],
              ].map(([label, value]) => (
                <div className="stat" key={label}>
                  <p>{label}</p>
                  <strong>{value}</strong>
                </div>
              ))}
            </div>

            <h2 className="section-title">Your racing tools</h2>

            <div className="tools">
              {sections.map(section => (
                <button
                  className="tool-card"
                  key={section.name}
                  onClick={() => navigate(section.name)}
                >
                  <span className="tool-icon">{section.icon}</span>
                  <h3>{section.label || section.name}</h3>
                  <p>{section.description}</p>
                  <span className="open-tool">OPEN →</span>
                </button>
              ))}
            </div>
          </>
        ) : page === 'Personal Bests' ? (
          <>
            <section className="welcome">
              <div className="eyebrow">DRIVER PERFORMANCE</div>
              <h2>Personal Bests</h2>
              <p>Record your laps, monitor progress and beat your best.</p>
              <button className="primary-button" onClick={startNewRecord}>
                + Add Lap Record
              </button>
            </section>

            <div className="stats">
              {[
                ['Personal Bests', bests.size],
                ['Lap Records', records.length],
                ['Circuits', circuitCount],
                ['Cars Driven', carCount],
              ].map(([label, value]) => (
                <div className="stat" key={label}>
                  <p>{label}</p>
                  <strong>{value}</strong>
                </div>
              ))}
            </div>

            <PBBackup records={records} persist={persistRecords}/>
            {message && (
  <div className="toast-notification toast-success" role="status">
    <div>
      <strong>Success</strong>
      <p>{message}</p>
    </div>
    <button onClick={() => setMessage('')}>×</button>
  </div>
)}

{error && (
  <div className="toast-notification toast-error" role="alert">
    <div>
      <strong>Lap not saved</strong>
      <p>{error}</p>
    </div>
    <button onClick={() => setError('')}>×</button>
  </div>
)}

            {showForm && (
              <section className="panel lap-entry" ref={lapForm} tabIndex={-1}>
                <div className="panel-heading">
                  <h2>{editingId ? 'Edit Lap Record' : 'New Lap Record'}</h2>
                  <button
                    className="secondary-button"
                    onClick={() => {
                      setShowForm(false)
                      setEditingId(null)
                      setError('')
                    }}
                  >
                    Cancel
                  </button>
                </div>

                <form onSubmit={saveRecord}>
                  <div className="form-grid">
                     <label>Platform (self-reported)
                       <select value={form.platform||''} onChange={event=>{setPlatformTouched(true);updateForm('platform',event.target.value)}}>
                         <option value="">Not recorded</option>
                         {platformChoices(form.game,form.platform).map(p=><option key={p} value={p}>{p}</option>)}
                       </select>
                     </label>
                    <label>
                      Simulator
                      <select
                        value={form.game}
                        onChange={event => changeGame(event.target.value)}
                      >
                        {simulatorOptions(records.find(record=>record.id===editingId)?.game,true).map(option => (
                          <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>
                        ))}
                      </select>
                    </label>

                    <label>
                      Car Class
                      <select
                        value={form.carClass}
                        onChange={event =>
  setForm(previous => ({
    ...previous,
    carClass: event.target.value,
    car: '',
  }))
}>
                        {games[form.game].classes.map(item => (
                          <option key={item}>{item}</option>
                        ))}
                      </select>
                    </label>

                    <label>
  Car
  <div style={{ position: 'relative' }}>
    <input
      required
      value={form.car}
      placeholder="Search or select car"
      autoComplete="off"
      onFocus={() => setCarDropdownOpen(true)}
      onBlur={() => setCarDropdownOpen(false)}
      onChange={event => {
        updateForm('car', event.target.value)
        setCarDropdownOpen(true)
      }}
    />

    {carDropdownOpen && (
      <div className="search-dropdown">
        {getCars(form.game, form.carClass)
          .filter(car =>
            car.toLowerCase().includes(form.car.toLowerCase())
          )
          .map(car => (
            <div
              key={car}
              className="search-option"
              onMouseDown={event => {
                event.preventDefault()
                updateForm('car', car)
                setCarDropdownOpen(false)
              }}
            >
              {car}
            </div>
          ))}
      </div>
    )}
  </div>
</label>

<label>
  Circuit and Layout
  <div style={{ position: 'relative' }}>
    <input
      required
      value={form.track}
      placeholder="Search or select circuit"
      autoComplete="off"
      onFocus={() => setTrackDropdownOpen(true)}
      onBlur={() => setTrackDropdownOpen(false)}
      onChange={event => {
        updateForm('track', event.target.value)
        setTrackDropdownOpen(true)
      }}
    />

    {trackDropdownOpen && (
      <div className="search-dropdown">
        {getTracks(form.game)
          .filter(track =>
            track.toLowerCase().includes(form.track.toLowerCase())
          )
          .map(track => (
            <div
              key={track}
              className="search-option"
              onMouseDown={event => {
                event.preventDefault()
                updateForm('track', track)
                setTrackDropdownOpen(false)
              }}
            >
              {track}
            </div>
          ))}
      </div>
    )}
  </div>
</label>

<label>
  Lap Time
  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
    {['Minutes', 'Seconds', 'Milliseconds'].map((name, index) => (
      <div key={name} style={{ flex: index === 2 ? 1.5 : 1, minWidth: 0 }}>
        <input
          className="lap-input"
          aria-label={name}
          inputMode="numeric"
          maxLength={index === 2 ? 3 : 2}
          placeholder={index === 2 ? '000' : '00'}
          value={(form.lap || '').split(/[:.]/)[index] || ''}
          onChange={event => {
            const parts = (form.lap || '').split(/[:.]/)
            const limit = index === 2 ? 3 : 2
            const value = event.target.value.replace(/\D/g, '').slice(0, limit)

            parts[index] = value

            updateForm('lap', `${parts[0] || ''}:${parts[1] || ''}.${parts[2] || ''}`)

            if (value.length === limit && index < 2) {
              event.target.parentElement.nextElementSibling
                ?.querySelector('input')?.focus()
            }
          }}
          style={{ width: '100%', textAlign: 'center' }}
        />
        <small>{name}</small>
      </div>
    ))}
  </div>
</label>

                    <label>
                      Date Achieved
                      <input
                        required
                        type="date"
                        value={form.date}
                        onChange={event => updateForm('date', event.target.value)}
                      />
                    </label>

{['sector1', 'sector2', 'sector3'].map((sector, index) => (
  <label key={sector}>
    Sector {index + 1} (Optional)
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
      {['Minutes', 'Seconds', 'Milliseconds'].map((name, i) => (
        <div key={name} style={{ flex: i === 2 ? 1.5 : 1, minWidth: 0 }}>
          <input
            aria-label={`Sector ${index + 1} ${name}`}
            inputMode="numeric"
            maxLength={i === 2 ? 3 : 2}
            placeholder={i === 2 ? '000' : '00'}
            value={(form[sector] || '').split(/[:.]/)[i] || ''}
            onChange={event => {
              const parts = (form[sector] || '').split(/[:.]/)
              const limit = i === 2 ? 3 : 2
              const value = event.target.value.replace(/\D/g, '').slice(0, limit)

              parts[i] = value

              updateForm(
                sector,
                parts.some(Boolean)
                  ? `${parts[0] || ''}:${parts[1] || ''}.${parts[2] || ''}`
                  : ''
              )

              if (value.length === limit && i < 2) {
                event.target.parentElement.nextElementSibling
                  ?.querySelector('input')?.focus()
              }
            }}
            style={{ width: '100%', textAlign: 'center' }}
          />
          <small>{name}</small>
        </div>
      ))}
    </div>
  </label>
))}
                    <label>
                      Ambient Temperature °C
                      <input
                        type="number"
                        step="0.1"
                        value={form.ambient}
                        placeholder="20"
                        onChange={event => updateForm('ambient', event.target.value)}
                      />
                    </label>

                    <label>
                      Track Temperature °C
                      <input
                        type="number"
                        step="0.1"
                        value={form.trackTemp}
                        placeholder="25"
                        onChange={event => updateForm('trackTemp', event.target.value)}
                      />
                    </label>

                    <label>
                      Track Conditions
                      <select
                        value={form.conditions}
                        onChange={event => updateForm('conditions', event.target.value)}
                      >
                        <option>Dry</option>
                        <option>Damp</option>
                        <option>Wet</option>
                      </select>
                    </label>

                    <label>
                      Session Type
                      <select
                        value={form.session}
                        onChange={event => updateForm('session', event.target.value)}
                      >
                        <option>Practice</option>
                        <option>Qualifying</option>
                        <option>Race</option>
                        <option>Hotlap</option>
                      </select>
                    </label>

                    <label>
                      Setup Type
                      <select
                        value={form.setupType}
                        onChange={event => updateForm('setupType', event.target.value)}
                      >
                        <option>Race</option>
                        <option>Qualifying</option>
                        <option>Default</option>
                        <option>Custom</option>
                        <option>Not recorded</option>
                      </select>
                    </label>

                    <label className="full-width">
                      Driver Notes
                      <textarea
                        rows="4"
                        value={form.notes}
                        placeholder="Handling, setup changes and driving observations..."
                        onChange={event => updateForm('notes', event.target.value)}
                      />
                    </label>
                  </div>

                  <button className="primary-button" type="submit">
                    {editingId ? 'Update Lap Record' : 'Save Lap Record'}
                  </button>
                </form>
              </section>
            )}

            {memberAccess.allowed?<DetachedVerificationRequests records={records} verification={verification}/>:<MemberAccessGate feature="Lap Verification" access={memberAccess} compact/>}
            <section className="panel">
              <div className="panel-heading">
                <h2>Personal Bests</h2>
                <span className="muted">{filteredRecords.length} results</span>
              </div>

              <div className="filters">
                <div style={{ position: 'relative' }}>
  <input
    aria-label="Search lap records"
    placeholder="Search saved cars or circuits..."
    aria-describedby="pb-search-note"
    value={search}
    onFocus={() => setSearchDropdownOpen(true)}
    onBlur={() => setSearchDropdownOpen(false)}
    onChange={event => {
      setSearch(event.target.value)
      setSearchDropdownOpen(true)
    }}
  />

  {searchDropdownOpen && (
    <div className="search-dropdown">
      <div
        className="search-option"
        onMouseDown={event => {
          event.preventDefault()
          setSearch('')
          setSearchDropdownOpen(false)
        }}
      >
        All circuits
      </div>

      {[...new Set(records.map(record => record.track))]
        .sort((a, b) => a.localeCompare(b))
        .filter(track =>
          track.toLowerCase().includes(search.toLowerCase())
        )
        .map(track => (
          <div
            key={track}
            className="search-option"
            onMouseDown={event => {
              event.preventDefault()
              setSearch(track)
              setSearchDropdownOpen(false)
            }}
          >
            {track}
          </div>
        ))}
    </div>
  )}
</div>

                <div style={{ position: 'relative' }}>
  <button
    type="button"
    className="sim-filter-button"
    aria-expanded={simDropdownOpen}
    onClick={() => setSimDropdownOpen(!simDropdownOpen)}
    onBlur={() => setSimDropdownOpen(false)}
  >
    {filterGame === 'All' ? 'All Simulators' : filterGame}
    <span>⌄</span>
  </button>

  {simDropdownOpen && (
    <div className="search-dropdown">
      {['All', ...Object.keys(games)].map(game => (
        <div
          key={game}
          className="search-option"
          onMouseDown={event => {
            event.preventDefault()
            setFilterGame(game)
            setFilterClass('All')
            setSimDropdownOpen(false)
          }}
        >
          {game === 'All' ? 'All Simulators' : game}
        </div>
      ))}
    </div>
    )}
</div>
<div style={{ position: 'relative' }}>
  <button
    type="button"
    className="sim-filter-button"
    aria-expanded={classDropdownOpen}
    onClick={() => setClassDropdownOpen(!classDropdownOpen)}
    onBlur={() => setClassDropdownOpen(false)}
  >
    {filterClass === 'All' ? 'All Car Classes' : filterClass}
    <span>⌄</span>
  </button>

  {classDropdownOpen && (
    <div className="search-dropdown">
      {['All', ...new Set(filterGame === 'All' ? Object.values(games).flatMap(game => game.classes) : games[filterGame].classes)].map(carClass => (
        <div
          key={carClass}
          className="search-option"
          onMouseDown={event => {
            event.preventDefault()
            setFilterClass(carClass)
            setClassDropdownOpen(false)
          }}
        >
          {carClass === 'All' ? 'All Car Classes' : carClass}
        </div>
      ))}
    </div>
  )}
</div>
<input
  aria-label="Compare drivers"
  placeholder="Compare drivers..."
  value={driverSearch}
  onChange={event => setDriverSearch(event.target.value)}
   title="Online driver comparisons coming soon"
/>
              </div>
              <p id="pb-search-note" className="pb-search-note">Only cars and circuits with recorded personal bests are shown.</p>
              {filteredRecords.length === 0 ? (
                <div className="empty-state">
                  <span>⏱</span>
                  <h3>No lap records found</h3>
                  <p>Add a lap record or change your filters.</p>
                </div>
              ) : (
                <div className="record-list">
                  {[...filteredRecords].sort((a, b) => {
  const classOrder = ['GT3', 'GT2', 'GT4', 'Cup', 'TCX']

  const rank = carClass => {
    const index = classOrder.findIndex(
      name => name.toLowerCase() === carClass.toLowerCase()
    )
    return index === -1 ? classOrder.length : index
  }

  return (
    rank(a.carClass) - rank(b.carClass) ||
    a.carClass.localeCompare(b.carClass) ||
    a.track.localeCompare(b.track)
  )
}).map((record, index, sortedRecords) => (
  <div key={record.id}>
    {(index === 0 ||
      sortedRecords[index - 1].carClass !== record.carClass) && (
      <h2 className="class-heading">{record.carClass}</h2>
    )}

    <article className="lap-record">
                      <div className="record-top">
                        <div>
                          <div className="eyebrow">{record.game}</div>
                          <h3>{record.track}</h3>
                          <p>{record.car} · {record.carClass}</p>
                        </div>

                        <div className="time-block">
                          {pbIds.has(record.id) && (
                            <span className="pb-badge">PERSONAL BEST</span>
                          )}
                          <strong>{record.lap}</strong>
                        </div>
                      </div>

                      <div className="record-details">
                        <span>Platform: {record.platform?`${record.platform} (self-reported)`:'Not recorded'}</span>
                        <span>{record.conditions}</span>
                        <span>{record.session}</span>
                        <span>{record.setupType && record.setupType !== 'Not recorded' ? record.setupType + ' Setup' : 'Setup not recorded'}</span>
                        <span>{record.date.split('-').reverse().join('.')}</span>
                        {record.ambient !== '' && (
                          <span>Air: {record.ambient}°C</span>
                        )}
                        {record.trackTemp !== '' && (
                          <span>Track: {record.trackTemp}°C</span>
                        )}
                      </div>

                      {(record.sector1 || record.sector2 || record.sector3) && (
                        <div className="sector-times">
                          {[record.sector1, record.sector2, record.sector3].map(
                            (value, index) => (
                              <div key={index}>
                                <small>SECTOR {index + 1}</small>
                                <strong>{value || '—'}</strong>
                              </div>
                            )
                          )}
                        </div>
                      )}

                      {record.notes && (
                        <p className="record-notes">{record.notes}</p>
                      )}

                      {memberAccess.allowed&&<LapVerificationControls record={record} verification={verification}/>}
                      <div className="record-actions">
                        <button
                          className="secondary-button"
                          onClick={() => editRecord(record)}
                        >
                          Edit
                        </button>
                        <button
                          className="delete-button"
                          onClick={() => deleteRecord(record.id)}
                        >
                          Delete
                        </button>
                      </div>
                    </article>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <p className="storage-notice">
              {cloudUser ? "Records sync to your account when online. Check sync status above." : "Records are stored locally in this browser."}
            </p>
          </>
        ) : (
          page === 'Setup Garage' && setupView==='Setup Viewer' && selectedSetup ? (
  <section className="panel">
    <button
      className="secondary-button"
      onClick={() => setSelectedSetup(null)}
    >
      Back to Setup Garage
    </button>

    <div className="setup-viewer-header">
  <div className="setup-viewer-info">
    <span className="setup-viewer-label">
      ACC / SETUP VIEWER
    </span>

    <h2>
      {selectedSetup.car === 'ford_mustang_gt3'
        ? 'Ford Mustang GT3'
        : selectedSetup.car?.replaceAll('_', ' ')}
    </h2>

    <p>{selectedSetup.name}</p>
  </div>

  <div className="setup-viewer-icon">⚙</div>
</div>

<div className="setup-tabs">
  {[
    'Tyres',
    'Electronics',
    'Fuel & Strategy',
    'Mechanical Grip',
    'Dampers',
    'Aero'
  ].map(tab => (
    <button
  key={tab}
  className={
    activeSetupTab === tab
      ? 'primary-button'
      : 'secondary-button'
  }
  onClick={() => setActiveSetupTab(tab)}
>
  {tab}
</button>
  ))}
</div>
{activeSetupTab === 'Mechanical Grip' && <MechanicalGripTab setup={selectedSetup.data} />}
{activeSetupTab === 'Dampers' && <DampersTab setup={selectedSetup.data} />}
{activeSetupTab === 'Aero' && <AeroTab setup={selectedSetup.data} />}
{activeSetupTab === 'Fuel & Strategy' && (
  <div className="setup-tyre-card">
    <h3>FUEL & STRATEGY</h3>

    {[
      ['Fuel', 'fuel', ' L'],
      ['Tyre Compound', 'tyreCompound', ''],
      ['Tyre Set', 'tyreSet', ''],
      ['Front Brake Pads', 'frontBrakePads', ''],
      ['Rear Brake Pads', 'rearBrakePads', ''],
      ['Fuel Per Lap', 'fuelPerLap', ' L']
    ].map(([label, key, unit]) => (
      <div className="setup-value-row" key={key}>
        <span>{label}</span>
        <strong>
          {convertFuelStrategy(selectedSetup.data)?.[key] == null
            ? 'Unverified'
            : `${convertFuelStrategy(selectedSetup.data)[key]}${unit}`}
        </strong>
      </div>
    ))}
  </div>
)}
{activeSetupTab === 'Electronics' && (
  <div className="setup-tyre-card">
    <h3>ELECTRONICS</h3>

    {[
      ['Traction Control', 'tractionControl'],
      ['ABS', 'abs'],
      ['ECU Map', 'ecuMap'],
      ['Telemetry Laps', 'telemetryLaps'],
      ['Traction Control 2', 'tractionControl2']
    ].map(([label, key]) => (
      <div className="setup-value-row" key={key}>
        <span>{label}</span>
        <strong>
          {convertElectronics(selectedSetup.data)?.[key] ?? 'Unverified'}
        </strong>
      </div>
    ))}
  </div>
)}
{activeSetupTab === 'Tyres' && (
  <div className="setup-tyre-grid">
    {[
      ['LEFT FRONT', 'leftFront'],
      ['RIGHT FRONT', 'rightFront'],
      ['LEFT REAR', 'leftRear'],
      ['RIGHT REAR', 'rightRear']
    ].map(([label, corner]) => (
      <div className="setup-tyre-card" key={corner}>
        <h3>{label}</h3>

        <div className="setup-value-row">
          <span>Tyre Pressure</span>
          <strong>
            {convertTyres(selectedSetup.data)?.[corner]?.toFixed(1) ?? 'Unavailable'} PSI
          </strong>
        </div>
        <div className="setup-value-row">
  <span>Toe</span>
  <strong>
    {convertToe(selectedSetup.data)?.[corner] == null
      ? 'Unverified'
      : `${convertToe(selectedSetup.data)[corner].toFixed(2).replace('-', '−')}°`}
  </strong>
</div>
        <div className="setup-value-row">
  <span>Camber</span>
  <strong>
    {convertCamber(selectedSetup.data)?.[corner] == null
      ? 'Unverified'
      : `${convertCamber(selectedSetup.data)[corner].toFixed(1).replace('-', '−')}°`}
  </strong>
</div>
{(corner === 'leftFront' || corner === 'rightFront') && (
  <div className="setup-value-row">
    <span>Caster</span>
    <strong>
      {convertCaster(selectedSetup.data)?.[corner] == null
        ? 'Unverified'
        : `${convertCaster(selectedSetup.data)[corner].toFixed(1)}°`}
    </strong>
  </div>
)}
      </div>
    ))}
  </div>
)}
  </section>
) : page === 'Setup Garage' && setupView==='Setup Viewer' ? (<>
  <section className="panel setup-selection">
    <div className="panel-heading">
      <h2>ACC / SETUP VIEWER</h2>
    </div>

    <div className="setup-upload-area">
      <h3>Upload Setup Pack</h3>
      <p>Upload your ZIP or JSON setup files.</p>

      <input
        type="file"
        accept=".zip,.json"
        id="setup-upload"
        onChange={uploadSetupPack}
        hidden
      />

      <button
        className="primary-button"
        disabled={setupUploading}
        onClick={() => document.getElementById('setup-upload').click()}
      >
        Browse Files
      </button>
    </div>

    <div className="setup-packs-heading">
      <h3>Uploaded Setup Packs</h3>
      <button type="button" className="delete-button" disabled={!setupPacks.length || setupUploading}
        onClick={() => { setSetupPacks([]); setSelectedSetup(null); setActiveSetupTab('Tyres') }}>
        Clear All
      </button>
    </div>

    {setupPacks.length === 0 ? (
  <div className="empty-state">
    <h3>No setup packs uploaded</h3>
    <p>Upload your first setup pack to get started.</p>
  </div>
) : (
  <div className="record-list">
    {setupPacks.map(pack => (
      <article className="lap-record" key={pack.id}>
        <div className="record-top">
          <div>
            <h3>{pack.name}</h3>
            <p>{pack.files.length} setup files</p>
          </div>
        </div>

        {pack.files.map(filename => (
  <div className="setup-file-row" key={filename}>
    <span>{filename.split('/').pop()}</span>

    <div className="setup-file-actions">
      <button type="button" className="secondary-button" onClick={() => viewSetup(pack, filename)}>
        View Setup
      </button>
      <button type="button" className="delete-button setup-remove-file"
        aria-label={`Remove ${filename.split('/').pop()}`} title="Remove setup"
        onClick={() => setSetupPacks(previous => previous.map(item => item.id === pack.id
          ? { ...item, files: item.files.filter(file => file !== filename) } : item
        ).filter(item => item.files.length > 0))}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7" />
        </svg>
      </button>
    </div>
  </div>
))}
      </article>
    ))}
  </div>
)}
  </section>
  </>
) : page === 'Setup Garage' ? null : page === MEMBERSHIP_PAGE ? <Membership userId={cloudUser} returnPage={membershipReturn} onBack={()=>navigate(membershipReturn||'Dashboard')}/> : page === 'Race Strategy' ? null : page === 'Driver Journal' ? <Journal records={records} persist={persistRecords} userId={cloudUser}/> : page === 'Performance' ? <Performance records={records} onCoach={question=>{sessionStorage.setItem('exo-race-coach-question',question);navigate('Race Coach')}}/> : page === 'Hardware' ? <Hardware/> : page === 'Team Hub' ? <MemberTeamHub userId={cloudUser} inviteToken={inviteToken} onDismissInvite={dismissInvite}/> : page === 'Feedback' ? <Feedback/> : (
  <section className="welcome">
            <h2>{page}</h2>
            <p>This feature is currently under development.</p>
            <button
              className="primary-button"
              onClick={() => navigate('Dashboard')}
            >
              Back to dashboard
            </button>
          </section>
        ))}
        {page==='Setup Garage'&&<div hidden={setupView!=='Setup Comparison'}><SetupComparison packs={setupPacks} userId={cloudUser} onBack={()=>setSetupView('Setup Viewer')}/></div>}
        {(page==='Race Strategy'||page===MEMBERSHIP_PAGE&&membershipReturn==='Race Strategy')&&<div hidden={page!=='Race Strategy'}><Strategy/></div>}
        <OpenSourceNotice />
      </main>
      {membershipOpen&&<MembershipModal userId={cloudUser} returnFocus={membershipFocus.current} onClose={()=>setMembershipOpen(false)}/>}
    </div>
  )
}

export default function CloudApp(){return <CloudRoot><App/></CloudRoot>}
