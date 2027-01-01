import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getMarketingDictionary } from '@/lib/i18n/dictionaries';
import { locales, type Locale } from '@/lib/i18n/config';
import { MarketingLocaleToggle } from '../../../components/MarketingLocaleToggle';
import { MarketingHomeLink } from '../../../components/MarketingHomeLink';
import { localizedPageMetadata } from '@/lib/metadata';
import appConfig from '@/public/app-config.json';

interface LocaleAIPageProps {
  params: Promise<{ locale: string }>;
}

const serverURL = 'https://actions.tidex.no/mcp';

// The same link as the app's "Connect to Claude" button: it opens Claude's add-connector form filled in.
const claudeConnectURL = `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Tidex&connectorUrl=${encodeURIComponent(serverURL)}`;

// The links in app-config.json's aiListings, which the iOS app reads too. Only https links on the assistant's own host count.
function listingURL(key: 'claude' | 'chatgpt', host: string): string | undefined {
  const value = (appConfig.aiListings as Record<string, unknown> | undefined)?.[key];
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === host ? url.href : undefined;
  } catch {
    return undefined;
  }
}

const claudeListingURL = listingURL('claude', 'claude.ai');
const chatgptListingURL = listingURL('chatgpt', 'chatgpt.com');

type ToolGroup = { title: string; tools: [name: string, description: string][] };

function aiCopy(locale: Locale) {
  if (locale == 'en') {
    return {
      title: 'Connect your AI',
      description:
        'Connect Claude, ChatGPT or another AI assistant to your Tidex account. It can then read your schedule and pay, and add or change shifts when you ask in a chat.',
      requirementTitle: 'What you need',
      requirementBody:
        'A Tidex account. You create one for free in the Tidex app for iPhone and iPad, or at app.tidex.no. The assistant signs in with that account.',
      serverLabel: 'Server address',
      claudeTitle: 'Claude',
      claudeSteps: [
        'In the Tidex app, open settings, tap Connect your AI and then Connect to Claude. On a computer, use the button below.',
        'Claude opens with the connector name and address filled in. Add the connector.',
        'Sign in with your Tidex account and approve the access Claude asks for.',
      ],
      claudeListedSteps: [
        'In the Tidex app, open settings, tap Connect your AI and then Connect to Claude. On a computer, use the button below.',
        'Claude opens the Tidex page in its connector directory. Connect Tidex.',
        'Sign in with your Tidex account and approve the access Claude asks for.',
      ],
      claudeButton: 'Add Tidex to Claude',
      chatgptTitle: 'ChatGPT',
      chatgptSteps: [
        'In the Tidex app, open settings, tap Connect your AI and then Connect to ChatGPT. On a computer, use the button below.',
        'ChatGPT opens the Tidex page in its app directory. Connect Tidex.',
        'Sign in with your Tidex account and approve the access ChatGPT asks for.',
      ],
      chatgptButton: 'Add Tidex to ChatGPT',
      otherTitle: 'ChatGPT and other assistants',
      otherListedTitle: 'Other assistants',
      otherSteps: [
        'Add a custom connector, also called an MCP server, with the server address above. In ChatGPT, this depends on your plan.',
        'Sign in with your Tidex account and approve the access the assistant asks for.',
      ],
      otherListedSteps: [
        'Add a custom connector, also called an MCP server, with the server address above.',
        'Sign in with your Tidex account and approve the access the assistant asks for.',
      ],
      promptsTitle: 'Things to ask',
      prompts: [
        'What shifts do I have next week?',
        'How much will I earn after tax this month?',
        'Add a shift on Friday from 16:00 to 22:00.',
        'Move my Friday shift to start at 17:00.',
        'What does my collective agreement pay at level 3?',
      ],
      toolsTitle: 'What the assistant can do',
      toolGroups: [
        {
          title: 'Schedule and earnings',
          tools: [
            ['get_overview', 'Your jobs, pay and tax settings, recurring shifts and app settings.'],
            ['get_schedule', 'Shifts, events and pay for a week, a month or a date range.'],
            ['get_earnings', 'Gross pay, tax and net pay for the shifts you worked or for each payday.'],
            ['add_shifts', 'Adds one or more shifts.'],
            ['update_shift', 'Moves or changes a shift.'],
            ['delete_shifts', 'Deletes shifts.'],
          ],
        },
        {
          title: 'Jobs and pay',
          tools: [
            ['save_job', 'Creates or changes a job.'],
            ['delete_job', 'Deletes an archived job and its history, after you confirm.'],
            ['set_pay', 'Sets an hourly wage or a collective agreement level, with supplements and overtime.'],
            ['find_tariffs', 'Looks up Norwegian collective agreements and minimum wages.'],
          ],
        },
        {
          title: 'Plans',
          tools: [
            ['save_recurring_shift', 'Creates, changes or ends a recurring shift.'],
            ['delete_recurring_shift', 'Deletes a recurring shift.'],
            ['save_event', 'Creates or changes a calendar event.'],
            ['delete_event', 'Deletes an event.'],
            ['save_payroll_adjustment', 'Records a bonus, back pay or correction on a payday.'],
            ['delete_payroll_adjustment', 'Deletes a payroll adjustment.'],
            ['update_settings', 'Changes app settings such as theme and time zone.'],
          ],
        },
        {
          title: 'Friends',
          tools: [
            ['list_friends', 'Your friends and what you share with each other.'],
            ['get_friend_schedule', 'A friend\'s shifts, if they share their schedule with you.'],
            ['get_messages', 'Your conversations and messages.'],
            ['send_message', 'Sends a message to a friend.'],
            ['mark_read', 'Marks a conversation as read.'],
            ['update_sharing', 'Starts sharing your schedule with someone or changes what you share.'],
            ['stop_sharing', 'Stops sharing your schedule with a friend.'],
          ],
        },
      ] satisfies ToolGroup[],
      appOnlyTitle: 'Only in the app',
      appOnlyBody:
        'Deleting your account, blocking and reporting people, notification settings and sending attachments are only available in the Tidex app.',
      privacyTitle: 'Privacy and access',
      privacyBody:
        'The assistant can only read or change your Tidex data after you sign in and approve it. The company behind the assistant receives the data the assistant reads for you, and its own privacy policy covers that data. To end the access, remove Tidex in the assistant or contact us.',
      privacyLink: 'Privacy policy',
      supportTitle: 'Help',
      supportBody: 'Write to us if the connection fails or the assistant gets something wrong.',
    };
  }

  return {
    title: 'Koble til AI-en din',
    description:
      'Koble Claude, ChatGPT eller en annen AI-assistent til Tidex-kontoen din. Da kan den lese vaktplanen og lønnen din, og legge til eller endre vakter når du ber om det i en chat.',
    requirementTitle: 'Dette trenger du',
    requirementBody:
      'En Tidex-konto. Du oppretter den gratis i Tidex-appen for iPhone og iPad, eller på app.tidex.no. Assistenten logger inn med den kontoen.',
    serverLabel: 'Serveradresse',
    claudeTitle: 'Claude',
    claudeSteps: [
      'Åpne innstillingene i Tidex-appen, trykk på Koble til AI-en din og deretter Koble til Claude. På en datamaskin bruker du knappen nedenfor.',
      'Claude åpnes med navnet og adressen fylt ut. Legg til tilkoblingen.',
      'Logg inn med Tidex-kontoen din og godkjenn tilgangen Claude ber om.',
    ],
    claudeListedSteps: [
      'Åpne innstillingene i Tidex-appen, trykk på Koble til AI-en din og deretter Koble til Claude. På en datamaskin bruker du knappen nedenfor.',
      'Claude åpner Tidex-siden i oversikten over tilkoblinger. Koble til Tidex.',
      'Logg inn med Tidex-kontoen din og godkjenn tilgangen Claude ber om.',
    ],
    claudeButton: 'Legg til Tidex i Claude',
    chatgptTitle: 'ChatGPT',
    chatgptSteps: [
      'Åpne innstillingene i Tidex-appen, trykk på Koble til AI-en din og deretter Koble til ChatGPT. På en datamaskin bruker du knappen nedenfor.',
      'ChatGPT åpner Tidex-siden i appoversikten sin. Koble til Tidex.',
      'Logg inn med Tidex-kontoen din og godkjenn tilgangen ChatGPT ber om.',
    ],
    chatgptButton: 'Legg til Tidex i ChatGPT',
    otherTitle: 'ChatGPT og andre assistenter',
    otherListedTitle: 'Andre assistenter',
    otherSteps: [
      'Legg til en egendefinert kobling, også kalt en MCP-server, med serveradressen ovenfor. I ChatGPT avhenger dette av abonnementet ditt.',
      'Logg inn med Tidex-kontoen din og godkjenn tilgangen assistenten ber om.',
    ],
    otherListedSteps: [
      'Legg til en egendefinert kobling, også kalt en MCP-server, med serveradressen ovenfor.',
      'Logg inn med Tidex-kontoen din og godkjenn tilgangen assistenten ber om.',
    ],
    promptsTitle: 'Dette kan du spørre om',
    prompts: [
      'Hvilke vakter har jeg neste uke?',
      'Hvor mye tjener jeg etter skatt denne måneden?',
      'Legg til en vakt på fredag fra 16:00 til 22:00.',
      'Flytt fredagsvakten min til å starte 17:00.',
      'Hva betaler tariffavtalen min på trinn 3?',
    ],
    toolsTitle: 'Dette kan assistenten gjøre',
    toolGroups: [
      {
        title: 'Vaktplan og inntekt',
        tools: [
          ['get_overview', 'Jobbene dine, lønns- og skatteinnstillinger, faste vakter og appinnstillinger.'],
          ['get_schedule', 'Vakter, hendelser og lønn for en uke, en måned eller en periode.'],
          ['get_earnings', 'Bruttolønn, skatt og nettolønn for vaktene du har jobbet eller for hver lønningsdag.'],
          ['add_shifts', 'Legger til én eller flere vakter.'],
          ['update_shift', 'Flytter eller endrer en vakt.'],
          ['delete_shifts', 'Sletter vakter.'],
        ],
      },
      {
        title: 'Jobber og lønn',
        tools: [
          ['save_job', 'Oppretter eller endrer en jobb.'],
          ['delete_job', 'Sletter en arkivert jobb og historikken, etter at du har bekreftet.'],
          ['set_pay', 'Setter timelønn eller et trinn i en tariffavtale, med tillegg og overtid.'],
          ['find_tariffs', 'Slår opp norske tariffavtaler og minstelønner.'],
        ],
      },
      {
        title: 'Planer',
        tools: [
          ['save_recurring_shift', 'Oppretter, endrer eller avslutter en fast vakt.'],
          ['delete_recurring_shift', 'Sletter en fast vakt.'],
          ['save_event', 'Oppretter eller endrer en hendelse i kalenderen.'],
          ['delete_event', 'Sletter en hendelse.'],
          ['save_payroll_adjustment', 'Registrerer bonus, etterbetaling eller korrigering på en lønningsdag.'],
          ['delete_payroll_adjustment', 'Sletter en lønnsjustering.'],
          ['update_settings', 'Endrer appinnstillinger som tema og tidssone.'],
        ],
      },
      {
        title: 'Venner',
        tools: [
          ['list_friends', 'Vennene dine og hva dere deler med hverandre.'],
          ['get_friend_schedule', 'Vaktene til en venn, hvis vennen deler vaktplanen med deg.'],
          ['get_messages', 'Samtalene og meldingene dine.'],
          ['send_message', 'Sender en melding til en venn.'],
          ['mark_read', 'Markerer en samtale som lest.'],
          ['update_sharing', 'Begynner å dele vaktplanen med noen, eller endrer hva du deler.'],
          ['stop_sharing', 'Slutter å dele vaktplanen med en venn.'],
        ],
      },
    ] satisfies ToolGroup[],
    appOnlyTitle: 'Bare i appen',
    appOnlyBody:
      'Å slette kontoen, blokkere og rapportere andre, endre varslingsinnstillinger og sende vedlegg kan du bare gjøre i Tidex-appen.',
    privacyTitle: 'Personvern og tilgang',
    privacyBody:
      'Assistenten kan bare lese eller endre Tidex-dataene dine etter at du har logget inn og godkjent det. Selskapet bak assistenten mottar dataene assistenten leser for deg, og deres egen personvernerklæring gjelder for dem. For å avslutte tilgangen fjerner du Tidex i assistenten eller kontakter oss.',
    privacyLink: 'Personvernerklæring',
    supportTitle: 'Hjelp',
    supportBody: 'Skriv til oss hvis tilkoblingen ikke virker eller assistenten tar feil.',
  };
}

export async function generateMetadata({ params }: LocaleAIPageProps): Promise<Metadata> {
  const { locale } = await params;

  if (!locales.includes(locale as Locale)) {
    return {};
  }

  const copy = aiCopy(locale as Locale);

  return localizedPageMetadata(locale as Locale, '/ai', {
    title: `${copy.title} | Tidex`,
    description: copy.description,
  });
}

function Steps({ steps }: { steps: string[] }) {
  return (
    <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-6 text-text-secondary">
      {steps.map((step) => (
        <li key={step}>{step}</li>
      ))}
    </ol>
  );
}

export default async function LocaleAIPage({ params }: LocaleAIPageProps) {
  const { locale } = await params;

  if (!locales.includes(locale as Locale)) {
    notFound();
  }

  const typedLocale = locale as Locale;
  const dictionary = getMarketingDictionary(typedLocale);
  const copy = aiCopy(typedLocale);
  const email = dictionary.legal.contactEmail;
  const card = 'rounded-xl border border-border-subtle bg-surface-primary p-6';
  const button =
    'mt-5 inline-block rounded-lg bg-brand-gradient-start px-4 py-2 text-sm font-semibold text-text-inverse transition-colors hover:bg-brand-gradient-mid';

  return (
    <main className="min-h-screen bg-background text-text-primary">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-6 py-12">
        <div className="flex items-center justify-between gap-4">
          <MarketingHomeLink locale={typedLocale} />
          <MarketingLocaleToggle locale={typedLocale} path="/ai" />
        </div>

        <div className="space-y-4">
          <h1 className="text-3xl font-semibold sm:text-4xl">{copy.title}</h1>
          <p className="max-w-2xl text-base text-text-secondary sm:text-lg">{copy.description}</p>
        </div>

        <section className={`container-outset-xl ${card}`}>
          <h2 className="text-lg font-semibold">{copy.requirementTitle}</h2>
          <p className="mt-3 text-sm leading-6 text-text-secondary">{copy.requirementBody}</p>
          <p className="mt-5 text-sm font-medium text-text-muted">{copy.serverLabel}</p>
          <p className="mt-2 break-all font-mono text-base font-semibold">{serverURL}</p>
        </section>

        <div className="container-outset-xl grid gap-4 sm:grid-cols-2">
          <section className={card}>
            <h2 className="text-lg font-semibold">{copy.claudeTitle}</h2>
            <Steps steps={claudeListingURL ? copy.claudeListedSteps : copy.claudeSteps} />
            <a className={button} href={claudeListingURL ?? claudeConnectURL}>
              {copy.claudeButton}
            </a>
          </section>
          {chatgptListingURL && (
            <section className={card}>
              <h2 className="text-lg font-semibold">{copy.chatgptTitle}</h2>
              <Steps steps={copy.chatgptSteps} />
              <a className={button} href={chatgptListingURL}>
                {copy.chatgptButton}
              </a>
            </section>
          )}
          <section className={card}>
            <h2 className="text-lg font-semibold">
              {chatgptListingURL ? copy.otherListedTitle : copy.otherTitle}
            </h2>
            <Steps steps={chatgptListingURL ? copy.otherListedSteps : copy.otherSteps} />
          </section>
        </div>

        <section className={`container-outset-xl ${card}`}>
          <h2 className="text-lg font-semibold">{copy.promptsTitle}</h2>
          <ul className="mt-3 space-y-2 text-sm leading-6 text-text-secondary">
            {copy.prompts.map((prompt) => (
              <li key={prompt}>"{prompt}"</li>
            ))}
          </ul>
        </section>

        <section className="space-y-4">
          <h2 className="text-2xl font-semibold">{copy.toolsTitle}</h2>
          <div className="container-outset-xl grid gap-4 sm:grid-cols-2">
            {copy.toolGroups.map((group) => (
              <section key={group.title} className={card}>
                <h3 className="text-base font-semibold">{group.title}</h3>
                <dl className="mt-3 space-y-3 text-sm leading-6">
                  {group.tools.map(([name, description]) => (
                    <div key={name}>
                      <dt className="font-mono text-text-primary">{name}</dt>
                      <dd className="text-text-secondary">{description}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </section>

        <div className="container-outset-xl grid gap-4 sm:grid-cols-3">
          <section className={card}>
            <h2 className="text-lg font-semibold">{copy.appOnlyTitle}</h2>
            <p className="mt-3 text-sm leading-6 text-text-secondary">{copy.appOnlyBody}</p>
          </section>
          <section className={card}>
            <h2 className="text-lg font-semibold">{copy.privacyTitle}</h2>
            <p className="mt-3 text-sm leading-6 text-text-secondary">{copy.privacyBody}</p>
            <a
              className="mt-3 inline-block text-sm text-text-secondary hover:text-text-primary hover:underline"
              href={`/${typedLocale}/privacy/`}
            >
              {copy.privacyLink}
            </a>
          </section>
          <section className={card}>
            <h2 className="text-lg font-semibold">{copy.supportTitle}</h2>
            <p className="mt-3 text-sm leading-6 text-text-secondary">{copy.supportBody}</p>
            <a className="mt-3 inline-block text-sm font-semibold hover:underline" href={`mailto:${email}`}>
              {email}
            </a>
          </section>
        </div>
      </div>
    </main>
  );
}
