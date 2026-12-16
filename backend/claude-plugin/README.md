# Tidex

Tidex tracks shifts and pay for hourly and shift workers in Norway. Connect your Tidex account to see your schedule, find out what you will earn before and after tax, and keep your shifts up to date from a chat.

With Tidex you can:

- See your shifts, events and pay for any week or month, with gross pay, tax and net pay for each shift.
- Add, move and delete shifts, set up recurring shifts and add calendar events.
- See earnings for the shifts you worked or for each payday, using your job's pay period and the Norwegian half-tax month.
- Set an hourly wage or a pay level from a Norwegian collective agreement, with supplements and overtime.
- Record bonuses, back pay and corrections on a payday.
- Read and send messages to friends on Tidex, and see the schedules they share with you.

You need a Tidex account, which you create in the Tidex iOS app. You connect by signing in to Tidex from Claude.

## What the tools can send, delete and share

Some tools do more than read your data. Their descriptions tell Claude to ask you before it sends a message, shares your shifts or deletes anything.

Send:

- `send_message` sends a text message to a Tidex friend. The friend gets a push notification.
- `update_sharing` with a username or email invites another Tidex user to see your shifts. They get a push notification.
- `mark_read` marks a conversation as read, which shows your friend a read receipt.

Change who can see your data:

- `update_sharing` starts sharing your shifts with a Tidex user, or changes what an existing friend sees, such as whether they see your earnings.
- `stop_sharing` stops sharing your shifts with a friend.

Delete:

- `delete_shifts` deletes shifts, or skips single dates of a recurring shift.
- `delete_recurring_shift` deletes a whole recurring shift series, including past shifts.
- `delete_event` deletes a calendar event.
- `delete_payroll_adjustment` deletes a bonus, back pay or correction.
- `delete_job` permanently deletes an archived job with all its shifts, recurring shifts, pay settings and payroll adjustments. It first shows what will be deleted and needs a confirmation token from that preview.

Change your pay and settings:

- `save_job`, `set_pay`, `save_payroll_adjustment` and `update_settings` change the wage, tax settings, pay changes and app settings that Tidex uses to calculate your pay. These change numbers in Tidex only.

No tool makes payments or moves money. No tool publishes anything outside Tidex. You can send at most 10 messages and share invitations per 10 minutes. Deleting your account, blocking or reporting people, notification settings and attachments are only available in the Tidex app.

## Links

- Setup guide: https://tidex.no/en/ai/
- Privacy policy: https://tidex.no/en/privacy/
- Terms of service: https://tidex.no/en/terms/
- Support: https://tidex.no/en/support/
