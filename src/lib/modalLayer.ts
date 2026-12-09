import { useEffect } from "react";

const SHELL_ID = "app-shell";

let openLayers = 0;

function sync() {
  const shell = typeof document === "undefined" ? null : document.getElementById(SHELL_ID);
  if (!shell) return;
  if (openLayers > 0) shell.setAttribute("inert", "");
  else shell.removeAttribute("inert");
}

/**
 * Marks the page shell inert while at least one modal is open, so keyboard
 * focus can only reach the dialog. React 18 has no `inert` prop, hence the
 * DOM attribute. Modals must render outside #app-shell.
 */
export function useModalLayer(isOpen: boolean) {
  useEffect(() => {
    if (!isOpen) return;
    openLayers += 1;
    sync();
    return () => {
      openLayers = Math.max(0, openLayers - 1);
      sync();
    };
  }, [isOpen]);
}
