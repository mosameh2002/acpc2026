import './notifications.css'

type Options = { personId: string; api: <T>(path: string, method?: string, body?: unknown) => Promise<T>; onMessage: () => void; onNotice: (message: string) => void }
export function mountDeviceNotifications(container: HTMLElement, options: Options) {
  let disposed = false, busy = false, enabled = false
  let registration: ServiceWorkerRegistration | undefined
  let publicKey = ''
  const preferenceKey = `acpc-device-notifications-${options.personId}`
  const saved = () => { try { return localStorage.getItem(preferenceKey) === 'on' } catch { return false } }
  const remember = (on: boolean) => { try { localStorage.setItem(preferenceKey, on ? 'on' : 'off') } catch { /* Optional preference. */ } }
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const standalone = matchMedia('(display-mode: standalone)').matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
  const supported = 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window
  const render = (message?: string) => {
    if (disposed) return
    let title = 'Stay in the loop', text = 'Get your task updates and emergency alerts on this device, even when the website is closed.', label = enabled ? 'Turn off' : 'Enable notifications', actionable = true
    if (!isSecureContext) { title = 'Notifications inside the website'; text = 'Device notifications need a secure HTTPS connection. Your updates are still available in Notifications.'; actionable = false }
    else if (ios && !standalone) { title = 'Set up notifications on iPhone or iPad'; text = 'Open this site in Safari, tap Share, then Add to Home Screen. Open ACPC from its new icon and tap Enable notifications. Requires iOS or iPadOS 16.4 or later.'; actionable = false }
    else if (!supported) { title = 'Your updates are here'; text = 'This browser does not support device notifications. Keep the website open and check Notifications for updates.'; actionable = false }
    else if (Notification.permission === 'denied') { title = 'Device notifications are blocked'; text = 'Allow notifications for this website in your browser or device settings, then come back here. Your in-app updates still work.'; label = 'Check again' }
    else if (enabled) { title = 'Device notifications are on'; text = 'You’ll receive updates for your role on this device. Keep notifications allowed in your device settings.' }
    container.replaceChildren()
    container.className = 'device-notifications'
    const copy = document.createElement('div'), heading = document.createElement('strong'), paragraph = document.createElement('p')
    heading.textContent = title; paragraph.textContent = message || text; copy.append(heading, paragraph); container.append(copy)
    if (actionable) {
      const button = document.createElement('button'); button.type = 'button'; button.id = 'device-notifications-action'; button.className = 'secondary-button'; button.textContent = busy ? 'Please wait…' : label; button.disabled = busy
      button.onclick = () => { void activate() }; container.append(button)
    }
    container.dataset.enabled = String(enabled)
  }
  const getRegistration = async () => {
    registration ||= await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })
    return await navigator.serviceWorker.ready
  }
  const keyBytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(key.length / 4) * 4, '=')), (c) => c.charCodeAt(0))
  const subscribe = async () => {
    const worker = await getRegistration()
    if (disposed) return
    const config = await options.api<{ enabled: boolean; publicKey: string }>('/api/notifications/config')
    if (disposed) return
    if (!config.enabled || !config.publicKey) throw new Error('Device notifications are not ready yet. Please try again shortly.')
    publicKey = config.publicKey
    let subscription = await worker.pushManager.getSubscription()
    if (!subscription) subscription = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) })
    if (disposed) return
    try { await options.api('/api/notifications/subscribe', 'POST', { subscription: subscription.toJSON() }) }
    catch (error) { enabled = false; throw error }
    if (disposed) return
    enabled = true; remember(true)
  }
  const activate = async () => {
    if (busy || disposed) return
    busy = true
    // Keep the native permission request directly inside the user's click gesture.
    const permission = !enabled && Notification.permission === 'default' ? Notification.requestPermission() : Promise.resolve(Notification.permission)
    render()
    try {
      if (enabled) {
        const subscription = await (await getRegistration()).pushManager.getSubscription()
        if (subscription) { await options.api('/api/notifications/subscribe', 'DELETE', { endpoint: subscription.endpoint }); await subscription.unsubscribe() }
        enabled = false; remember(false); options.onNotice('Device notifications are off. You can still read updates inside the website.')
      } else if (await permission === 'granted') {
        await subscribe()
        if (!disposed) options.onNotice('Notifications enabled. You’re ready to receive updates on this device.')
      }
      busy = false; render()
    } catch (error) { busy = false; render(error instanceof Error ? error.message : 'We could not enable notifications. Please try again. In-app updates are still available.') }
  }
  const onMessage = (event: MessageEvent) => { if (event.data?.type === 'acpc-notification' && !disposed) options.onMessage() }
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', onMessage)
  render()
  if (isSecureContext && supported && !(ios && !standalone) && Notification.permission === 'granted' && saved()) {
    busy = true; render()
    void subscribe().then(() => { busy = false; render() }).catch(() => { busy = false; render('Your device could not reconnect to notifications. Tap Enable notifications to try again.') })
  }
  return {
    destroy() { disposed = true; if ('serviceWorker' in navigator) navigator.serviceWorker.removeEventListener('message', onMessage) },
    isEnabled: () => enabled,
    async getEndpoint() { if (!supported) return undefined; try { return (await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription())?.endpoint } catch { return undefined } },
    async logout() {
      remember(false)
      try { const sub = await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription(); await sub?.unsubscribe() } catch { /* Server mapping is removed by logout. */ }
    },
  }
}
