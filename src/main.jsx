import {discordReturn} from './discordReturn'
import {DiscordLinkCallback} from './DiscordLink'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import {Notifications} from './Notifications'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {discordReturn ? <DiscordLinkCallback /> : <App />}
    <Notifications />
  </StrictMode>,
)
