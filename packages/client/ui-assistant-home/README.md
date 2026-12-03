# Assistant home

This Cordis plugin connects the Workbench desktop's Nod frontend to the authenticated Harness Host. **Chat** opens a persistent Harness Session for the selected Workspace. Any Workbench client connected to that Host can reopen it. Each task started with **Scheduled → New task** uses its own Session. The Host owns the transcript, execution, tool permissions and live status. [Nod frontend and attribution](../../../apps/web/src/nod/MODIFICATIONS.md).

**Scheduled** combines task Sessions and the Host's schedules. Users can inspect task activity, return to a task's chat, pause or edit a schedule and inspect delivery history. A receipt records when the Host delivered an instruction. The corresponding Session contains the agent's subsequent work.

**Apps** lists Harness plugins and links to the Host's plugin manager. **Usage** displays the Host's per-Session token measurements. **Settings → Models and providers** opens Harness model configuration for the connected Host. **Settings → Open Harness client** opens the full client, including its **Assistant** sidebar panel. That panel supports restoring a previously archived primary Session.

## Configuration

Desktop and Workbench Host profiles enable the Cordis entry `ui-assistant-home` by default. Local and remote hosts have independent Workspace registries, settings, plugins and Session stores. A remote Workbench Host serves its own frontend, so update its host kit when updating the desktop. [Windows and Linux setup](../../../WORKBENCH.sv.md).

## Model experience

Opening the primary conversation and inspecting existing work send no prompts. The Host constructs model requests from its ordinary append-only Session log, applies its selected compaction strategy and submits through the configured model adapter. **New task** submits the supplied instructions to a new Session. Cache reads and writes in **Usage** reflect the selected provider's usage reports.

## Known limitations and deferred work

Task delegation from the main conversation depends on the selected model and the available Harness tools. Status updates require a connection to the Host. Nod's own Vault backend, Telegram and WhatsApp channels and Composio connector catalog are outside the current Workbench integration.
