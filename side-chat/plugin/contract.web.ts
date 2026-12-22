import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { plugin } from "@earendil-works/pi-roam/v1/web";

/** The pane: a side chat, or with no conversation the place to start one, with the earlier ones. */
export const SideChatPane = plugin("local.side-chat").sidePart<ConversationKey | undefined>("pane");
