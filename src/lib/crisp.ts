/**
 * Crisp Live Chat Integration Helper
 */

export const openCrispChat = (): boolean => {
  if (typeof window === 'undefined') return false;

  try {
    if (!(window as any).$crisp) {
      (window as any).$crisp = [];
      (window as any).CRISP_WEBSITE_ID = "10a7947f-d696-4052-be4f-0da5decaec1c";
    }

    const crisp = (window as any).$crisp;
    crisp.push(["safe", true]);
    crisp.push(["do", "chat:show"]);
    crisp.push(["do", "chat:open"]);

    // If script element is not yet attached, dynamically inject it
    if (!document.querySelector('script[src*="client.crisp.chat"]')) {
      const s = document.createElement("script");
      s.src = "https://client.crisp.chat/l.js";
      s.async = true;
      document.head.appendChild(s);
    }
    return true;
  } catch (err) {
    console.error("Failed to open Crisp chat:", err);
    return false;
  }
};

export const hideCrispChat = (): void => {
  if (typeof window !== 'undefined') {
    const crisp = (window as any).$crisp;
    if (crisp && Array.isArray(crisp)) {
      try {
        crisp.push(["do", "chat:hide"]);
      } catch (err) {
        console.error("Failed to hide Crisp chat:", err);
      }
    }
  }
};

