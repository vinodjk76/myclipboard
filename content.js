
(() => {
    "use strict";

    // Prevent duplicate installation in the same frame.
    if (globalThis.__smartClipboardInstalled) {
        return;
    }

    globalThis.__smartClipboardInstalled = true;

    let lastEditable = null;
    let lastSelection = null;

    const TEXT_INPUT_TYPES = new Set([
        "text",
        "search",
        "email",
        "url",
        "tel",
        "password",
        "number"
    ]);

    // Identify supported editable elements.
    function getEditable(target) {
        if (!(target instanceof Element)) {
            return null;
        }

        const element = target.closest(
            "input, textarea, [contenteditable], [role='textbox']"
        );

        if (!element) return null;

        if (element instanceof HTMLTextAreaElement) {
            return element;
        }

        if (element instanceof HTMLInputElement) {
            return TEXT_INPUT_TYPES.has(element.type.toLowerCase())
                ? element
                : null;
        }

        if (element.isContentEditable) {
            return element;
        }

        return null;
    }

    function isTextControl(element) {
        return (
            element instanceof HTMLInputElement ||
            element instanceof HTMLTextAreaElement
        );
    }

    // Save the last focused field and its cursor position.
    function rememberElement(element) {
        if (!element || !element.isConnected) return;

        lastEditable = element;

        if (isTextControl(element)) {
            try {
                lastSelection = {
                    type: "control",
                    start: element.selectionStart,
                    end: element.selectionEnd
                };
            } catch {
                lastSelection = {
                    type: "control",
                    start: null,
                    end: null
                };
            }
        } else {
            rememberContentEditableSelection(element);
        }

        chrome.runtime.sendMessage({
            action: "rememberTarget"
        }).catch(() => {});
    }

    function rememberContentEditableSelection(element) {
        const selection = window.getSelection();

        if (!selection || selection.rangeCount === 0) {
            return;
        }

        const range = selection.getRangeAt(0);

        if (
            element.contains(range.startContainer) &&
            element.contains(range.endContainer)
        ) {
            lastSelection = {
                type: "range",
                range: range.cloneRange()
            };
        }
    }

    // Track focused elements.
    document.addEventListener("focusin", event => {
        const element = getEditable(event.target);

        if (element) rememberElement(element);
    }, true);

    // Track right-click and normal mouse interaction.
    document.addEventListener("pointerdown", event => {
        const element = getEditable(event.target);

        if (element) rememberElement(element);
    }, true);

    document.addEventListener("keyup", event => {
        const element = getEditable(event.target);

        if (element) rememberElement(element);
    }, true);

    document.addEventListener("mouseup", event => {
        const element = getEditable(event.target);

        if (element) rememberElement(element);
    }, true);

    document.addEventListener("selectionchange", () => {
        if (
            lastEditable &&
            lastEditable.isConnected &&
            !isTextControl(lastEditable)
        ) {
            rememberContentEditableSelection(lastEditable);
        }
    });

    // Capture copied text.
    document.addEventListener("copy", event => {
        let copiedText = "";

        const target = getEditable(event.target);

        if (target && isTextControl(target)) {
            try {
                const start = target.selectionStart;
                const end = target.selectionEnd;

                if (
                    start !== null &&
                    end !== null &&
                    end > start
                ) {
                    copiedText = target.value.substring(start, end);
                }
            } catch {
                // Use document selection below.
            }
        }

        if (!copiedText) {
            copiedText = window.getSelection()?.toString() || "";
        }

        if (copiedText.trim()) {
            chrome.runtime.sendMessage({
                action: "saveClipboard",
                text: copiedText
            }).catch(error => {
                console.warn("Clipboard capture failed:", error);
            });
        }
    }, true);

    // Dispatch an input event for webpage frameworks.
    function dispatchInputEvent(element, text) {
        let event;

        try {
            event = new InputEvent("input", {
                bubbles: true,
                composed: true,
                inputType: "insertText",
                data: text
            });
        } catch {
            event = new Event("input", {
                bubbles: true
            });
        }

        element.dispatchEvent(event);
    }

    // Insert text into INPUT and TEXTAREA.
    function insertIntoTextControl(element, text) {
        const isNumber =
            element instanceof HTMLInputElement &&
            element.type === "number";

        let start;
        let end;

        if (isNumber) {
            start = 0;
            end = element.value.length;
        } else {
            try {
                start = element.selectionStart ?? element.value.length;
                end = element.selectionEnd ?? element.value.length;
            } catch {
                start = element.value.length;
                end = element.value.length;
            }
        }

        const newValue =
            element.value.substring(0, start) +
            text +
            element.value.substring(end);

        const prototype =
            element instanceof HTMLTextAreaElement
                ? HTMLTextAreaElement.prototype
                : HTMLInputElement.prototype;

        const descriptor = Object.getOwnPropertyDescriptor(
            prototype,
            "value"
        );

        if (descriptor?.set) {
            descriptor.set.call(element, newValue);
        } else {
            element.value = newValue;
        }

        dispatchInputEvent(element, text);

        element.dispatchEvent(
            new Event("change", { bubbles: true })
        );

        element.focus();

        if (!isNumber) {
            try {
                const cursor = start + text.length;
                element.setSelectionRange(cursor, cursor);
            } catch {
                // Selection unsupported by this input.
            }
        }

        return true;
    }

    // Insert text into contenteditable elements.
    function insertIntoContentEditable(element, text) {
        element.focus();

        let range = null;

        if (
            lastSelection?.type === "range" &&
            lastSelection.range &&
            element.contains(lastSelection.range.startContainer) &&
            element.contains(lastSelection.range.endContainer)
        ) {
            range = lastSelection.range.cloneRange();
        }

        if (!range) {
            const selection = window.getSelection();

            if (selection && selection.rangeCount > 0) {
                const currentRange = selection.getRangeAt(0);

                if (
                    element.contains(currentRange.startContainer) &&
                    element.contains(currentRange.endContainer)
                ) {
                    range = currentRange.cloneRange();
                }
            }
        }

        if (!range) {
            range = document.createRange();
            range.selectNodeContents(element);
            range.collapse(false);
        }

        range.deleteContents();

        const textNode = document.createTextNode(text);

        range.insertNode(textNode);
        range.setStartAfter(textNode);
        range.collapse(true);

        const selection = window.getSelection();

        if (selection) {
            selection.removeAllRanges();
            selection.addRange(range);
        }

        lastSelection = {
            type: "range",
            range: range.cloneRange()
        };

        dispatchInputEvent(element, text);

        return true;
    }

    // Main paste function.
    function pasteText(text) {
        if (typeof text !== "string") {
            return {
                success: false,
                message: "Invalid clipboard text."
            };
        }

        if (!lastEditable || !lastEditable.isConnected) {
            return {
                success: false,
                message: "No editable field found. Click inside a textbox first."
            };
        }

        try {
            if (isTextControl(lastEditable)) {
                insertIntoTextControl(lastEditable, text);
            } else if (lastEditable.isContentEditable) {
                insertIntoContentEditable(lastEditable, text);
            } else {
                return {
                    success: false,
                    message: "This editor does not support standard text insertion."
                };
            }

            return {
                success: true
            };

        } catch (error) {
            console.error("Paste operation failed:", error);

            return {
                success: false,
                message: error.message || "Text insertion failed."
            };
        }
    }

    // Receive requests from background.js.
    chrome.runtime.onMessage.addListener(
        (message, sender, sendResponse) => {
            if (message.action === "pasteText") {
                const result = pasteText(message.text);
                sendResponse(result);
            }
        }
    );

    // Detect a field that was already focused when injected.
    const initialEditable = getEditable(document.activeElement);

    if (initialEditable) {
        rememberElement(initialEditable);
    }

})();
