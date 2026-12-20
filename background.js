
const STORAGE_KEY = "clipboardHistory";
const MAX_HISTORY = 20;
const MAX_MENU_ITEMS = 15;
const ROOT_MENU_ID = "smart-clipboard-root";

const lastFocusedFrames = new Map();

let storageQueue = Promise.resolve();

function queueStorage(task) {
    const next = storageQueue.then(task, task);
    storageQueue = next.catch(() => {});
    return next;
}

function createId() {
    return crypto.randomUUID();
}

async function getHistory() {
    const data = await chrome.storage.local.get({
        [STORAGE_KEY]: []
    });

    const history = Array.isArray(data[STORAGE_KEY])
        ? data[STORAGE_KEY]
        : [];

    return history
        .filter(item =>
            item &&
            typeof item.text === "string"
        )
        .map(item => ({
            id: String(item.id || createId()),
            text: item.text,
            pinned: Boolean(item.pinned),
            createdAt: Number(item.createdAt) || Date.now()
        }));
}

async function saveHistory(history) {
    await chrome.storage.local.set({
        [STORAGE_KEY]: history
    });
}

async function saveClipboard(text) {
    if (typeof text !== "string" || !text.trim()) {
        return { success: false, message: "Empty clipboard text." };
    }

    return queueStorage(async () => {
        let history = await getHistory();

        // Avoid consecutive duplicate entries.
        if (history[0]?.text === text) {
            return { success: true, duplicate: true };
        }

        const item = {
            id: createId(),
            text,
            pinned: false,
            createdAt: Date.now()
        };

        history.unshift(item);

        const pinned = history.filter(x => x.pinned);
        const unpinned = history.filter(x => !x.pinned);

        history = [
            ...pinned,
            ...unpinned.slice(0, MAX_HISTORY)
        ];

        await saveHistory(history);

        return { success: true };
    });
}

async function togglePin(id) {
    return queueStorage(async () => {
        let history = await getHistory();

        history = history.map(item =>
            item.id === id
                ? { ...item, pinned: !item.pinned }
                : item
        );

        const pinned = history.filter(x => x.pinned);
        const unpinned = history.filter(x => !x.pinned);

        history = [
            ...pinned,
            ...unpinned.slice(0, MAX_HISTORY)
        ];

        await saveHistory(history);

        return { success: true };
    });
}

async function deleteItem(id) {
    return queueStorage(async () => {
        const history = await getHistory();

        await saveHistory(
            history.filter(item => item.id !== id)
        );

        return { success: true };
    });
}

async function clearUnpinned() {
    return queueStorage(async () => {
        const history = await getHistory();

        await saveHistory(
            history.filter(item => item.pinned)
        );

        return { success: true };
    });
}

function refreshContextMenu() {
    chrome.contextMenus.removeAll(() => {
        if (chrome.runtime.lastError) {
            console.error(chrome.runtime.lastError.message);
            return;
        }

        chrome.contextMenus.create({
            id: ROOT_MENU_ID,
            title: "Smart Clipboard Manager",
            contexts: ["all"]
        }, () => {
            if (chrome.runtime.lastError) {
                console.error(chrome.runtime.lastError.message);
                return;
            }

            buildContextMenuItems();
        });
    });
}

async function buildContextMenuItems() {
    try {
        const history = await getHistory();

        if (history.length === 0) {
            chrome.contextMenus.create({
                id: "clipboard-empty",
                parentId: ROOT_MENU_ID,
                title: "No clipboard history",
                contexts: ["all"],
                enabled: false
            });

            return;
        }

        history.slice(0, MAX_MENU_ITEMS).forEach((item, index) => {
            const preview = item.text
                .replace(/\s+/g, " ")
                .slice(0, 45);

            chrome.contextMenus.create({
                id: "clipboard-item-" + item.id,
                parentId: ROOT_MENU_ID,
                title:
                    (item.pinned ? "Pinned | " : "") +
                    (index + 1) + ". " + preview,
                contexts: ["all"]
            });
        });

    } catch (error) {
        console.error("Could not build context menu:", error);
    }
}

async function sendPasteToFrame(tabId, frameId, text) {
    const message = {
        action: "pasteText",
        text
    };

    const options = {
        frameId: frameId ?? 0
    };

    let response;

    try {
        // First attempt: communicate with existing content script.
        response = await chrome.tabs.sendMessage(
            tabId,
            message,
            options
        );

    } catch (firstError) {
        console.warn(
            "Content script not found. Injecting content.js...",
            firstError
        );

        // Inject content.js into the exact frame.
        await chrome.scripting.executeScript({
            target: {
                tabId,
                frameIds: [frameId ?? 0]
            },
            files: ["content.js"]
        });

        // Retry after injection.
        response = await chrome.tabs.sendMessage(
            tabId,
            message,
            options
        );
    }

    if (!response) {
        throw new Error("Content script returned no response.");
    }

    if (!response.success) {
        throw new Error(
            response.message || "Text insertion failed."
        );
    }

    return response;
}


// Extension installation and startup
chrome.runtime.onInstalled.addListener(() => {
    refreshContextMenu();
});

chrome.runtime.onStartup.addListener(() => {
    refreshContextMenu();
});

// Update right-click menu when history changes.
chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[STORAGE_KEY]) {
        refreshContextMenu();
    }
});

// Right-click menu action
chrome.contextMenus.onClicked.addListener(
    async (info, tab) => {
        if (!tab?.id) return;

        const prefix = "clipboard-item-";
        const menuId = String(info.menuItemId);

        if (!menuId.startsWith(prefix)) return;

        const id = menuId.slice(prefix.length);

        try {
            const history = await getHistory();
            const item = history.find(x => x.id === id);

            if (!item) return;

            await sendPasteToFrame(
                tab.id,
                info.frameId ?? 0,
                item.text
            );

        } catch (error) {
            console.error("Context-menu paste failed:", error);
        }
    }
);

// Messages from popup and content scripts
chrome.runtime.onMessage.addListener(
    (message, sender, sendResponse) => {

        if (message.action === "rememberTarget") {
            if (sender.tab?.id !== undefined) {
                lastFocusedFrames.set(
                    sender.tab.id,
                    sender.frameId ?? 0
                );
            }

            sendResponse({ success: true });
            return;
        }

        if (message.action === "saveClipboard") {
            saveClipboard(message.text)
                .then(sendResponse)
                .catch(error => sendResponse({
                    success: false,
                    message: error.message
                }));

            return true;
        }

        if (message.action === "togglePin") {
            togglePin(message.id)
                .then(sendResponse)
                .catch(error => sendResponse({
                    success: false,
                    message: error.message
                }));

            return true;
        }

        if (message.action === "deleteItem") {
            deleteItem(message.id)
                .then(sendResponse)
                .catch(error => sendResponse({
                    success: false,
                    message: error.message
                }));

            return true;
        }

        if (message.action === "clearUnpinned") {
            clearUnpinned()
                .then(sendResponse)
                .catch(error => sendResponse({
                    success: false,
                    message: error.message
                }));

            return true;
        }

        if (message.action === "pasteToLastFocused") {
            (async () => {
                const tabId = message.tabId;
                const frameId = lastFocusedFrames.get(tabId);

                if (frameId === undefined) {
                    return {
                        success: false,
                        message: "Click inside an editable field on the webpage first."
                    };
                }

                try {
                    await sendPasteToFrame(
                        tabId,
                        frameId,
                        message.text
                    );

                    return { success: true };

                } catch (error) {
                    return {
                        success: false,
                        message: "Could not paste into that field. Click inside it again and retry."
                    };
                }
            })()
                .then(sendResponse)
                .catch(error => sendResponse({
                    success: false,
                    message: error.message
                }));

            return true;
        }
    }
);
