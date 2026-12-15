/**
 * "Instalar na Tela de Início" for an iPhone outside the Home Screen. Safari lets no site install
 * itself, so the button opens the taps for this browser and version; it never claims to install.
 * Shown in Ajustes and in the Me avise form; the favourites are left in a 1-hour cookie on open.
 */
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { favorites } from '../state/app';
import { appInstalled } from '../state/theme';
import { iosBrowser, isIphone, isStandalone, stashFavorites } from '../state/iosInstall';
import { Svg } from './icons';

const IconMenu = () => (
  <Svg size={20}>
    <circle cx="5" cy="12" r="1" />
    <circle cx="12" cy="12" r="1" />
    <circle cx="19" cy="12" r="1" />
  </Svg>
);
const IconShare = () => (
  <Svg size={20}>
    <path d="M12 15V3M8 7l4-4 4 4M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1" />
  </Svg>
);
const IconAdd = () => (
  <Svg size={20}>
    <rect x="4" y="4" width="16" height="16" rx="3" />
    <path d="M12 8v8M8 12h8" />
  </Svg>
);

function Step({ icon, children }: { icon?: ComponentChildren; children: ComponentChildren }) {
  return (
    <li class="ios-install-step">
      <span class="ios-install-icon">{icon}</span>
      <span>{children}</span>
    </li>
  );
}

export function IosInstall() {
  const [open, setOpen] = useState(false);
  if (appInstalled.value || isStandalone() || !isIphone()) return null;
  const b = iosBrowser();

  if (b.kind === 'in-app') {
    return (
      <p class="hint settings-hint ios-install-note">
        Este navegador, dentro de outro app, não instala o Parada. Abra esta página no Safari e
        toque em Instalar na Tela de Início.
      </p>
    );
  }

  const first =
    b.kind === 'safari' && b.version >= 27 ? (
      <Step icon={<IconMenu />}>
        Toque no <b>menu da página</b>
      </Step>
    ) : b.kind === 'safari' && b.version === 26 ? (
      <Step icon={<IconMenu />}>
        Toque em <b>Mais</b>
      </Step>
    ) : null;

  return (
    <div class="ios-install">
      <button
        type="button"
        class="btn settings-btn"
        aria-expanded={open}
        aria-controls="ios-install-passos"
        onClick={() => {
          // iOS copies only cookies into the installed app: the favourites go in one that lasts an hour.
          if (!open) stashFavorites(favorites.value);
          setOpen(!open);
        }}
      >
        Instalar na Tela de Início
      </button>
      {open && (
        <div id="ios-install-passos" class="settings-hint hint">
          <p>O iPhone não deixa um site se instalar: faça estes toques.</p>
          <ol class="ios-install-steps">
            {first}
            <Step icon={<IconShare />}>
              Toque em <b>Compartilhar</b>
            </Step>
            <Step icon={<IconAdd />}>
              Toque em <b>Adicionar à Tela de Início</b>
            </Step>
            <Step>
              Toque em <b>Adicionar</b>
            </Step>
          </ol>
          {b.kind === 'safari' && b.version >= 26 && (
            <p>Se Compartilhar já estiver na barra do Safari, comece por ele.</p>
          )}
          <p>Abra o Parada pelo ícone novo: seus favoritos vão junto.</p>
        </div>
      )}
    </div>
  );
}
