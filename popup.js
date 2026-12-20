
const STORAGE_KEY = "clipboardHistory";

const clipboardList = document.getElementById("clipboardList");
const searchInput = document.getElementById("searchInput");
const totalCount = document.getElementById("totalCount");
const pinnedCount = document.getElementById("pinnedCount");
const emptyMessage = document.getElementById("emptyMessage");
const clearButton = document.getElementById("clearButton");
const statusMessage = document.getElementById("statusMessage");

let history = [];

function showStatus(message) {
    statusMessage.textContent = message;

    setTimeout(() => {
        statusMessage.textContent = "";
    }, 2500);
}

async function loadHistory() {
    const data = await chrome.storage.local.get({
        [STORAGE_KEY]: []
    });

    history = Array.isArray(data[STORAGE_KEY])
        ? data[STORAGE_KEY]
        : [];

    renderHistory();
}

function createButton(label, className, action) {
    const button = document.createElement("button");

    button.textContent = label;
    button.className = className;
    button.addEventListener("click", action);

    return button;
}

function renderHistory() {
    const search = searchInput.value.trim().toLowerCase();

    const filtered = history.filter(item =>
        item.text.toLowerCase().includes(search)
    );

    totalCount.textContent =
        `${history.length} items`;

    pinnedCount.textContent =
        `${history.filter(item => item.pinned).length} pinned`;

    clipboardList.replaceChildren();

    emptyMessage.style.display =
        filtered.length === 0 ? "block" : "none";

    if (history.length === 0) {
        emptyMessage.innerHTML =
            "Your clipboard history is empty.<br>" +
            "Copy some text on a webpage to get started.";
    } else if (filtered.length === 0) {
        emptyMessage.textContent = "No matching clipboard entries.";
    }

    filtered.forEach(item => {
        const card = document.createElement("div");
        card.className = "clipboard-item";

        const text = document.createElement("div");
        text.className = "clipboard-text";
        text.textContent =
            (item.pinned ? "📌 " : "") + item.text;

        const actions = document.createElement("div");
        actions.className = "clipboard-actions";

        const pasteButton = createButton(
            "Paste",
            "paste-button",
            () => pasteItem(item)
        );

        const copyButton = createButton(
            "Copy",
            "copy-button",
            () => copyItem(item)
        );

        const pinButton = createButton(
            item.pinned ? "Unpin" : "Pin",
            "pin-button",
            () => updateItem("togglePin", item.id)
        );

        const deleteButton = createButton(
            "Delete",
            "delete-button",
            () => updateItem("deleteItem", item.id)
        );

        actions.append(
            pasteButton,
            copyButton,
            pinButton,
            deleteButton
        );

        card.append(text, actions);
        clipboardList.appendChild(card);
    });
}

async function pasteItem(item) {
    try {
        const [tab] = await chrome.tabs.query({
            active: true,
            currentWindow: true
        });

        if (!tab?.id) {
            showStatus("No active tab found.");
            return;
        }

        const response = await chrome.runtime.sendMessage({
            action: "pasteToLastFocused",
            tabId: tab.id,
            text: item.text
        });

        if (response?.success) {
            showStatus("Text pasted.");
            window.close();
        } else {
            showStatus(
                response?.message || "Could not paste text."
            );
        }

    } catch (error) {
        console.error(error);
        showStatus("Could not paste on this page.");
    }
}

async function copyItem(item) {
    try {
        await navigator.clipboard.writeText(item.text);
        showStatus("Copied to clipboard.");
    } catch (error) {
        console.error(error);
        showStatus("Could not copy text.");
    }
}

async function updateItem(action, id) {
    try {
        await chrome.runtime.sendMessage({
            action,
            id
        });

        await loadHistory();

    } catch (error) {
        console.error(error);
        showStatus("Operation failed.");
    }
}

clearButton.addEventListener("click", async () => {
    const confirmed = confirm(
        "Clear all unpinned clipboard history?"
    );

    if (!confirmed) return;

    try {
        await chrome.runtime.sendMessage({
            action: "clearUnpinned"
        });

        await loadHistory();
        showStatus("Unpinned history cleared.");

    } catch (error) {
        console.error(error);
        showStatus("Could not clear history.");
    }
});

searchInput.addEventListener("input", renderHistory);

// Refresh popup when history changes.
chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[STORAGE_KEY]) {
        loadHistory();
    }
});

loadHistory();
