# Play Console: Data safety form — suggested answers

Based on what the app does today (ADR-038..051, the privacy page). Re-check each line against the live build before submitting; Google holds the developer responsible for accuracy.

## Overview questions

- Does the app collect or share any of the required user data types? **Yes, collects.**
- Is all of the user data collected by your app encrypted in transit? **Yes** (HTTPS only).
- Do you provide a way for users to request that their data is deleted? **Yes**: in-app (Settings → delete account, immediate) and at the web URL below.
- Data is **not shared** with third parties for their own use. Hosting and database providers act as processors for PennyPeak and do not count as "sharing" under Google's definition.

## Data types

| Data type                                                          | Collected                                                   | Shared | Optional | Purpose                            |
| ------------------------------------------------------------------ | ----------------------------------------------------------- | ------ | -------- | ---------------------------------- |
| Email address                                                      | Yes                                                         | No     | No       | Account management                 |
| Name (display name)                                                | Yes                                                         | No     | Yes      | App functionality, personalization |
| User IDs                                                           | Yes                                                         | No     | No       | Account management                 |
| Purchase history / transactions the person types or imports        | Yes                                                         | No     | No       | App functionality                  |
| Other financial info (income, bills, loans, goals, budget plan)    | Yes                                                         | No     | No       | App functionality                  |
| Photos (bill scans)                                                | **No**: read on the device, never uploaded or stored        | —      | —        | —                                  |
| Photos (feedback screenshots)                                      | Yes, only when the person attaches one                      | No     | Yes      | App functionality (support)        |
| Other user-generated content (feedback text)                       | Yes                                                         | No     | Yes      | App functionality (support)        |
| Device or other IDs (push notification address)                    | Yes, only if notifications are turned on                    | No     | Yes      | App functionality (notifications)  |
| App interactions / analytics / crash logs                          | **No** (no analytics SDK today; revisit if Sentry is added) | —      | —        | —                                  |
| Location, contacts, calendar, messages, health, audio, web history | No                                                          | —      | —        | —                                  |

## On-device storage mode

**Connecting Claude or ChatGPT (ADR-062).** Only if the person turns it on, a chat app they chose can read their income, spending, goals, forecast and bills to answer their questions. The person picks the level when connecting: read only (default), read and add, or full access (also edit and delete, with deleted items kept 30 days in a Trash). This is a transfer the person starts and expects, to an app they picked, so it is not listed as "shared" above. The privacy policy explains it. The app's name, connection time and a hashed key are stored until the person disconnects or deletes the account.

**AI for bill emails (ADR-072).** Only if the person turns it on, the text of a forwarded bill email that PennyPeak cannot read, and of its PDF, goes to Anthropic, which works for us as a service provider, so it is not "shared" in Google's sense. It can include the person's name and address, so check that the name, address and email-content rows of the form match. Links, email addresses and long numbers are taken out first; the text is not kept.

A person can choose to keep all data on their own phone or computer (ADR-060). In that mode nothing in the table above is sent to PennyPeak: no account, email or financial data reaches the server, and the AI, bill-email, push and feedback features are off. Data in the table is collected only for people who choose the cloud. When someone moves their data to the cloud, a copy of the backup is uploaded once, as normal account data. The in-app delete for device users erases the local database; there is nothing on the server to delete.

## Other declarations

- Ads: **No ads.**
- Financial features: PennyPeak does not move money, hold funds or connect to bank accounts. It is not a loan or banking app. Answer the "financial features" questions with "none of these" unless that changes.
- Target audience: **18 and over** (not designed for children).
- Government apps: No.
- Privacy policy URL: https://pennypeak.mijakforge.com/privacy
- Account deletion URL: https://pennypeak.mijakforge.com/delete-account
- Content rating questionnaire: no violence, sexual content, gambling or user-to-user chat; expected rating: everyone.
