// The Browser pane's token: a tool card, or another plugin's page part, opens the pane with it.

import { plugin } from "@earendil-works/pi-roam/v1/web";

/** The Browser pane of a session. It shows the session's one browser, so its value says nothing. */
export const BrowserPane = plugin("local.browser").sidePart<string | undefined>("pane");
