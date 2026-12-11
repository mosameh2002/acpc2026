import { existsSync } from 'node:fs'

const windowsChrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const executablePath = process.env.CHROME_PATH
  || (process.platform === 'win32' && existsSync(windowsChrome) ? windowsChrome : undefined)

// Linux/CI uses Playwright's installed Chromium; local Windows can reuse Chrome.
export const browserOptions = { headless: true, ...(executablePath ? { executablePath } : {}) }
