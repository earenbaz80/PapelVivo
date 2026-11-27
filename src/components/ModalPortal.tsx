import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Un único contenedor al final del `body` para los diálogos. Mientras uno está
 * abierto, el resto de hijos del `body` (la app entera) queda `inert` y
 * `aria-hidden`, igual que hace el onboarding con la biblioteca de fondo.
 */
let modalHost: HTMLDivElement | null = null;

function getModalHost(): HTMLDivElement {
  if (!modalHost) {
    modalHost = document.createElement('div');
    modalHost.id = 'modal-root';
    document.body.appendChild(modalHost);
  }
  return modalHost;
}

interface ModalPortalProps {
  children: ReactNode;
}

export const ModalPortal = ({ children }: ModalPortalProps) => {
  useEffect(() => {
    const host = getModalHost();
    const siblings = Array.from(document.body.children).filter(
      (el): el is HTMLElement => el !== host && el instanceof HTMLElement
    );
    const previous = siblings.map((el) => ({
      el,
      inert: el.inert,
      ariaHidden: el.getAttribute('aria-hidden'),
    }));

    for (const sibling of siblings) {
      sibling.inert = true;
      sibling.setAttribute('aria-hidden', 'true');
    }

    return () => {
      for (const item of previous) {
        item.el.inert = item.inert;
        if (item.ariaHidden === null) item.el.removeAttribute('aria-hidden');
        else item.el.setAttribute('aria-hidden', item.ariaHidden);
      }
    };
  }, []);

  return createPortal(children, getModalHost());
};
