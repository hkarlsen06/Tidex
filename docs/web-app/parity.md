# Web app parity with iOS

This inventory compares the web app at app.tidex.no (`web/`) with the iOS app (`ios/`) as of 2026-12-05. It covers every screen and flow a user or admin reaches on iOS, push delivery, and the council's launch checklist. Out of scope are the Assistant, Siri and App Intents, widgets, Spotlight, Live Activities, App Store review prompts, iOS debug settings, the storage-unavailable screen and the legacy GoTrue session exchange. A note that starts with "Low gap" or "Medium gap" marks a row listed again under [Known gaps](#known-gaps). "Logged 05:10" points to the row of [decisions.tsv](decisions.tsv) whose ts holds that time.

## Sign-in and terms

| Feature | Web | Note |
|---|---|---|
| Log in with Apple, Google or email, field validation, unknown-email prompt | Same as iOS | Same button order, catalog keys and Clerk error map. The web shows the email and password errors together. iOS shows only the first. |
| Emailed second-factor code after a password sign-in | Same as iOS | The web code step leaves out the logo and ghosted paycheck that iOS keeps above the form. |
| Apple or Google sign-in on an account that needs an email code | Differs | iOS fails here. The web resumes at the code step, logged 04:55. |
| Apple sign-in | Differs | The web uses Clerk's OAuth redirect, which reaches Apple with the web Services ID in production, logged 09:05. |
| Auth errors while offline | Same as iOS | The web checks the connection before each Clerk call and shows the iOS offline message. |
| Sign up with Apple, Google or email, emailed code, 60-second resend cooldown | Same as iOS | A failed resend starts the cooldown only when Clerk rate-limits it, on both. |
| Forgot password | Same as iOS | The web prefills the email from the Log in draft, logged 05:45. |
| Log in and Sign up prefill each other, back chevron to Welcome | Same as iOS | |
| Terms acceptance and re-acceptance | Same as iOS | Both take the later of the terms and privacy dates, cache it for an hour, and let an earlier acceptor in when the manifest can't be reached. |
| Accept terms screen | Same as iOS | Decline signs out. Links open a new tab instead of an in-app browser. |
| Sign-up records the terms it showed | Same as iOS | A new account created through Log in sees the terms screen on both. |

## Gates, session and shell

| Feature | Web | Note |
|---|---|---|
| Maintenance gate | Same as iOS | Both poll app-config.json every 60 seconds, block signed-in and signed-out users, show `maintenanceMessage` in place of the standard text when it is set, and keep the last answer when a check fails. |
| Update-required gate | Differs | The web ignores minimumVersion, because the browser always loads the deployed build. A stale chunk reloads the page instead. |
| Session unavailable with Retry | Same as iOS | Same 15-second cap. The web lands here where iOS can open a stored local session offline, and it adds a Log out button. |
| Account deleted or banned elsewhere | Same as iOS | Neither has a dedicated screen. Both fall back to Log in. |
| Session ended outside the app's sign-out | Differs | As on iOS, the first load that finds the session gone clears the device state. The web also drops the browser's push subscription on that load, and the server drops it as soon as the session ends, through the Clerk webhook. |
| Loading screen while Clerk and the Tidex user resolve | Same as iOS | |
| Sign out | Differs | Low gap. Sign-out clears device state, keeps the pre-auth flag and removes the push subscription on both. The web keeps the currency picked before sign-in, which iOS clears, and forgets a dismissed Connect AI card, which iOS keeps for the next account. |
| App language for push text, app activity | Differs | The web never calls appActivity:record and sends users:setLocale once per language per device, logged 01:24 and 01:57. |
| Storage-unavailable screen, legacy GoTrue session exchange | Out of scope | The web keeps no local store and has no GoTrue sessions. |
| Tabs and startup tab | Same as iOS | The web shows a sidebar from 768 px and a floating tab bar capsule below. |
| Profile tab avatar, Friends unread badge | Same as iOS | The web caps the badge at 99+. |
| Re-tap the open tab | Same as iOS | |
| One displayed month shared by Home, Schedule, Add and Stats | Same as iOS | |
| Blur chats and friend calendars when the app leaves the foreground | Differs | A page can't hide content from the browser's own tab snapshots. |

## Welcome and onboarding

| Feature | Web | Note |
|---|---|---|
| Welcome page | Same as iOS | |
| Add-shift demo before sign-in | Same as iOS | Pay comes from the shared engine. |
| Signed-out routing, deep links kept through sign-in | Same as iOS | A deep link opened while signed out skips Welcome on the web. Guard.tsx documents this. |
| Purpose screen and friends-only setup | Same as iOS | |
| Invited user skips the purpose screen | Same as iOS | |
| Job basics and wage steps | Same as iOS | |
| Result screen and saving the carried demo shift | Same as iOS | |
| Reminder permission after saving the carried shift | Same as iOS | The browser asks at the start of the Save click, because its prompt needs the click. |
| Import calendar from the result screen | Differs | The web finishes onboarding before it opens the import page, so a user who backs out lands in the app. |
| When onboarding counts as finished | Differs | The web marks it finished on Done, Save or Not now, because its gate reads finished_onboarding. A reload on the result screen returns to the wage step, where saving again is safe. |
| Onboarding funnel recording | Same as iOS | Low gap. Web rows carry the platform web, and a signed-in step that failed to send waits under its own account. The friend invite steps aren't recorded. |

## Home

| Feature | Web | Note |
|---|---|---|
| Month total card and mixed-currency popover | Differs | The web leaves overlapping shifts out of the shift counts and of each currency's pay. iOS picks the currency first, so both can include a shift the total leaves out. |
| Payout card, details sheet and previous payout | Differs | Overlapping shifts count once on the web, also when they belong to different jobs. iOS sums each job on its own and pays both. |
| Payout totals across currencies | Differs | The web shows one total per currency where iOS adds every job together, and it keeps a job whose currencies cancel out. Comments in the shared engine call the iOS sum wrong. |
| Mark a payout received | Same as iOS | Both store it per device under the same key. |
| Pay settings link in payout details | Same as iOS | It opens the rates of the earnings period. Back returns to Home rather than the sheet, because pay settings is a page. |
| Fallback payout with no job breakdowns | Differs | The section takes the card's label, as on iOS. The web hides Add adjustment on purpose, because iOS would pass the job id "default". |
| Add and delete payroll adjustments, curated note and link | Same as iOS | Neither platform confirms a delete. |
| Editing an adjustment | Differs | The web keeps the stored payout date and tax treatment. iOS rewrites both, which can move or re-tax the adjustment. A code comment says this is on purpose. |
| Pay assumptions | Same as iOS | Both show them in onboarding only. |
| Featured shift or event card and its actions | Same as iOS | |
| Clock in, clock-out review, clock buttons setting | Same as iOS | The web also guards against a DST jump during a session. |
| Editing the start of an overnight clock session | Differs | The web keeps the session's date. iOS moves it to today, logged 05:10. |
| A clock session when a stored shift starts | Differs | Low gap. A session from earlier the same day moves the shift's start back on both. When it can't, as for a session from the day before, the web saves the earlier time as its own shift where iOS drops it. A code comment says why. |
| Clock session storage and elapsed time | Differs | Sessions are per device on both, logged 05:10. The web shows elapsed time in the tab title because it has no Live Activity. |
| First-shift prompt with a carried demo shift | Same as iOS | |
| Empty shift card, loading and error | Same as iOS | |
| Work-setup placeholder with friends' next shifts | Same as iOS | The friends list shows on Home only, and a tap opens the friend's calendar. |
| Month pager and its + button | Same as iOS | The label measures what fits and shows the full month, then the short month, then a two-digit year, as ViewThatFits does. Stats gives the pill less room, because the Month and Year switch shares its row. Below 768 px the controls keep to the tab bar's side edges. |
| Pull to refresh and sync indicator | Differs | The web is online-only with live queries and has no pull to refresh, logged 01:24. A sync pill stands in for the iOS sync indicator and shows Syncing, Offline or Reconnecting. Like the iOS indicator, it stays off the Friends screens. When a change waits for the connection, a Not saved yet notice takes the pill's place, over any open sheet, and closing the tab asks first. |
| Siri clock-out link, Live Activities, push registration alert | Out of scope | |

## Celebrations

| Feature | Web | Note |
|---|---|---|
| Shift-done celebration | Differs | The web ports the evaluator and its state keys. It also waits until every shift in a batch has saved, and it doesn't celebrate again when an edit turns a counted repeating occurrence into a stored shift. |
| Payday celebration | Same as iOS | |
| Celebration amount currency | Differs | The web uses the month's primary currency, iOS the settings currency. A code comment says the amount is that currency's total. |
| Overlay and reveal timing | Differs | The web shows the shift card and message 1.5 s after the sheet opens, where iOS waits 2 s. It skips the reveal only for reduced motion, because a page can't detect a screen reader. iOS also skips it under VoiceOver. The web draws the amount in the text colour at large-title size, not in the blue iOS hero font. |
| First-shift celebration after a calendar import | Same as iOS | |
| App Store review request | Out of scope | |

## Stats and data export

| Feature | Web | Note |
|---|---|---|
| Month and year periods, year picker, re-tap and swipe | Same as iOS | |
| Hero, pace chart, weeks grid, year section and months ledger | Same as iOS | The pace chart scrubs on hover or touch hold and works from the keyboard. Employment info opens a sheet instead of a popover. |
| Job filter | Differs | A shift left out because it overlaps another job's stays out under the web's filter. iOS loads only the filtered job, so it counts there. |
| Add-shift row for empty periods, screen-reader period announcements | Same as iOS | |
| Loading, error and empty states | Differs | The web shows a skeleton where iOS renders local data. The noLocalData and notAuthenticated states and the stale-data error copy can't occur, logged 06:40. |
| Detail space kept on an empty period | Same as iOS | |
| Stats PDF, Data PDF and CSV contents | Same as iOS | Both sum mixed currencies, an iOS bug the web keeps until both are fixed, logged 04:35. |
| Data period presets and custom range | Same as iOS | |
| CSV formula guard | Differs | The web escapes text that starts like a formula, where iOS writes it raw, logged 04:22. |
| Sharing an export | Differs | The web uses navigator.share or a download, because the browser has no share sheet. |
| Sync conflicts screen and its Settings row | Differs | The web has no offline queue, so offline conflicts can't arise, logged 01:24. |
| EarningsIntent donation | Out of scope | |

## Schedule

| Feature | Web | Note |
|---|---|---|
| Calendar or list view, hours or earnings cells | Same as iOS | Both remember the choice. The browser can't read Dynamic Type, so large text doesn't switch the web to the list. Below 1024 px the list toggle sits before the month picker and the Times and Earnings switch in the slot above it. From 1024 px the switch sits under the grid. |
| Month header totals and calendar cells | Same as iOS | Days are filled rounded tiles with the number top trailing, today's badge in the corner and times sized to the tile, in Schedule and in a friend's calendar. Shift count, amounts, conflict marker, event bar and job colours match. Job colours are mixed toward the text colour until they read at 4.5:1, where iOS draws them as picked. Days outside the month fade only their tile and show muted text, where iOS fades the whole day to 40%, because faded text can't reach 4.5:1. A copy preview shows the net amount only, where iOS adds the before-tax line. |
| Per-currency breakdown from the header total | Same as iOS | |
| ISO week numbers in calendar cells | Same as iOS | Mondays carry the week number in every calendar, Add's included. |
| Calendar cell labels for screen readers | Same as iOS | |
| Shift times | Same as iOS | Times print as 24-hour HH:mm, and time inputs follow the browser locale as iOS pickers follow the device, logged 10:15. |
| Highlight on newly added days | Same as iOS | The plus marker that iOS shows with Differentiate Without Color shows under the browser's increased-contrast setting. |
| Conflict warning on the view toggle | Same as iOS | |
| Swipe across the calendar to change month | Same as iOS | |
| Tapping a day, next shift card, first-shift prompt | Same as iOS | |
| Loading, error, work-setup placeholder, re-tap scrolls to today | Same as iOS | |
| Share the month as an image or into a chat | Same as iOS | Low gap. The image footer shows the word Tidex where iOS draws the logo. If the friend stops seeing your earnings before you send, the web redraws the staged image without pay. |
| Push and deep links that open a shift in Schedule or a date in Add | Same as iOS | Schedule lights the linked shifts for 8 seconds or opens the one shift, and Add opens the linked date and mode. |
| Multi-select copy, move and delete | Same as iOS | Touch long-press matches iOS. A mouse has no long press, so the web adds modifier-click and a select mode, which also shows the grid in place of the list. Escape ends a selection, copy or move. |
| Selection tip, tap outside to clear | Same as iOS | A mouse gets its own tip wording, because touch and hold doesn't apply. |
| Copy preview totals | Differs | The web prices copies with the full engine, overtime included, and adds 0 for a date where the copy would overlap a shift. iOS keeps the lower-paying of the two there. A code comment says this is on purpose. |
| Single-day bar Edit and Details | Differs | Details lists only shifts, and Edit asks which shift when a day has two. |
| List view, week groups, empty months, job filter chips | Same as iOS | |
| List row actions | Differs | Hover buttons and a menu replace the swipe actions the browser lacks. |
| List row content | Differs | The web adds a note line and a repeat icon. |
| "Not included in total" on a narrow row | Same as iOS | The label sits under the amount, clear of the time. |
| Offline use, pull to refresh, error alerts | Differs | The web is online-only with live queries, logged 01:24. Failed writes show a toast instead of an alert. |
| Screenshot prompt that suggests Share | Differs | Browsers fire no screenshot event. |
| Widget and Siri links, intent donation | Out of scope | |

## Shift and event details

| Feature | Web | Note |
|---|---|---|
| Details content | Same as iOS | |
| Edit in place, recurring occurrence edits, note-only save | Same as iOS | |
| Editing one time of a recurring occurrence | Differs | The web takes the times it didn't edit from the pattern as it is now, so another device's change survives, and refuses a save the merge would wrap past midnight. iOS saves both times as it saw them. A code comment says why. |
| Supplement and pause window editors | Same as iOS | The web reports a failed pause window save in a toast. iOS only logs it. |
| Reset to standard supplements on a stored shift | Differs | The web clears the shift's custom rules. iOS can leave them in place. |
| Manage a recurring series, stop after a date, remove a date | Same as iOS | |
| Share as image or send to chat, from Schedule or Home | Same as iOS | |
| Pay settings row | Same as iOS | It opens the rates of the shift's date. |
| Calendar subscription prompt | Same as iOS | |
| Change a shift's job | Differs | Web only. With two or more jobs, Edit Shift has a Job picker listing the active jobs with pay set up. Changing the job removes supplements set on the shift itself, and the form says so. On a repeating shift only that date changes. iOS receives the change through sync but can't make it. |
| Pay label in shift details | Differs | The web says Gross Pay when the job has no tax deduction. iOS always says Net Pay there, though its schedule rows say Gross Pay. |
| Event details | Same as iOS | |
| Recurring series editor and the recurring shifts list in Settings | Same as iOS | |
| Switching a series to no end date | Differs | The web can clear an end date. iOS keeps the old one. |

## Add and calendar

| Feature | Web | Note |
|---|---|---|
| Modes and the values carried between them | Same as iOS | |
| Single shifts | Same as iOS | |
| Payment suggestion card | Same as iOS | |
| Submit requirements | Same as iOS | The web uses a sheet instead of an alert, with the same rules. |
| Pay setup and inline Add job | Same as iOS | |
| Job picker for a user with one job | Same as iOS | |
| Pay settings shortcut in the job chooser | Differs | The web leaves Add for Settings. The draft saves on unmount, so nothing is lost. |
| Draft autosave and Start fresh | Same as iOS | The web keeps one draft per account, so an admin's own draft survives impersonation. iOS keeps one per device and clears it whenever the account changes. |
| Partial save error with Retry | Same as iOS | |
| Recurring shifts and events | Same as iOS | |
| Reminder permission and delivery | Differs | The browser allows the prompt only on a click and has no local notifications, so the web asks on Add and the server sends Web Push. |
| Where Add lands after saving | Differs | The web opens Schedule at the first saved day's month, not the month Add showed. |
| Keyboard Next and Done bar, blocked swipe-back | Differs | The browser has neither. |
| Add button beside the month picker on Home and Schedule | Same as iOS | Schedule shows it once the work setup is done, as iOS does. |
| Swipe across Add's calendar to change month | Missing | Low gap. Only the pager changes the month. |
| Calendar import | Differs | The web takes .ics files only, with no link import or provider help, logged 05:45. |
| .ics parsing, job choice and duplicates | Same as iOS | The web saves in userShifts:insertMany batches of 200 and resends the same ids on retry. iOS saves one shift at a time. |
| Calendar sync settings | Same as iOS | |
| Opening an existing sync link in a calendar app | Differs | The link shows once, and after that the only option is to rotate it, logged 02:10. |

## Friends

| Feature | Web | Note |
|---|---|---|
| Friends list and its states | Same as iOS | |
| List ordering and friend cards | Same as iOS | |
| Card taps | Differs | The avatar and a long press open the profile sheet over the friend's calendar, where iOS opens it over the list. |
| Share back from a card | Same as iOS | A toast replaces the alert. |
| Add menu with invite and add by email or username | Same as iOS | The web adds Copy invite link. |
| Re-tap pops to the list | Same as iOS | The tab link opens /friends. |
| Pull to refresh | Differs | Live queries make a manual refresh unnecessary. |
| Add by email or username | Same as iOS | |
| Hidden and blocked people | Same as iOS | |
| Invite links and pending invites | Same as iOS | The web shares tidex.no/invite links, logged 01:24. |
| Notification permission after sharing, inviting or chatting | Same as iOS | The browser shows its prompt only during a click, so the web asks at the click. After the system share sheet, a toast offers it instead. |
| Friend profile settings, stop sharing, block | Same as iOS | |
| Friend calendar and list, own shifts superimposed | Differs | Low gap. Overlapping shifts count once in the web's totals and the left-out one says so. The iOS calendar and list add up every shift. The web friend calendar keeps its own month with prev and next arrows. iOS moves the shared month and shows the month pill. The web also has no month swipe and no card for the friend's current or next shift under the calendar. |
| Friend shift details | Same as iOS | |
| Share a friend's shift | Differs | Send to chat never carries the friend's pay. iOS includes it when the friend shares earnings with you, and the server keeps it only for a recipient who may see it too. |
| Opening a friend's calendar from a shared-shift push | Same as iOS | The pushed days light up for 3 seconds once their month has loaded. |
| Screenshot reporting | Differs | Browsers can't detect screenshots. |

## Chat

| Feature | Web | Note |
|---|---|---|
| Open or create a thread | Same as iOS | |
| Thread header and menu | Same as iOS | Report user stays after blocking, and neither platform has Mute. The web drops Block user from the menu once the thread is read-only, where iOS keeps it. |
| Message list, read receipts and send states | Same as iOS | |
| Message menu, reactions, edit, delete and reply | Same as iOS | |
| Swipe to reply, swipe to show the time | Differs | The web uses long press, right click or the More button. Reply stays in the menu. |
| Typing indicators | Same as iOS | |
| Composer | Same as iOS | A file input can't cap how many photos are picked, so the web says which ones it left out, logged 04:22. |
| Attach a shift from the composer | Same as iOS | |
| Outbox for unsent messages | Differs | The web keeps it in memory only, logged 06:40. |
| Links in messages | Same as iOS | Low gap. A tidex:// link opens its web route, and one the web has no route for shows as text. A `tidex://sharing/manage` link opens the Friends list, where iOS opens the named friend's profile or the Add friend sheet. |
| Inbox page at /friends/chat | Differs | Only the web has it, and no screen links to it. |
| Send and receive images | Same as iOS | |
| Full-screen gallery | Same as iOS | Save downloads the file. |
| Gallery zoom | Same as iOS | Pinch, double-tap, ctrl+wheel and the Safari trackpad pinch zoom from 1x to 4x. The web has no rubber-band bounce at the limits. |
| Shift snapshot messages, Send to chat from Schedule | Same as iOS | |
| A shift ending at midnight sent to chat | Differs | The web sends it as ending at 00:00. iOS sends 24:00, which the server refuses. |
| Share a photo from another app into a chat | Differs | Only an installed web app in a Chromium browser can receive it, through Web Share Target. One image, an optional message and one friend, ordered as in the iOS share extension. After sending, the web opens the chat. |

## Notifications

| Feature | Web | Note |
|---|---|---|
| In-app toasts for messages and typing | Differs | Typing toasts come from live data on both. The web toasts a new message from the live inbox, with or without browser push. iOS toasts it only when the message's push arrives while the app is open. |
| In-app toasts for reactions and screenshots | Same as iOS | They need browser push on, as the iOS toasts need the push. |
| Notices for a new share or new shared shifts | Differs | The web toasts from the pushes the worker hands an open tab and from live friend data. Without browser push, shifts more than 30 days from today go unnoticed. |
| App icon badge | Same as iOS | Only an installed web app shows it, in Chrome, Edge or Safari from the Home Screen. |
| Permission row | Differs | The browser can't open its settings and needs a subscription per browser. The web reads the permission again when the tab regains focus. |
| Reminder and shared sections while permission is denied | Differs | They stay editable on the web, logged 06:40. |
| Shift reminder times, shared shifts toggle | Same as iOS | |
| Smart notifications | Differs | The web leaves the toggle out because the phone schedules them. Only a code comment says why. |
| Preferences shared between web and iPhone | Differs | Reminders set on the web go to every browser with push on. An iPhone that has its own settings keeps them, as the Settings note says. |
| Server pushes to browsers | Same as iOS | |
| Web actions push to friends | Same as iOS | |
| Shift and event reminders | Same as iOS | A server cron sends them to browsers, so a user with an iPhone and browser push gets each reminder on both. A reminder the server sends twice shows again quietly under the same tag, logged 08:50. |
| Pushes while the app is open | Same as iOS | The worker offers chat and share pushes to a focused, visible tab and waits up to a second for the signed-in app to take them. Outside Safari a taken push shows nothing, and Safari shows it quietly and the page closes it. A tab on Log in, a gate, an impersonating admin's tab, or one that doesn't answer in time gets the normal notification. |
| Notification actions, clearing read chat notifications | Differs | Chromium shows Mark as read on chat notifications. The worker offers it to open tabs and waits 300 ms for the signed-in app to take it. Otherwise it opens the chat, which marks it read. Opening a chat or a friend's calendar clears its notifications. Reply is left out, because the worker has no session to send with. |
| Sender photo on chat notifications | Same as iOS | Safari shows the site icon instead. |

## Settings and account

| Feature | Web | Note |
|---|---|---|
| Settings sections and their order | Same as iOS | |
| Siri and Widgets row, Debug row | Out of scope | |
| Connect AI promo card and screen | Same as iOS | |
| Admin row | Same as iOS | |
| Display name, username and email change | Same as iOS | |
| Avatar | Differs | One file input replaces the iOS choice between Take Photo and Library. Crop, size and remove match. |
| Shared schedule time zone | Differs | The web offers the device zone when the zone ID differs, iOS when the UTC offset differs. |
| Log out, log out everywhere | Differs | Same rows and confirmation. The web has no offline queue, so it drops the iOS unsynced-changes warning. |
| Delete account | Differs | The web disables it while impersonating. iOS has no such guard. |
| Editing disabled while offline | Same as iOS | |
| Password | Same as iOS | |
| Connected Google and Apple | Differs | Connecting uses Clerk's OAuth redirect instead of the native Apple sheet. |
| Theme, clock buttons, startup tab | Same as iOS | |
| Calendar colours | Differs | The web uses a segmented control without the preview tiles. |
| App language | Same as iOS | Both follow the system or browser language. Neither has an in-app picker. |
| Send feedback, feedback history | Same as iOS | Both trim the text before sending. |
| Connect AI introduction for upgraded installs | Out of scope | No web user predates the feature. |
| Legal links in Settings | Same as iOS | |

## Jobs and pay

| Feature | Web | Note |
|---|---|---|
| Manage jobs list | Same as iOS | The web uses a page where iOS uses a sheet. |
| Job name on its colour | Same as iOS | A job without a colour gets the blue fallback badge. |
| Set default, archive, restore, delete archived history | Same as iOS | |
| Reorder jobs | Differs | Up and down buttons replace drag, with the same result. |
| Unconfigured job opens pay setup first | Same as iOS | |
| Add job flow | Same as iOS | |
| Currency for a new job | Differs | The web asks on the details step, before the job exists. iOS asks on the wage step, after the job row is created, so the choice never reaches the job. Logged 10:15. |
| Default payday for a new job | Same as iOS | The default job's payday, then the settings', then the 15th. |
| Currency on the pay setup and Edit job sheets | Differs | The web shows it read-only, because the backend refuses currency changes, logged 05:55. |
| Current pay card, finish setup panel, job actions | Same as iOS | |
| Opening an archived or missing job | Differs | The web shows the same copy with a link to Manage jobs instead of a job picker sheet. |
| Pay settings for a shift's or payout's date | Same as iOS | |
| Pay history | Same as iOS | Payday changes drop out once a job is paid every two weeks. |
| What changed checklist and setup sheets | Same as iOS | |
| Wage change editor and planner | Same as iOS | The web saves the half-tax month in the same transaction, with the same result. |
| Wage entry detail, correct and delete | Same as iOS | |
| Tariffs | Same as iOS | |
| Supplement, overtime, break and tax rules | Same as iOS | |
| Payday and pay period changes | Same as iOS | |
| A payday edit while another device changes the paydays | Differs | The web applies the edit to the job's current paydays, so a correction made elsewhere survives. iOS saves the paydays its sheet built when it opened. A code comment says why. |
| Editing pay offline | Differs | Writes fail with an error, logged 01:24. |

## Admin and impersonation

| Feature | Web | Note |
|---|---|---|
| Admin entry and access | Same as iOS | |
| Overview | Same as iOS | A Refresh button replaces pull to refresh. |
| Admin stats | Same as iOS | Both show the server's sections, which split installs and finished setup by platform. |
| Users, filters, detail and actions | Same as iOS | iOS has a Phone row, but the backend always returns null for it. |
| Feedback inbox | Same as iOS | The web keeps the reply open and allows resending the same text. The server notifies only on the first reply. |
| Broadcast | Same as iOS | Send waits for the recipient count, logged 04:22. |
| Reports, shares and audit log | Same as iOS | |
| Start and stop impersonation | Same as iOS | iOS refuses while it has unsynced changes. The web has no queue, and the backend's expected_user_id check keeps in-flight writes off the other account. |
| Impersonation banner | Same as iOS | The backend ends the session at expiry, and the web then leaves the target's screen. |
| Terms and onboarding gates while impersonating | Differs | The web skips them, because acceptTerms is a no-op during impersonation, logged 01:24. |
| What impersonation blocks | Same as iOS | The web also hides pending invites and locks the schedule time zone, which the backend refuses during impersonation. iOS leaves the time zone editable, and the save fails. |
| Hide the impersonated account when the app goes to background | Differs | A page can't hide content from the browser's own tab snapshots. |

## Differs from iOS on purpose

Browser limits:

- Apple sign-in and connecting Apple or Google use Clerk's OAuth redirect. A website can't show the native Apple sheet.
- There is no update-required gate. The browser always loads the deployed build, and a failed chunk load reloads the page once.
- Notifications use Web Push from the server instead of APNs and local notifications. The browser shows its permission prompt only during a click and can't open its own settings, so the web asks at the click, and after the system share sheet a toast offers it.
- Safari revokes a subscription whose pushes show nothing, so a push the open app handles still appears there, quietly, and the app closes it.
- The app badge shows only in an installed web app, a shared photo arrives only in an installed Chromium app, Mark as read shows only in Chromium, and Safari shows the site icon instead of the sender's photo.
- The service worker has no session, so a chat notification has no Reply.
- Exports and the Stats PDF go through navigator.share or a download, since the browser has no share sheet.
- The clock shows elapsed time in the tab title instead of a Live Activity.
- Gestures become web controls. List rows get hover buttons and a menu, chat reply uses long press or right click, a mouse selects days with modifier-click or select mode and gets its own selection tip, jobs reorder with up and down buttons, and Add has no keyboard bar or swipe-back to block.
- Avatar upload uses one file input instead of separate camera and library choices.
- Browsers fire no screenshot event, so the web sends no screenshot reports and shows no Schedule share prompt.
- A page can't hide content from the browser's tab snapshots, so the web has no privacy blur for chats, friend calendars or an impersonated account.
- The browser can't read Dynamic Type, so large text doesn't switch Schedule to the list. The marker for new days follows the increased-contrast setting in place of Differentiate Without Color.
- A page can't detect a screen reader, so the celebration skips its timed reveal only for reduced motion, where iOS also skips it under VoiceOver.
- Legal links open a new tab.
- In Chrome and other Chromium browsers on Android, Back closes the open sheet, dialog or menu inside it. Safari and Firefox have no such event, so Back there leaves the page.

Logged decisions:

- The web is online-only with no offline edit queue, logged 01:24. It has no pull to refresh, no sync conflicts screen and no unsynced-changes warning at log out. A sync pill stands in for the iOS sync indicator and shows Syncing, Offline or Reconnecting. A change made while the connection is down waits in memory and saves when it returns, so a Not saved yet notice says to keep the page open, and closing the tab asks first. A refused write shows an error. A shift, series or event save that still conflicts after the automatic retry opens a sheet to keep either version. The chat outbox stays in memory, logged 06:40.
- Terms and onboarding gates skip while impersonating, logged 01:24.
- The web never calls appActivity:record, logged 01:24, or sharing:setLastSyncedAt, logged 08:50. It sends users:setLocale once per language per device, logged 01:57.
- Invites share tidex.no/invite links, logged 01:24.
- Calendar import takes .ics files only, with no link import or provider help, logged 05:45.
- The calendar sync link shows once and can then only be rotated, logged 02:10.
- An existing job's currency is read-only, logged 05:55, and a new job's currency is chosen on the details step, logged 10:15.
- The CSV export escapes text that starts like a formula, logged 04:22.
- The composer says which photos it left out, logged 04:22.
- Broadcast waits for the recipient count before Send, logged 04:22.
- Exports sum mixed currencies as iOS does, until both are fixed, logged 04:35.
- Reminder settings stay editable when the browser blocks notifications, logged 06:40.
- Stats has no noLocalData or notAuthenticated state and no stale-data error copy, logged 06:40.
- A reminder the server sends twice shows again quietly, logged 08:50.
- A clock review keeps an overnight session's date, and clock sessions stay per device, logged 05:10.
- Apple or Google sign-in resumes at the email code step where iOS fails, logged 04:55.
- Reset password prefills the email from the Log in draft, logged 05:45.

## Differs with no logged decision

On purpose according to a code comment or the launch checklist:

- Payout totals show one total per currency, and a job whose currencies cancel out stays on the payout. The engine comments call the iOS sum wrong.
- The fallback payout hides Add adjustment, because iOS passes the job id "default".
- Editing a payroll adjustment keeps its payout date and tax treatment. iOS rewrites both.
- Copy preview totals use full engine pricing and add 0 for a date where the copy would overlap a shift. iOS counts the lower-paid of the two there.
- Smart notifications are left out because the phone schedules them.
- The celebration amount uses the month's primary currency, because the amount is that currency's total.
- A clock session that can't move a stored shift's start is saved as its own shift up to that start, so no clocked time is lost or paid twice.
- An occurrence edit takes the times it left alone from the live pattern and refuses a merge that changes whether the shift crosses midnight.
- A payday edit applies to the job's current paydays, because another device may have changed them.
- A shift ending at midnight goes to chat as ending at 00:00, the form the server takes.
- A session that ends anywhere also takes the browser push subscriptions saved under it, through the Clerk webhook in `backend/convex/http.ts`.
- A signed-in onboarding funnel step waits under its own account until it is sent.
- The session-unavailable screen has a Log out button, which the launch checklist asks for on every blocking screen.

No reason recorded:

- Reset to standard supplements clears a stored shift's custom rules. iOS can leave them, so iOS may need to match.
- Import calendar from the onboarding result finishes onboarding first.
- Onboarding counts as finished only on Done, Save or Not now.
- The single-day bar's Details lists only shifts, and Edit asks which shift.
- List rows show a note line and a repeat icon.
- A recurring series can switch back to no end date.
- The job chooser's Pay settings leaves Add.
- Add lands on the first saved day's month.
- A /friends/chat inbox page exists that nothing links to.
- The time zone row compares zone IDs, not UTC offsets.
- Delete account and the schedule time zone are disabled, and pending invites are hidden, while impersonating.
- Calendar colours use a segmented control without previews.
- An archived job's pay settings link to Manage jobs instead of a job picker.
- A friend's shift sent to chat never carries their pay.
- The celebration shows the shift card and message 1.5 s after it opens, where iOS waits 2 s.
- Message toasts come from the live inbox, so they show without browser push.

## Known gaps

### Low

- When an impersonation ends while a page is still loading, the admin stays on that page instead of going Home. Admins only.
- The webhook covers ended, removed and revoked sessions. A session that expires without one of those events keeps its browser's push subscription until the app loads there or a send gets 404 or 410.
- A clock session left running through a whole stored shift, or whose split the server refused, is saved beside that shift on clock-out. Conflict analysis groups overlaps by date, so when the two rows have different dates both are paid. iOS does the same.
- Add's calendar has no month swipe, though iOS has one and the web Schedule does.
- Add's calendar keeps the earlier web cells, where iOS draws them as the same tiles as Schedule.
- A friend's calendar keeps its own month with prev and next arrows. iOS moves the shared month, shows the month pill, changes month on a swipe and shows the friend's current or next shift under the calendar.
- `clearSignedOutState` in `web/src/app/storage.ts` keeps `preAuthPreferredCurrency` and removes `hasDismissedConnectAICard`, the reverse of iOS. After signing out and in again, the dismissed Connect AI card shows again.
- The web records no friend_invite_opened, friend_invite_sent or friend_added funnel steps. Admin Stats shows none of them.
- `tidex://sharing/manage` opens the Friends list. iOS opens the named friend's profile, or the Add friend sheet when there is no highlight or no such friend. The backend sends no such link itself, so only one pasted into a chat or typed into an admin broadcast reaches it.
- The month image's footer shows the word Tidex where iOS draws the logo.
- Every writing mutation bumps one deployment-wide revision_counter document. Under e2e load on dev, writes failed on that conflict, logged 07:10 and 09:20. `backend/convex/lib/revision.ts` says to move to per-user counters if retries show up in the logs.
- `web/scripts/deploy` runs whatever wrangler `bunx` fetches, and nothing enforces deploying the backend before the web.

## iOS bugs found while matching

Paths are under `ios/TidexApp/`. The last column says what the web does.

| iOS file | What goes wrong | Web |
|---|---|---|
| `Features/Dashboard/ClockOutReviewSheet.swift` | Editing the start of a session that began before midnight moves the session to today. | Keeps its date. |
| `Features/Dashboard/TemporaryClockSession.swift` (ClockSessionReconciler) | A clock-in from the day before a shift that starts at 00:00 is dropped when the shift starts. A session from 00:30 before a 23:00 to 01:00 shift turns that shift into 00:30 to 01:00. | Saves the earlier time as its own shift. |
| `Features/Settings/Pay/PaySettingsWorkplaceSheets.swift` | Edit job offers a currency change on a job without agreement pay, which the server refuses with currency_immutable, so it never syncs. | Shows the currency read-only. |
| `Features/Settings/Pay/Components/AddJobSheet.swift` | Add job asks for the currency on the wage step, after the job row exists, so the choice never reaches the job. | Asks on the details step. |
| `Features/Dashboard/Components/PayrollDetailsSheet.swift`, `Features/Dashboard/DashboardPayrollCard.swift` | A payout adds jobs in different currencies into one total, and drops a job whose amounts cancel out across currencies, such as 1000 kr and a -$1000 correction. | One total per currency, and the job stays. |
| `Features/Dashboard/DashboardViewModel+Payroll.swift` | The fallback payout passes the job id "default" to Add adjustment. | Hides Add adjustment there. |
| `Features/Dashboard/Components/PayrollDetailsSheet.swift` | Editing an adjustment saves it with the open payout's date, and as net_manual while tax is off, which can move or re-tax it. | Keeps the stored date and tax treatment. |
| `Features/Settings/Data/DataSettingsViewModel.swift`, `Features/Stats/StatsView.swift` | The Data PDF, CSV and Stats PDF add amounts in different currencies into one total. | Same as iOS until both are fixed, logged 04:35. |
| `Features/Settings/Pay/PaySettingsViewModel.swift` (saveChange, writePayday) | A payday sheet saves the paydays it built when it opened, so a payday another device corrected meanwhile is lost. | Applies the edit to the current paydays. |
| `Features/Schedule/ShiftsViewModel+Editing.swift` (convertVirtualShift) | Editing one time of a recurring occurrence saves both times as the phone saw them, undoing another device's change to the other time. | Takes the untouched time from the live pattern. |
| `Features/Schedule/Components/ShiftSnapshotBuilders.swift` | A shift that ends at midnight goes to chat as ending at 24:00, which the server refuses, so it can't be sent. | Sends 00:00. |
| `Storage/Repositories/NotificationPreferencesRepository.swift`, `Storage/Sync/SyncCoordinator+NotificationPreferences.swift` | An iPhone with its own notification settings ignores server changes, and its next edit sends every field back, undoing a web change to friend shift alerts. | The Settings note says so. |
| `Features/Schedule/Components/CustomSupplementsEditorSheet.swift` | Reset to standard on a stored shift saves nil, which the edit reads as no change, so the custom supplements can stay. | Clears them. |
| `Features/Schedule/Components/RecurringShiftEditorSheet.swift` | A series with an end date can't go back to no end. The old end stays. | Clears the end. |
| `Features/AddShift/AddShiftViewModel+Loading.swift` | With Add already loaded, a link with a mode and a date opens Single, because the date is applied after the mode and forces Single. | Applies the date, then the mode. |
| `Features/Dashboard/DashboardViewModel+Payroll.swift` | The payout sums each job on its own, so when shifts in two jobs overlap it pays both. The month total pays one. Its base pay and supplement rows also add up excluded shifts within a job. | Overlaps count once, and the rows cover the shifts the payout pays. |
| `Services/Payroll/EarningsTotals.swift` | Home's shift counts and each currency's pay include shifts that are left out for overlapping. | Leaves them out. |
| `Services/Payroll/MonthlyPayrollReadService.swift` (loadContext) | Stats under a job filter loads only that job, so a shift left out for overlapping another job's counts there. | Stays out. |
| `Features/Friends/Views/SharedShiftsCalendarView.swift`, `Features/Friends/Views/SharedShiftsListView.swift` | A friend's day, week and month totals pay every overlapping shift, though `FriendsViewModel.paidSharedShifts` leaves them out. | Overlaps count once. |
| `Services/Auth/AuthService.swift` (signOutGlobal) | Log out everywhere leaves the other phones' push tokens registered, so a lost phone keeps showing the user's chat previews until the app opens there. | The Clerk webhook drops other browsers' subscriptions. |

## Checked at launch

The council's launch checklist, at this commit:

- Write helper with a per-row queue, expected_revision and one rebase and retry. Done. jobs.setDefault and wageSnapshots.applyChange skip the queue, so a later update to that job conflicts once and the retry covers it.
- App state keyed by viewer id, drafts and threads cleared on a switch. Done. Add drafts and the saved destination belong to one account, and a viewer change inside one session goes to Home.
- Gates skip terms and onboarding while impersonating, and Stop is always reachable. Done, with the chat composer gap above.
- Sign out on blocking screens, ensureCurrent once per session. Done.
- Earlier acceptors pass when the terms manifest can't be reached. Done.
- Legal and app-config fetched straight from tidex.no, maintenance gate. Done.
- CSP. Done. The Clerk Protect hosts and actions.tidex.no in connect-src are more than the app needs.
- One convex version. Done. Web and backend both run 1.49.0.
- Reload on vite:preloadError, backend deployed before web. The reload runs only online and once per build. The deploy order is written in the `tidex-web` skill and not enforced.
- payroll_update_required shows a reload screen. Done for reads. A refused write shows generic copy.
- Uploads re-encoded to JPEG, avatar fallback. Done. The server still accepts any image type for a profile picture, and JPEG, PNG, WebP, HEIC or HEIF for a chat image, as it does for iOS.
- attachments:record returns metadata for send(). Done.
- Orphan storage sweep. Done, with a cursor instead of a fixed window, logged 04:22.
- Open-on-the-web link on the marketing invite page. Committed as 29573d282 on this branch, not on main, so tidex.no doesn't show it.
- appActivity, setLocale and setLastSyncedAt. All three follow the log.
- Service worker. Done. `sw.js` has no fetch handler, and the share target's worker answers only under /share-target, so page loads pass neither.
- `web/.env.production`. It points at production Convex and the live Clerk key, as iOS does.
- No secrets committed. Clean. Source maps ship with the build, so the full source is public on app.tidex.no.
- `web/scripts/deploy`. It deploys to `main`, the production branch of the Pages project `tidex-app`.

What ran:

- Web and backend typecheck, unit tests and build on every merge.
- Playwright journeys at 360, 820 and 1440 px against dev Convex and the dev Clerk instance, with pushes injected by a fake push service. Full runs are logged 08:35, 09:20 and 04:05.
- The iOS PayEngineVectorTests and MCPContractFixtureTests on a simulator after each change to the shared engine, last logged 00:14.
- A sync check between the web and an iOS build on dev Convex in the simulator, logged 08:05.
- The production Clerk redirects for Apple and Google, which reach each provider's sign-in page with app.tidex.no/sso-callback accepted as the return address, logged 09:05.
- A smoke test on app.tidex.no with the App Review account at 360, 820 and 1440 px, with every write blocked so its data stayed as it was, logged 04:22.

What didn't run:

- A real Apple or Google token exchange, which needs a person with an account.
- Real devices. No Android phone, iPhone or Mac drove touch gestures, the Mac Safari trackpad pinch, or an installed web app with its badge and share target.
- Real push services. The Safari path that shows a handled push quietly and closes it, and the user-agent check that picks it, never ran.
- Background push, with no tab open.
- A real session ending in production. The production webhook answered a signed test event with 204 and an unsigned one with 401, but no live session was revoked to drive it.
- Older iOS builds against the changed backend. Most backend changes add optional fields or arguments. A few change existing behaviour: chat send strips pay from a shift snapshot whose owner no longer shares earnings with every member, sharing.sharedMonth returns one more day, and the overtime fix moves Live Activity and MCP pay. No old build ran against them.
