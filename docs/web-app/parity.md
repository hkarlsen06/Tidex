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
| Update-required gate | Differs | The web ignores minimumVersion, because the browser always loads the deployed build. A stale chunk reloads the page once, when the person goes to another screen. Hovering a link, which preloads its code, does not. |
| Session unavailable with Retry | Same as iOS | Same 15-second cap. The web lands here where iOS can open a stored local session offline, and it adds a Log out button. Once the app is open, a lost connection keeps it open, and the session token is fetched when the connection returns. |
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
| Month total card and mixed-currency popover | Same as iOS | Both leave overlapping shifts out before they count shifts or split pay by currency. |
| Payout card, details sheet and previous payout | Same as iOS | Overlapping shifts count once, also when they belong to different jobs. When the next payday has no pay, both show the next one that does, up to three months ahead, and the empty payday when none has any. Both price the shifts of all three months for that search, so the payout shown is always whole. |
| Payout totals across currencies | Differs | The web shows one total per currency where iOS adds every job together, and it keeps a job whose currencies cancel out. Comments in the shared engine call the iOS sum wrong. |
| Mark a payout received | Same as iOS | Both store it per device under the same key. |
| Pay settings link in payout details | Same as iOS | It opens the rates of the earnings period. Back returns to Home rather than the sheet, because pay settings is a page. |
| Fallback payout with no job breakdowns | Differs | The section takes the card's label, as on iOS. The web hides Add adjustment on purpose, because iOS would pass the job id "default". |
| Add and delete payroll adjustments, curated note and link | Same as iOS | Neither platform confirms a delete. |
| Editing an adjustment | Same as iOS | Both keep the stored payout date, tax treatment and currency. |
| Pay assumptions | Same as iOS | Both show them in onboarding only. |
| Featured shift or event card and its actions | Same as iOS | |
| Clock in, clock-out review, clock buttons setting | Same as iOS | The web also guards against a DST jump during a session. |
| Editing the times of an overnight clock session | Same as iOS | Both keep the session's dates when one time is edited, and pick the dates nearest the clocked times when both are. |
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
| Job filter | Same as iOS | A shift left out because it overlaps another job's stays out under the filter. |
| Add-shift row for empty periods, screen-reader period announcements | Same as iOS | |
| Loading, error and empty states | Differs | The web shows a skeleton where iOS renders local data. The noLocalData and notAuthenticated states and the stale-data error copy can't occur, logged 06:40. |
| Detail space kept on an empty period | Same as iOS | |
| Stats PDF, Data PDF and CSV contents | Differs until the next iOS release | The web keeps currencies apart since 2026-12-24: each row names its job's currency, the file ends with one sum row per currency, the PDF's figures at the top are the main currency's, and the CSV has the currency as a new last column. The Stats PDF holds only the job the page is filtered to. iOS has both fixes waiting for its next release; the released build adds the currencies together and exports every job. |
| The year's best month | Differs until the next iOS release | Picked among the months up to today since 2026-12-24, so a month that is only scheduled is never the best. iOS has the same fix waiting for its next release. |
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
| Copy preview totals | Differs | Both price copies with the full engine, overtime included. The web adds 0 for a date where the copy would overlap a shift. iOS keeps the lower-paying of the two there. A code comment says this is on purpose. |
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
| Editing one time of a recurring occurrence | Differs | The web takes the times it didn't edit from the pattern as it is now, so another device's change survives, and refuses a save the merge would wrap past midnight. iOS saves both times as it saw them. A code comment says why. Both keep a break and supplements set on that date alone, and Reset to standard drops those supplements. The web keeps the break and supplements when it ends a running occurrence now, too. |
| Supplement and pause window editors | Same as iOS | The web reports a failed pause window save in a toast. iOS only logs it. |
| Reset to standard supplements on a stored shift | Same as iOS | Both clear the shift's custom rules. |
| Manage a recurring series, stop after a date, remove a date | Same as iOS | |
| Share as image or send to chat, from Schedule or Home | Same as iOS | |
| Pay settings row | Same as iOS | It opens the rates of the shift's date. |
| Calendar subscription prompt | Same as iOS | |
| Change a shift's job | Differs | Web only. With two or more jobs, Edit Shift has a Job picker listing the active jobs with pay set up. Changing the job removes supplements set on the shift itself, and the form says so. On a repeating shift only that date changes. iOS receives the change through sync but can't make it. |
| Pay label in shift details | Differs | The web says Gross Pay when the job has no tax deduction. iOS says Net Pay there on purpose (192f9b956), though its schedule rows say Gross Pay. |
| Event details | Same as iOS | |
| Recurring series editor and the recurring shifts list in Settings | Same as iOS | |
| Switching a series to no end date | Same as iOS | |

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
| Friend calendar and list, own shifts superimposed | Differs | Low gap. Overlapping shifts count once in both platforms' totals. The web friend calendar keeps its own month with prev and next arrows. iOS moves the shared month and shows the month pill. The web also has no month swipe and no card for the friend's current or next shift under the calendar. |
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
| A shift ending at midnight sent to chat | Same as iOS | The web sends it as ending at 00:00. iOS sends 24:00, which the server stores as 00:00. |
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
| Currency for a new job | Same as iOS | Asked on the first step, before the job exists. |
| Default payday for a new job | Same as iOS | The default job's payday, then the settings', then the 15th. |
| Currency on the pay setup and Edit job sheets | Same as iOS | Read-only, because the backend refuses currency changes, logged 05:55. |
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
| A payday edit while another device changes the paydays | Differs | Both apply the edit to the paydays the job has now, so a correction that has arrived survives. A phone that edits a payday before it has synced the other device's change still keeps its own paydays when the two merge. |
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
- Exports summed mixed currencies as iOS did, logged 04:35. Changed 2026-12-24: the web totals each currency on its own, as iOS does from its next release.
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
- Copy preview totals add 0 for a date where the copy would overlap a shift. iOS counts the lower-paid of the two there.
- Smart notifications are left out because the phone schedules them.
- The celebration amount uses the month's primary currency, because the amount is that currency's total.
- A clock session that can't move a stored shift's start is saved as its own shift up to that start, so no clocked time is lost or paid twice.
- An occurrence edit takes the times it left alone from the live pattern and refuses a merge that changes whether the shift crosses midnight.
- A session that ends anywhere also takes the browser push subscriptions saved under it, through the Clerk webhook in `backend/convex/http.ts`.
- A signed-in onboarding funnel step waits under its own account until it is sent.
- The session-unavailable screen has a Log out button, which the launch checklist asks for on every blocking screen.

Found in the web audit of 2026-12-24 and kept as they are, decided that day. In the delete and wage-change entries the web is the correct one, and the iOS side is in the table of iOS bugs below:

- Schedule's week totals show one total per currency. iOS shows only the month's main currency, or the chosen job's. It added the currencies together until `5ae0c875c`, which also gave its list rows the job's currency, as on the web.
- Delete with days selected in more than one month deletes every selected day's shifts. iOS counts them all and deletes only the shown month's.
- A new wage change keeps what the person edited when its date moves across other entries. iOS lets an edited value that equals the entry before follow the next entry.
- Chat shows an email address as plain text, where iOS links it with mailto, and opens an `http://` link as `https://`.
- A legacy shift without a job shows the default job's badge in Schedule.
- The conflict badge counts conflicts in the shown month only.
- A touch drag over Schedule selects only the days the finger crosses. iOS selects the whole range from the first day, deselects when that day was selected, and takes days back when the finger returns. Not checked on a phone.
- The shared month image leaves out other months' days and week numbers, and its before-tax line differs. The shared shift image has no Customized badge and no units. iOS has one Share menu item.
- Small formatting differences: sentence case of dates, the spacing around the dash in a time range, multi-day event intervals, arrows and ordinals in payday text in right-to-left languages, the weekday in a friend's preview, the export file name's prefix, and line breaks in a maintenance message.
- Add job lists Tariff before Custom, where iOS lists Custom first. Both start on Custom.
- The pay editor writes only the sections that changed and leaves an unchanged pay period alone.
- The "unusually large" payment suggestion compares with a different set of shifts.
- Switching an event to All day keeps its typed times, so switching back restores them. iOS clears them.
- A friend's schedule resolves the repeated hour at the end of summer time differently, and differs in how it shows an end date, where it goes after a friend is removed, which days it selects while laid over, how it highlights new shifts (by id), and the invite spinner offline. Moving a friend to the bottom keeps the sheet open.
- The profile shows the Google or Apple photo where iOS shows initials. Remove image is offered only for an uploaded picture.
- Reports open on All, where iOS opens on Open. The feedback history shows one line per entry, where iOS shows two.
- The Security screen and Log out everywhere are locked while impersonating, like the profile name and email, because Clerk's user is still the admin.
- The PDF report prints English labels, dates and digits in a language its font can't print: Arabic, Bengali, Chinese, Hebrew, Hindi, Japanese, Korean, Persian, Tamil, Thai and Urdu.

No reason recorded:

- Import calendar from the onboarding result finishes onboarding first.
- Onboarding counts as finished only on Done, Save or Not now.
- The single-day bar's Details lists only shifts, and Edit asks which shift.
- List rows show a note line and a repeat icon.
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
- In the PDF report, a name or job name written in a script its font lacks (Arabic, Bengali, Chinese, Hebrew, Hindi, Japanese, Korean, Persian, Tamil, Thai, Urdu) comes out blank. Found 2026-12-24, with the owner.
- In the PDF report, a custom period's two dates are cut with an ellipsis in Vietnamese, Latvian, Brazilian Portuguese, Russian and Ukrainian, where they are wider than the field. Whole months and years fit. In Swahili a long weekday name is still cut when the table has a job column. Found 2026-12-24.
- The copy preview adds a copy's amount in another currency to the primary currency's total. iOS did the same until `a6b42d4ab` and now shows what the copies add in their own currency. Rare, left alone 2026-12-24.
- A text message deleted while offline is still sent when the connection returns and then removed, because it is already in Convex's queue. The friend can get a notification for it. Accepted 2026-12-24.
- Any website can open `/share` with its own picture through a form post to `/share-target`, which the Web Share Target has to accept. The person still has to pick a friend and press Send. Accepted 2026-12-24.
- Whether a screen reader reads the animated money amounts has not been checked with one.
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
| `Features/Dashboard/TemporaryClockSession.swift` (ClockSessionReconciler) | A clock-in from the day before a shift that starts at 00:00 is dropped when the shift starts. A session from 00:30 before a 23:00 to 01:00 shift turns that shift into 00:30 to 01:00. | Saves the earlier time as its own shift. |
| `Features/Dashboard/Components/PayrollDetailsSheet.swift`, `Features/Dashboard/DashboardPayrollCard.swift` | A payout adds jobs in different currencies into one total, and drops a job whose amounts cancel out across currencies, such as 1000 kr and a -$1000 correction. | One total per currency, and the job stays. |
| `Features/Dashboard/DashboardViewModel+Payroll.swift` | The fallback payout passes the job id "default" to Add adjustment. | Hides Add adjustment there. |
| `Features/Settings/Data/DataSettingsViewModel.swift`, `Features/Stats/StatsView.swift` | The Data PDF, CSV and Stats PDF add amounts in different currencies into one total. | One sum row per currency since 2026-12-24. |
| `Storage/LocalStoreActor+ServerMerge.swift` (autoMergeJob) | A payday saved before the phone has pulled another device's payday change replaces all of the job's paydays when the two merge. `SyncPushMergeTests` expects this. | Applies the edit to the current paydays, because it is always online. |
| `Features/Schedule/ShiftsViewModel+Editing.swift` (convertVirtualShift) | Editing one time of a recurring occurrence saves both times as the phone saw them, undoing another device's change to the other time. | Takes the untouched time from the live pattern. |
| `Storage/Repositories/NotificationPreferencesRepository.swift`, `Storage/Sync/SyncCoordinator+NotificationPreferences.swift` | An iPhone with its own notification settings ignores server changes, and its next edit sends every field back, undoing a web change to friend shift alerts. | The Settings note says so. |
| `Features/Schedule/ShiftsViewModel+Selection.swift`, `Features/Schedule/ShiftsView+Actions.swift` | A selection kept across months is counted in full, but Delete removes only the shown month's shifts. Found 2026-12-24. | Deletes every selected day's shifts. |
| `Features/Settings/Pay/Models/WageEditorDraft.swift` (rebase), `Features/Settings/Pay/WageSnapshotEditorInput.swift` (rebasingUneditedSettings) | Moving a new wage change's date across other entries undoes an edit whose value equals the entry it was opened on or passed. Found 2026-12-24. | Keeps what the person edited. |
| `Features/AddShift/AddShiftViewModel+Loading.swift` | With Add already loaded, a link with a mode and a date opens Single, because the date is applied after the mode and forces Single. | Applies the date, then the mode. |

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
