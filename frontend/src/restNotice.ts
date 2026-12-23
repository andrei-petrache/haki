/**
 * "Rest over" as a notification from the phone itself, for a locked screen or
 * another app in front. The page's own clock starts it, so it needs no server
 * and no push service; a phone that puts the page to sleep may drop it.
 */
const TAG = 'haki-rest'

/** Whether asking makes sense: supported here, and not answered yet. */
export function canAskNotice(): boolean {
  return 'Notification' in window && 'serviceWorker' in navigator && Notification.permission === 'default'
}

/** Only when the app is not in front: there, the bar says it. */
export async function noticeRestOver(title: string, body: string): Promise<void> {
  if (!('Notification' in window) || Notification.permission !== 'granted' || !document.hidden) return
  const registration = await navigator.serviceWorker?.getRegistration()
  const options = { body, tag: TAG, icon: '/icon-192.png', vibrate: [300, 150, 300] }
  await registration?.showNotification(title, options)
}

/** Back in the app, or a new rest: the old notice has nothing left to say. */
export async function clearRestNotice(): Promise<void> {
  const registration = await navigator.serviceWorker?.getRegistration()
  for (const notice of (await registration?.getNotifications({ tag: TAG })) ?? []) notice.close()
}
