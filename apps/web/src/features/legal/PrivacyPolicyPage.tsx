import { Link } from 'react-router';
import { H2, LegalPage, List } from './LegalPage';
import { POLICY } from './policy';

/**
 * The public privacy policy (Google Play User Data policy). It describes what the code actually
 * stores and which services are involved; change it together with the code when that changes.
 * English only: it is a legal text, and one version avoids translations that drift apart.
 */
export function PrivacyPolicyPage() {
  const mail = (
    <a href={`mailto:${POLICY.contactEmail}`} className="text-emerald-700 underline">
      {POLICY.contactEmail}
    </a>
  );

  return (
    <LegalPage title="PennyPeak Privacy Policy">
      <p className="text-sm text-gray-600">Last updated: {POLICY.lastUpdated}</p>
      <p>
        PennyPeak is a personal finance app that helps you track bills, loans, installments,
        spending and savings goals. It is available on the web at {POLICY.appUrl} and as an Android
        app published on Google Play by {POLICY.developerName}. This policy explains what
        information PennyPeak collects, why, who it is shared with, how long it is kept and how you
        can delete it.
      </p>

      <H2 id="who">Who is responsible for your data</H2>
      <p>
        PennyPeak is run by {POLICY.owner}, based in {POLICY.country} (&ldquo;we&rdquo;,
        &ldquo;us&rdquo;). We decide how your data is used and are responsible for it. For any
        privacy question or request, write to {mail}.
      </p>

      <H2 id="collect">What we collect</H2>
      <p>
        <strong>Where your data lives.</strong> You choose when you start. In the PennyPeak cloud,
        everything below is stored on our server under your account. On this device, PennyPeak keeps
        your financial information in a private database inside your browser on that phone or
        computer and sends none of it to us: there is no account, no email address and no password,
        and we cannot see, recover or delete that data. If you clear your browser data or lose the
        device, it is gone unless you saved a backup file from Settings. The backup file holds all
        your data unencrypted, so keep it somewhere safe. You can move your data between the two
        places in Settings at any time. Moving to the cloud sends a copy to our server; moving to
        the device copies it down and can delete the cloud account. The features that need our
        server (reading bill emails, AI help, coach notifications, feedback and password reset) are
        not available when your data stays on the device.
      </p>
      <p>
        <strong>Your account.</strong> Your email address and password when you sign up, and an
        optional display name. We never store your password itself, only a one-way scrambled form of
        it (an Argon2id hash) that cannot be turned back into the password. We also store the
        currency you choose, your language, the screens you pin to the bottom bar and, if you tell
        us, the country you live in. We use the country only to read dates and currencies on your
        bills and receipts. We never use your location.
      </p>
      <p>
        <strong>The financial information you enter.</strong> Everything you add to PennyPeak so it
        can work for you: expenses and cash withdrawals (amount, date, category and an optional
        note), income, recurring bills and their payments, invoice references, loans (amount,
        interest rate, payments), installment plans, the account balances you record in monthly and
        weekly check-ins, how you sort a week&rsquo;s spending, monthly limits for categories,
        savings goals and the money you put into them, and your categories. When you import bank
        transactions or scan bills, PennyPeak also remembers which category you chose for a shop, so
        it can suggest it next time.
      </p>
      <p>
        <strong>Bill emails.</strong> If you forward bills to your personal PennyPeak address, paste
        an email into the app, or connect your mailbox, PennyPeak reads it to find the bill. It
        keeps only the sender&rsquo;s address, the subject and what it read (amounts, dates, invoice
        and customer numbers), not the text of the email, and, for forwarded emails, the number our
        email service gave it. When the email does not say what is owed, a PDF that came with it is
        read on our server in the same way and is not kept. It also keeps the list of senders you
        chose to trust.
      </p>
      <p>
        <strong>AI for bill emails, if you turn it on.</strong> When PennyPeak cannot read a bill
        you forwarded, for example because of its language, it can send the text of that email and
        of its PDF to our AI provider, Anthropic, to find the amount, the date, the invoice number
        and what the bill is for. The text can include your name and address. Links, email addresses
        and long numbers, such as account and card numbers, are taken out first. Emails that
        PennyPeak can read itself, emails you paste and mailboxes you connect are never sent. If you
        ask for it later, the email is fetched again from our email service, which keeps it for up
        to 30 days. We keep what was read, the time you agreed and how many emails were read each
        day, not the text. You check every answer before it is saved, and you can turn it off at any
        time in Settings.
      </p>
      <p>
        <strong>Your mailbox, if you connect it.</strong> You approve read-only access on your mail
        provider&rsquo;s own page (Microsoft for Outlook, Google for Gmail). PennyPeak then checks
        for new email about once a day and when you press Check now. It never sends, moves or
        deletes mail. It opens a PDF only when the email or the name of the file looks like a bill,
        and no other attachments. Emails that are not bills or payments are read and dropped at
        once. To keep checking, we store an access token for your mailbox, encrypted. You can pause
        or disconnect at any time in the Review inbox; disconnecting deletes the token, and you can
        also remove the emails still waiting for review. You can also remove the access at your mail
        provider.
      </p>
      <p>
        <strong>Feedback you send.</strong> If you send a suggestion or bug report from the app, we
        keep your message and the screen you sent it from, and we email it to us together with your
        account email address so we can reply. If you attach pictures, we keep them with the
        feedback and the email holds private links to them. Look through a screenshot first: it may
        show your own amounts.
      </p>
      <p>
        <strong>Notifications.</strong> If you turn on notifications, we keep the address your
        browser&rsquo;s push service gives this device, its encryption keys and the app language, so
        we can send you short notes about your spending, bills, limits and weekly check. You choose
        which kinds you get. You can turn them off in Settings, which deletes them, and they are
        deleted with your account. A note is sent through your browser&rsquo;s push service (for
        example Google&rsquo;s on Android), which sees that a notification was sent and its size,
        and carries the text in encrypted form.
      </p>
      <p>
        <strong>Connecting Claude or ChatGPT.</strong> If you choose to connect PennyPeak to Claude
        or ChatGPT in Settings, that app can read your income, spending, goals, forecast, bills and
        health score, to answer questions you ask it. When you connect, you choose what the app may
        do: read only (the default), read and add, or full access, which also lets it edit and
        delete expenses, income, bills and goals. What an app adds is marked with its name, and what
        it deletes stays in a Trash in Settings for 30 days so you can put it back. It never sees
        your password and cannot change your account. We keep the name of the app, when you
        connected it and when it was last used, plus a secret key that lets it in (stored only in
        scrambled form). When you ask a question, the answer data is sent to that app and handled
        under its own terms and privacy policy. You can disconnect it at any time in Settings;
        logging out everywhere disconnects all connected apps, and they are deleted with your
        account.
      </p>
      <p>
        <strong>Your data, to take with you.</strong> In Settings you can download your expenses and
        your income as spreadsheet files at any time. The files are made on request and are not kept
        on our server.
      </p>
      <p>
        <strong>Files you import.</strong> A budget spreadsheet you upload is read on our server and
        only the entries you confirm are saved; the file itself is not kept. Bank statements and
        photos or PDFs of bills that you scan or choose in the app are read on your own device. The
        photos are never uploaded: only the entries you confirm are sent and saved. The text
        recognition engine that reads photos is part of the app and runs on your device; no outside
        service is contacted to scan a bill.
      </p>
      <p>
        <strong>Camera.</strong> If you scan a bill with the camera, the picture is used on your
        device only and is not uploaded or stored by us.
      </p>
      <p>
        <strong>Login and security records.</strong> To keep you logged in we store a scrambled
        (hashed) form of your login token with its expiry date, and when you ask for a password
        reset, a hashed form of the one-hour reset link. Your IP address is used to limit repeated
        login attempts; it is held in server memory only and not saved in our database.
      </p>
      <p>
        <strong>Technical logs.</strong> Our hosting provider records basic request logs (such as
        the time, the address requested, your IP address and browser type) to run and protect the
        service. These logs are kept for a short time by the provider.
      </p>
      <p>
        <strong>On your device.</strong> PennyPeak keeps a few settings in your browser&rsquo;s
        storage: your theme, language, bottom bar, the savings ideas you dismissed and whether you
        have seen today&rsquo;s quote. It sets one cookie, which is needed to keep you logged in.
        PennyPeak uses no advertising, no analytics or tracking cookies, and does not follow you
        across other apps or websites.
      </p>

      <H2 id="use">How we use it</H2>
      <List>
        <li>
          To provide the app: show your budget, bills, forecasts, health score and coach tips.
        </li>
        <li>To keep your account secure and stop misuse, such as password guessing.</li>
        <li>To send you emails you ask for, such as a password reset link.</li>
        <li>To fix problems and keep the service running.</li>
      </List>
      <p>
        We do not sell your data, do not use it for advertising and do not use it to build profiles
        for anyone else. The coach&rsquo;s answers and the forecasts are calculated by PennyPeak
        itself from your own numbers. Only three optional features use an AI service, and only after
        you turn them on: suggesting a category for shop names when you import a bank statement
        (only the shop names are sent, never amounts, dates or who you are), reading an unclear
        receipt (only the receipt text is sent, with long numbers hidden; the photo is never sent),
        and reading a forwarded bill email that PennyPeak cannot read (described above). You always
        check the answer before anything is saved.
      </p>
      <p>
        If you live in the European Union, the United Kingdom or a country with similar law, we
        process your data because it is needed to provide the service you signed up for, and, for
        security and logs, because of our legitimate interest in keeping the service safe.
      </p>

      <H2 id="share">Who we share it with</H2>
      <p>
        We only share your data with the service providers that run PennyPeak for us. They may use
        it only to provide their service to us:
      </p>
      <List>
        <li>
          <strong>Vercel Inc.</strong> hosts the app and its server. Requests may be handled on
          servers in the United States and the European Union.
        </li>
        <li>
          <strong>Supabase Inc.</strong> hosts our database, on servers in Frankfurt, Germany
          (European Union).
        </li>
        <li>
          <strong>Microsoft Corporation</strong>, only if you connect an Outlook mailbox: it signs
          you in and lets PennyPeak read your mail on your behalf.
        </li>
        <li>
          <strong>Google LLC</strong>, only if you connect a Gmail mailbox: it signs you in and lets
          PennyPeak read your mail on your behalf. PennyPeak&rsquo;s use of what it receives from
          Google follows the Google API Services User Data Policy, including its Limited Use
          requirements: it is used only to find your bills, never for ads, and not shared or sold.
        </li>
        <li>
          <strong>Our email providers</strong>, which send the emails you ask for (such as password
          reset links).
        </li>
        <li>
          <strong>Resend</strong>, only if you forward bills to your PennyPeak address: it receives
          those emails for us and passes them on. It keeps a copy for up to 30 days, then deletes
          it.
        </li>
        <li>
          <strong>Google Fonts</strong> (Google LLC) supplies the app&rsquo;s fonts. Your browser
          downloads them from Google, which receives your IP address and browser details when it
          does.
        </li>
        <li>
          <strong>Anthropic</strong>, which provides the AI service for the three optional features
          above. It receives only the text described there, and only when you have turned the
          feature on.
        </li>
      </List>
      <p>
        Some of these providers are outside your country, including in the United States. Where the
        law requires it, transfers are covered by the providers&rsquo; standard data protection
        terms, such as the European Commission&rsquo;s standard contractual clauses. We may also
        disclose data if the law requires us to, for example to answer a valid court order.
      </p>

      <H2 id="security">How we protect it</H2>
      <List>
        <li>All traffic between your device and PennyPeak is encrypted (HTTPS).</li>
        <li>Passwords, login tokens and reset links are stored only in hashed form.</li>
        <li>
          Every record belongs to one account, and the server only ever shows you your own data.
        </li>
        <li>
          The database cannot be read through its public interface; only our server can reach it.
        </li>
        <li>Repeated login and password attempts are limited.</li>
      </List>

      <H2 id="retention">How long we keep it</H2>
      <p>
        We keep your data for as long as you have a PennyPeak account. Expired and ended login
        tokens are deleted automatically after 30 days, and password reset links stop working after
        one hour. When you delete your account, everything described in this policy is deleted from
        our database straight away, as explained below. Copies may remain for a limited time in our
        database provider&rsquo;s automatic backups and in the hosting provider&rsquo;s short term
        logs until they expire; they are not used for anything else.
      </p>

      <H2 id="delete">Deleting your account and data</H2>
      <p>You can delete your account and all of its data at any time:</p>
      <List>
        <li>
          <strong>In the app:</strong> open <strong>Settings</strong> and choose{' '}
          <strong>Delete account</strong>, then confirm with your password.
        </li>
        <li>
          <strong>On the web, without the app:</strong> go to{' '}
          <Link to="/delete-account" className="text-emerald-700 underline">
            {POLICY.appUrl}/delete-account
          </Link>
          , log in and confirm.
        </li>
        <li>
          <strong>By email:</strong> if you cannot log in, write to {mail} from the email address of
          your account and ask us to delete it. We will confirm the request and delete the account
          within 30 days.
        </li>
      </List>
      <p>
        Deleting your account removes your login, your profile and every expense, income, bill,
        loan, installment plan, balance check-in, savings goal, category, bill email, feedback
        message, notification device and shop suggestion you saved. It cannot be undone. You can
        sign up again later with the same email, but you will start with an empty account. The
        settings kept in your browser can be removed by clearing the site&rsquo;s data in your
        browser or by uninstalling the app.
      </p>

      <H2 id="rights">Your rights</H2>
      <p>
        You can see and correct your data in the app at any time. Depending on where you live, you
        may also have the right to ask for a copy of your data, to have it deleted, to restrict or
        object to how we use it, and to receive it in a portable format. To use any of these rights,
        write to {mail}. You also have the right to complain to your local data protection
        authority.
      </p>

      <H2 id="children">Children</H2>
      <p>
        PennyPeak is not meant for children under 16 and we do not knowingly collect data from them.
        If you believe a child has created an account, write to {mail} and we will delete it.
      </p>

      <H2 id="changes">Changes to this policy</H2>
      <p>
        If we change this policy, we will update the date at the top of this page. If the change is
        important, we will also tell you in the app before it applies.
      </p>

      <H2 id="contact">Contact</H2>
      <p>
        {POLICY.owner}, {POLICY.country}. Email: {mail}.
      </p>
    </LegalPage>
  );
}
