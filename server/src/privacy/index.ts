import { Hono } from "hono";

/** The privacy policy's URL. Every app links here through `PrivacyLink`. */
export const privacyPath = "/datenschutz/";

const email = '<a href="mailto:drochapps@roch.digital">drochapps@roch.digital</a>';

const body = `<h1>Datenschutz</h1>
<p>Stand: 27. Dezember 2026</p>

<h2>Verantwortlicher</h2>
<p>Dennis Roch<br>E-Mail: ${email}</p>

<h2>Betrieb</h2>
<p>Die Apps laufen auf einem Server der Hetzner Online GmbH in Deutschland. Anfragen gehen über Cloudflare (Cloudflare, Inc., USA), das dabei deine IP-Adresse verarbeitet. Server und Proxy speichern keine Zugriffsprotokolle. Rechtsgrundlage ist unser berechtigtes Interesse an einem sicheren Betrieb (Art. 6 Abs. 1 lit. f DSGVO).</p>

<h2>Konto und App-Daten</h2>
<p>Für das Konto speichern wir E-Mail-Adresse, Anzeigenamen und Sitzungen; eine Sitzung gilt bis zu 30 Tage. Anmeldecodes und Benachrichtigungen versenden wir über Mailtrap (Railsware Products Studio LLC, USA). Die wöchentliche Vigla-E-Mail mit deinen Trainingsdaten senden wir nur, wenn du sie einschaltest; du kannst sie jederzeit wieder abbestellen. Zum Schutz vor Missbrauch speichern wir je E-Mail-Adresse die Code-Anfragen bis zu einem Löschwunsch.</p>
<p>Daten, die du in den Apps eingibst, etwa Teams, Spiele oder Trainingsziele, speichern wir zur Bereitstellung der App. Andere sehen sie nur, soweit du sie mit ihnen teilst. Sie bleiben bis zur Löschung deines Kontos gespeichert; Scrum-poker-Räume werden 30 Tage nach der letzten Aktivität gelöscht. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO.</p>

<h2>Cookies und Browserspeicher</h2>
<p>Wir nutzen nur unbedingt erforderliche Cookies für Anmeldung und Scrum poker sowie lokalen Speicher für Einstellungen und Offline-Daten (§ 25 Abs. 2 Nr. 2 TDDDG).</p>

<h2>Empfänger und Drittländer</h2>
<p>Hetzner, Cloudflare und Mailtrap verarbeiten Daten in unserem Auftrag. Cloudflare und Mailtrap sind unter dem EU-US Data Privacy Framework zertifiziert (Art. 45 DSGVO).</p>

<h2>Deine Rechte</h2>
<p>Du hast das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung und Datenübertragbarkeit (Art. 15 bis 20 DSGVO) sowie auf Widerspruch gegen Verarbeitungen aus berechtigtem Interesse (Art. 21 DSGVO). Schreib dazu an ${email}. Du kannst dich außerdem beim <a href="https://www.datenschutzzentrum.de/">Unabhängigen Landeszentrum für Datenschutz Schleswig-Holstein</a> beschweren (Art. 77 DSGVO).</p>`;

export const privacyPage = `<!doctype html>
<html lang="de" data-theme="paper"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Datenschutz · Droch apps</title><link rel="icon" type="image/svg+xml" href="/styles/favicon.svg"><link rel="stylesheet" href="/styles/index.css"></head>
<body><header><strong><a href="/">Droch apps</a></strong></header>
<main>${body}</main></body></html>`;

/** The shared privacy policy, mounted at the root. */
export function privacyRoutes() {
  const routes = new Hono();

  routes.get(privacyPath.slice(0, -1), (c) => c.redirect(privacyPath, 308));
  routes.get(privacyPath, (c) => c.html(privacyPage));

  return routes;
}
