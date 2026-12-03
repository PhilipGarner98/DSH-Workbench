/** Native computer picker messages; Swedish follows the system language even on a new profile. */
const en = {
  title: 'Choose a computer',
  local: 'Use this computer',
  remote: 'Connect to a server',
  address: 'Server address or sign-in link',
  hint: 'Use the link printed by your Harness server. For an SSH tunnel, keep the tunnel open while connected.',
  localHint: 'Run the agent and its plugins on this computer.',
  serverHint: 'Tasks, plugins and conversations stay on the server when you close the app.',
  invalid: 'Enter an HTTPS server address or an HTTP loopback address. You can paste the complete Harness sign-in link.',
  offline: 'Could not open this server. Check the address and SSH tunnel, or paste a fresh sign-in link.',
  auth: 'This server needs a new sign-in. Paste its current full launch link, including the token.',
  updateHost: 'This server uses an older interface. Install the matching Workbench host kit on the server, then reconnect.',
  localFailed: 'The local agent could not start. Check your internet connection and disk space, then try again.',
  localSetup: 'Preparing the local agent',
  localStarting: 'Starting the local agent',
  localProgress: 'The first setup downloads the locked runtime packages. This can take several minutes. Close this window to cancel.',
  storage: 'Could not save your selection. Check that the application data directory is writable.',
  opening: 'Connecting…',
  change: 'Change computer…',
  edit: 'Edit',
  quit: 'Quit',
}
const sv: typeof en = {
  title: 'Välj dator',
  local: 'Använd den här datorn',
  remote: 'Anslut till server',
  address: 'Serveradress eller inloggningslänk',
  hint: 'Använd länken från din Harness-server. Om du använder en SSH-tunnel behöver den vara öppen medan du är ansluten.',
  localHint: 'Kör agenten och dess plugins på den här datorn.',
  serverHint: 'Uppgifter, plugins och konversationer finns kvar på servern när du stänger appen.',
  invalid: 'Ange en HTTPS-adress eller en lokal HTTP-adress via en SSH-tunnel. Du kan klistra in hela inloggningslänken från Harness.',
  offline: 'Kunde inte öppna servern. Kontrollera adressen och SSH-tunneln, eller klistra in en ny inloggningslänk.',
  auth: 'Servern kräver en ny inloggning. Klistra in hela den aktuella startlänken med dess token.',
  updateHost: 'Servern använder ett äldre gränssnitt. Installera det nya Workbench-paketet på servern och anslut igen.',
  localFailed: 'Den lokala agenten kunde inte starta. Kontrollera internetanslutningen och ledigt diskutrymme och försök igen.',
  localSetup: 'Förbereder den lokala agenten',
  localStarting: 'Startar den lokala agenten',
  localProgress: 'Vid första starten hämtar appen de låsta paketen. Det kan ta några minuter. Stäng fönstret för att avbryta.',
  storage: 'Kunde inte spara valet. Kontrollera att appen kan skriva till sin datamapp.',
  opening: 'Ansluter…',
  change: 'Byt dator…',
  edit: 'Redigera',
  quit: 'Avsluta',
}

/** @param language - Operating system language. @returns Computer picker labels. */
export function computerCopy(language: string): typeof en {
  return language.toLowerCase().split('-')[0] === 'sv' ? sv : en
}
