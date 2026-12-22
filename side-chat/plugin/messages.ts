import { sideChatPlugin } from "./plugin.ts";

export const messages = sideChatPlugin.messages({
	en: {
		title: "Side chat",
		listTitle: "Side chats",
		newChat: "New side chat",
		commandHint: "Ask on the side; the agent keeps working",
		intro: "Ask a quick question about this chat. The answer comes here, and the main agent keeps working.",
		readOnly: "Can read, not change",
		placeholder: "Ask on the side…",
		started: "Side chat starts here. It knows the chat above.",
		allChats: "All side chats",
		showAll: "Show all",
		showLess: "Show fewer",
		deleteChat: "Delete side chat",
		deleteTitle: "Delete this side chat?",
		deleteText: "It stops and leaves the list. The main chat stays as it is.",
		deleteAct: "Delete",
		deleted: "This side chat was deleted.",
		addToChat: "Add to chat",
		askInSide: "Ask in side chat",
		loading: "Side chats are still loading. Try again in a moment.",
		needsSession: "A side chat needs a chat to ask about. Send a first message, then use /btw.",
		needsArea: "Side chats can't open in this view. Open the session in Coding and try again.",
		unavailable: "Side chats aren't available here.",
	},
});
