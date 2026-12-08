import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { MotionConfig } from "motion/react"
import App from "./App"
import { ErrorBoundary } from "./components/ErrorBoundary"
import { ThemeProvider } from "./lib/theme"
import { VoiceProvider } from "./lib/voice"
import "./styles.css"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <ThemeProvider>
          <VoiceProvider>
            <App />
          </VoiceProvider>
        </ThemeProvider>
      </MotionConfig>
    </ErrorBoundary>
  </StrictMode>,
)
