# Steve

Steve öppnar n8n:s Nod-gränssnitt i en Windows-app. Chatten, meddelanderutan, sidomenyn och uppgiftsvyn bygger på Nods React-komponenter. DeepSeek Harness 0.2.3-alpha.3 kör agenten och sköter verktyg, behörigheter, modellval och konversationshistorik. [Nods källkod och anpassningarna i Steve](apps/web/src/nod/MODIFICATIONS.md).

## Välj var agenten ska arbeta

| Läge | Var finns modellen, inställningarna och filerna? | Vad händer när Windows stängs av? |
| --- | --- | --- |
| Anslut till server | Värden äger arbetsytor, konversationer, modellinställningar och plugins. Modellen får köras på valfri adress som värden når. | Pågående jobb och scheman kan fortsätta på värden. En uppgift som behöver ditt svar väntar. |
| Använd den här datorn | Windows kör en egen värd med egna arbetsytor, inställningar och plugins. | Den lokala agentprocessen avslutas. Sparade konversationer finns kvar. |

## Starta på Windows

Packa upp hela `Steve-win-x64.zip` i en egen mapp och öppna `Steve.exe`. Välj **Använd den här datorn** för att köra lokalt. Första starten hämtar agentmotorn och dess låsta beroenden. Vid nästa start öppnas **Chat** för den valda arbetsytan. För att uppdatera en tidigare installation stänger du den gamla appen, packar upp det nya paketet i en egen mapp och öppnar den nya exe-filen. Steve återanvänder användarprofilen från DSH Workbench.

## Anslut till en Linux-NUC

1. Installera samma utgåva av Steve på NUC:en. Värden levererar både gränssnittet och agentmotorn. Följ avsnittet **Uppdatera en befintlig NUC** i guiden om du redan har den äldre versionen. [Installationsguide för Linux](deploy/nuc/README.md).
2. Öppna `Connect-to-NUC.cmd` på Windows och ange din SSH-adress. Låt tunneln vara öppen medan du använder appen.
3. Öppna `Steve.exe`, klistra in den privata inloggningslänken och välj **Anslut till server**. Har Steve-värden en HTTPS-adress kan du använda den direkt.

När du öppnar appen igen används den sparade värdadressen. Välj **Byt dator…** i appmenyn för att byta mellan lokal körning och en värd. Värdarna har var sin historik.

## Välj modell

Öppna **Settings → Models**. Välj modell och resonemangsnivå om modellen stöder det. Klicka på **Use this model** för att spara. **Manage providers** öppnar Harness anslutningsinställningar på den valda värden. För DeepSeeks API kan du spara en API-nyckel där. För en egen modellserver väljer du **Add model provider → Custom model API** och anger basadress, protokoll och modell. Adressen ska gå att nå från den dator där agenten körs. [Modellinställningar](docs/user/guide/providers.md).

## Arbeta i Steve

| Vy | Vad du gör där |
| --- | --- |
| **Chat** | Skriv till arbetsytans återkommande huvudchatt. Svar strömmas från Harness. När du återansluter till samma värd och arbetsyta öppnas samma konversation. |
| **Scheduled** | Följ uppgifter, öppna deras chattar och se scheman på värden. **New task** öppnar en egen konversation för ett uppdrag. **New schedule** tar dig till chatten där du beskriver vad som ska göras och när. |
| **Apps** | Sök bland värdens Harness-plugins. Fliken **Enabled** visar de aktiverade. **Manage plugins** öppnar Harness pluginhantering. |
| **Usage** | Öppna en konversation i listan för att se de tokens som modellleverantören rapporterat, inklusive cacheläsningar och cacheskrivningar när sådana mätvärden finns. |
| **Settings** | Byt arbetsyta under **Computer use**, välj modell under **Models** och spara personliga instruktioner för huvudchatten under **Memory**. |

Under **Scheduled** kan du bland annat pausa och återuppta scheman, ändra en tid, köra ett schema direkt och se när Harness levererade uppgiften till dess konversation. Öppna konversationen för att läsa resultatet. Värden behöver vara vaken och igång för att leverera en uppgift. [Schemaläggning](docs/user/guide/schedule.md).

**Vault** och **Channels** för Telegram och WhatsApp tillhör Nods separata servertjänster och saknas i denna utgåva. Anslutningar, verktyg och behörigheter för agenten kommer från de plugins som har konfigurerats på Harness-värden.

## Inställningar

| Flik | Vad du kan göra |
| --- | --- |
| General | Välj utseende, region, tidszon och klockformat. I Windows-appen öppnar **Desktop preferences** datorns val för autostart och viloläge. |
| Notifications | Aktivera svarsaviseringar på den här enheten och välj tysta timmar. |
| Models | Byt modell och resonemangsnivå. Lägg till din lokala modellserver under **Manage providers**. |
| Voice & audio | Välj en tillgänglig taligenkännare och inställningar för uppläsning. Diktering kräver ett taligenkänningsplugin på värden. Du kan förhandslyssna, transkribera och redigera texten innan du skickar den. |
| Memory | Spara instruktioner för huvudchatten. Se värdens grundinställningar för komprimering och öppna **Usage** för rapporterade cacheträffar. |
| Computer use | Välj arbetsyta och justera värdens tillgängliga gränser för samtidiga verktygsanrop och underagenter. Öppna Harness för att hantera behörigheter. |
| Privacy & data | Granska och ändra de alternativ för dataöverföring som värdens plugins erbjuder. |

## Cache och långa chattar

Steve skickar ditt meddelande till den befintliga Harness-sessionen. Harness hämtar historiken, bygger modellens underlag och komprimerar det när det behövs. Varje separat uppgift har en egen historik. Vid vanlig komprimering på samma modellväg återanvänder Harness prefixet från föregående modellanrop när det är möjligt. Modellservern avgör vilka tokens den faktiskt läser från cache. [Harness komprimering](packages/compaction/compaction-basic/README.md).

En egen modellserver behöver ange rätt kontextfönster. Grundmarginalen för Harness komprimering är 65 536 tokens. För en modell med exempelvis 32 000 tokens behöver du konfigurera en lägre marginal för den modellens rutt och lämna plats för svaret. **Settings → Memory** visar grundvärden. [Inställningar per modell](packages/compaction/compaction-basic/README.md).

## Bygg den fullständiga appen från källkod

I forkens källkod på Windows kan du dubbelklicka på [Start-Steve.cmd](Start-Steve.cmd). För att bygga manuellt med Node.js 24.22.3 och pnpm 11.28.5 kör du följande i forkens rot.

```powershell
pnpm install --frozen-lockfile
pnpm run dev:desktop
```

En färdigbyggd utvecklingskopia kan startas igen med `pnpm run start:desktop`. En installerare för Windows x64 kan byggas via GitHub Actions med arbetsflödet **Build Steve for Windows**. [Byggrecept för installeraren](.github/workflows/workbench-windows.yml).
