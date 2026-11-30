import '@fontsource-variable/overpass'
import '@fontsource-variable/cascadia-code'
import '../theme/tokens.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Shell } from './Shell'

// The header's height depends on its faces, and the Folder area sits below it.
await Promise.all([
  document.fonts.load('13px "Overpass Variable"'),
  document.fonts.load('13px "Cascadia Code Variable"'),
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Shell />
  </StrictMode>,
)
