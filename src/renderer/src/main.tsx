import '@fontsource-variable/overpass'
import '@fontsource-variable/cascadia-code'
import './theme/tokens.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { installReview } from './review/install'
import { installFolderStatus } from './status/folderStatus'
import { installStatus } from './status/install'
import { installProbe } from './terminal/probe'
import { installAppearance } from './theme/appearance'

// Load both faces before the first render, so terminals measure their cells with the right font.
await Promise.all([
  document.fonts.load('13px "Overpass Variable"'),
  document.fonts.load('13px "Cascadia Code Variable"'),
])

installProbe()
installAppearance()
installStatus()
installFolderStatus()
installReview()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
