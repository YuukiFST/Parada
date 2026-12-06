/**
 * Every rider-facing string about the rider's own location (pt-BR, references/copy.md), and the
 * number formatting that keeps an approximate position from looking exact.
 */
import { NBSP } from '../../state/format';
import type { LocPhase } from '../../state/location';

const km = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

/** "±12 m", "±350 m", "±1,8 km": the radius the device reported, rounded to what it can carry. */
export function accuracyLabel(m: number): string {
  if (m >= 1000) return `±${km.format(Math.ceil(m / 100) / 10)}${NBSP}km`;
  const step = m < 100 ? 5 : 10;
  // Rounded up: the label never claims more precision than the device did.
  return `±${Math.max(step, Math.ceil(m / step) * step)}${NBSP}m`;
}

/** A computer without GPS: a fine pointer that hovers and no touch. */
export function looksLikeComputer(): boolean {
  try {
    return (
      matchMedia('(hover: hover) and (pointer: fine)').matches && navigator.maxTouchPoints === 0
    );
  } catch {
    return false;
  }
}

export const COMPUTER_NOTE =
  'Em computador, a localização é estimada pela rede e pode estar longe de onde você está.';

export interface LocMessage {
  title: string;
  detail?: string | undefined;
  /** "Ajustar no mapa" is offered. */
  adjust: boolean;
  /** "Tentar de novo" is offered. */
  retry: boolean;
  warn: boolean;
}

/** What to say for a phase; null when there is nothing to say (no request yet, or a good fix). */
export function locMessage(
  phase: LocPhase,
  accuracyM: number | null,
  stillTrying = false,
): LocMessage | null {
  const computer = looksLikeComputer();
  switch (phase) {
    case 'idle':
    case 'good':
      return null;
    case 'asking':
      return { title: 'Procurando sua localização…', adjust: false, retry: false, warn: false };
    case 'refining':
      return {
        title: 'Melhorando a localização…',
        detail: accuracyM !== null ? `Por enquanto, ${accuracyLabel(accuracyM)}.` : undefined,
        adjust: false,
        retry: false,
        warn: false,
      };
    case 'approximate':
      return {
        title: `Localização aproximada, ${accuracyLabel(accuracyM ?? 0)}.`,
        detail: `${stillTrying ? 'Ainda tentando melhorar. ' : ''}Os pontos mais perto podem ser outros. Se o local estiver errado, ajuste no mapa.${
          computer ? ` ${COMPUTER_NOTE}` : ''
        }`,
        adjust: true,
        retry: true,
        warn: true,
      };
    case 'outside-area':
      return {
        title: 'Sua localização ficou fora de Cuiabá e Várzea Grande.',
        detail: `Se você está na região, a localização veio errada: ajuste no mapa ou tente de novo.${
          computer ? ` ${COMPUTER_NOTE}` : ''
        }`,
        adjust: true,
        retry: true,
        warn: true,
      };
    case 'denied':
      return {
        title: 'Sem permissão de localização.',
        detail: computer
          ? 'Clique no cadeado ao lado do endereço e permita Localização. Confira também se a localização do sistema está ligada.'
          : 'No Chrome: toque no cadeado ao lado do endereço, em Permissões, e ative Localização. No app instalado: segure o ícone do Parada, toque em Informações do app, Permissões, Localização.',
        adjust: true,
        retry: true,
        warn: true,
      };
    case 'unavailable':
      return {
        title: 'Não foi possível obter sua localização.',
        detail: computer
          ? 'Confira se a localização do sistema está ligada e tente de novo.'
          : 'Ligue a localização do aparelho e tente de novo.',
        adjust: true,
        retry: true,
        warn: true,
      };
    case 'timeout':
      return {
        title: 'A localização demorou demais.',
        detail:
          'Em lugar fechado o GPS pode não pegar. Tente de novo perto de uma janela ou ao ar livre.',
        adjust: true,
        retry: true,
        warn: true,
      };
  }
}

export const MANUAL_TITLE = 'Local escolhido por você.';
export const ADJUST_TITLE = 'Mova o mapa até o ponto ficar onde você está.';
