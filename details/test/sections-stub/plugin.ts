import { plugin } from "@earendil-works/pi-roam/v1";

export const stubPlugin = plugin("test.sections");
export const messages = stubPlugin.messages({ en: { late: "Usage limits", early: "Side chats" } });
