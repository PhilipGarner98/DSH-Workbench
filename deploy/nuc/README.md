# Kör agenten på en Linux-NUC

NUC:en äger agenten, konversationerna, schemat och arbetsfilerna. Skrivbordsappen på Windows ansluter till samma värd nästa gång du öppnar den. En skickad uppgift fortsätter när du stänger Windows-appen eller SSH-tunneln. Om agenten behöver ett godkännande väntar den tills du ansluter igen.

## Installera på NUC:en

Logga in som den vanliga användare som ska köra agenten. Det färdigbyggda paketet passar Linux x64 med glibc, exempelvis Ubuntu eller Debian på en Intel-NUC. Du behöver systemd med användartjänster, npm och Node 24 från 24.22.3 eller Node 26 från 26.13.1. Installationen hämtar versionslåsta paket från npm. Packa upp arkivet i en katalog där det kan ligga kvar.

```sh
tar -xzf dsh-workbench-nuc-linux-x64.tar.gz
cd dsh-workbench-nuc
sh install.sh
loginctl enable-linger "$(id -un)"
```

Bygger du från källkod använder du projektets pnpm-version. Kör då följande från forkens rot.

```sh
pnpm install --frozen-lockfile
pnpm run build
sh deploy/nuc/install.sh
loginctl enable-linger "$(id -un)"
```

Kommandot `enable-linger` låter tjänsten starta vid uppstart och fortsätta efter utloggning. Vissa Linuxdistributioner kräver administratörsbehörighet för det kommandot. Kontrollera med `loginctl show-user "$(id -un)" -p Linger` att svaret är `Linger=yes`.

Tjänsten startar forkens byggda Harness-profil på `127.0.0.1:3080`. Den använder en egen Harness-hemkatalog under `~/.local/share/dsh-desk-host/data` för bland annat plugininställningar, modelluppgifter och konversationer. Standardarbetskatalogen ligger bredvid under `workspace`.

## Uppdatera en befintlig NUC

Värden levererar Nods gränssnitt till skrivbordsappen. Kör uppdateringen på NUC:en som samma användare som gjorde förra installationen. Packa upp det nya arkivet i en ny katalog som får ligga kvar. Vänta tills pågående arbete är klart och kör följande från den nya katalogen med `install.sh`.

```sh
systemctl --user stop dsh-desk-host.service
sh install.sh
```

Installationen använder samma datakatalog och arbetsyta. Öppna sedan Windows-appen. Om den ber om en ny inloggningslänk kan du hämta den med `Connect-to-NUC.cmd`.

## Anslut från Windows

Dubbelklicka på [Connect-to-NUC.cmd](Connect-to-NUC.cmd) på Windows och ange din SSH-adress, exempelvis `user@my-nuc`. Hjälpprogrammet öppnar tunneln och visar din privata inloggningslänk. Låt fönstret vara öppet medan du använder skrivbordsappen.

Du kan också öppna PowerShell och köra kommandot för hand. Ersätt `user@my-nuc` med ditt SSH-användarnamn och värdnamn.

```powershell
ssh -T -o ExitOnForwardFailure=yes -L 127.0.0.1:43180:127.0.0.1:3080 user@my-nuc 'sh ~/.local/share/dsh-desk-host/checkout/deploy/nuc/tunnel-session.sh 43180'
```

Klistra in hela länken, inklusive `?token=…`, i skrivbordsappens anslutningsruta. Därifrån väljer du modell och plugins för NUC:en. Appen kan återansluta till samma adress med sin sparade inloggning. Om den ber om en ny inloggning kan du hämta länken igen genom att köra SSH-kommandot efter att ha stängt den tidigare tunneln med Ctrl+C. Efter en värdomstart gäller den nya processens länk. Om port 43180 redan används på Windows kan du välja en annan lokal port genom att ändra båda förekomsterna av `43180` i kommandot. Använd samma lokala port på kommande anslutningar.

## Drift

```sh
systemctl --user status dsh-desk-host.service
journalctl --user -u dsh-desk-host.service -n 40
systemctl --user stop dsh-desk-host.service
systemctl --user start dsh-desk-host.service
```

Värdens aktuella inloggningslänk finns i `$XDG_RUNTIME_DIR/dsh-desk-host/startup.log` på NUC:en. Behandla länken som ett lösenord. Processen läser systemd-användarens miljö. Du kan konfigurera modeller i appens inställningar. Vid uppdatering bygger du om forken och kör `systemctl --user restart dsh-desk-host.service` när pågående jobb är klara. Sparade konversationer och scheman finns kvar efter en omstart. För att stänga av automatisk drift använder du `systemctl --user disable --now dsh-desk-host.service`.
